"""
Policy Evaluation Engine

Evaluates active AI policies against incoming lead data.
Every evaluation is logged to policy_evaluations.

Three built-in policy types:
  1. consent_outreach     — blocks outreach when consent is missing/invalid
  2. icp_threshold        — blocks outreach when intent score < minimum_score
  3. territory_capacity   — blocks/reroutes when SDR is over capacity or wrong territory

The engine reads ALL enabled policies from the database on every call,
so changing a policy value in the UI takes effect immediately.
"""

import logging
from typing import Any, Optional

from sqlalchemy.orm import Session

from ..models.ai_policy import AIPolicy, PolicyEvaluation
from ..schemas.ai_policy import EvaluateRequest, EvaluateResponse, SingleEvaluationResult

log = logging.getLogger(__name__)

# ============================================================================
# Seed data — only inserted when the table is empty
# ============================================================================

SEED_POLICIES = [
    {
        "name": "Consent & Outreach Policy",
        "description": (
            "Prevents outreach when the lead does not have valid consent. "
            "Valid consent → outreach allowed. Invalid or missing consent → blocked "
            "and escalated to Workbench for human review."
        ),
        "policy_type": "consent_outreach",
        "configuration": {
            "require_valid_consent": True,
            "allowed_consent_statuses": ["opted_in", "confirmed", "valid", "gdpr_compliant"],
        },
        "enabled": True,
    },
    {
        "name": "ICP Outreach Threshold Policy",
        "description": (
            "Controls whether a lead is eligible for outreach based on intent/ICP score. "
            "Score >= minimum_score → eligible. Score < minimum_score → blocked/deferred. "
            "Change minimum_score from the UI to instantly change agent behavior."
        ),
        "policy_type": "icp_threshold",
        "configuration": {
            "minimum_score": 7,
        },
        "enabled": True,
    },
    {
        "name": "Territory & SDR Capacity Policy",
        "description": (
            "Prevents assigning leads to overloaded or territory-mismatched SDRs. "
            "Rep at capacity → route to another eligible rep. "
            "No eligible rep → escalate exception to Workbench."
        ),
        "policy_type": "territory_capacity",
        "configuration": {
            "maximum_active_leads_per_rep": 20,
            "respect_territory": True,
        },
        "enabled": True,
    },
]


def seed_policies(db: Session) -> None:
    """Insert default policies if the table is empty."""
    count = db.query(AIPolicy).count()
    if count == 0:
        for p in SEED_POLICIES:
            db.add(AIPolicy(**p))
        db.commit()
        log.info("Seeded %d default AI policies", len(SEED_POLICIES))


# ============================================================================
# Individual policy evaluators
# ============================================================================

def _evaluate_consent(policy: AIPolicy, req: EvaluateRequest) -> SingleEvaluationResult:
    """
    Consent & Outreach Policy evaluator.

    Config keys:
      require_valid_consent (bool)  — if False the policy is a no-op
      allowed_consent_statuses (list[str])
    """
    cfg = policy.configuration or {}
    require = cfg.get("require_valid_consent", True)
    allowed = [s.lower() for s in cfg.get("allowed_consent_statuses", [])]

    if not require:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=True,
            result="ALLOWED",
            reason="Consent requirement is disabled by policy configuration.",
            action="PROCEED",
        )

    status = (req.consent_status or "").lower().strip()

    if not status:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=False,
            result="BLOCKED",
            reason="Consent status is missing. Cannot proceed without confirmed consent.",
            action="WORKBENCH",
        )

    if status in allowed:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=True,
            result="ALLOWED",
            reason=f"Consent status '{status}' is in the list of allowed statuses.",
            action="PROCEED",
        )

    return SingleEvaluationResult(
        policy_id=policy.id,
        policy_name=policy.name,
        policy_type=policy.policy_type,
        allowed=False,
        result="BLOCKED",
        reason=(
            f"Consent status '{status}' is not valid. "
            f"Allowed statuses: {', '.join(cfg.get('allowed_consent_statuses', []))}."
        ),
        action="WORKBENCH",
    )


def _evaluate_icp_threshold(policy: AIPolicy, req: EvaluateRequest) -> SingleEvaluationResult:
    """
    ICP Outreach Threshold Policy evaluator.

    Config keys:
      minimum_score (float)  — leads with score < this are blocked

    This is the key demo-able policy: change minimum_score from the UI
    and the same lead score flips from BLOCKED to ALLOWED.
    """
    cfg = policy.configuration or {}
    minimum: float = float(cfg.get("minimum_score", 7))

    # No score supplied → skip with a note
    if req.intent_score is None:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=True,
            result="ALLOWED",
            reason="No intent score provided — policy skipped (score unavailable).",
            action="PROCEED",
            threshold_used=minimum,
        )

    score = float(req.intent_score)

    if score >= minimum:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=True,
            result="ALLOWED",
            reason=f"Intent score {score} meets the configured threshold of {minimum}.",
            action="PROCEED",
            threshold_used=minimum,
        )

    return SingleEvaluationResult(
        policy_id=policy.id,
        policy_name=policy.name,
        policy_type=policy.policy_type,
        allowed=False,
        result="BLOCKED",
        reason=(
            f"Intent score {score} is below the configured outreach threshold of {minimum}. "
            "Increase the lead score or lower the threshold in AI Policies to allow outreach."
        ),
        action="BLOCK_OUTREACH",
        threshold_used=minimum,
    )


def _evaluate_territory_capacity(
    policy: AIPolicy, req: EvaluateRequest
) -> SingleEvaluationResult:
    """
    Territory & SDR Capacity Policy evaluator.

    Config keys:
      maximum_active_leads_per_rep (int)
      respect_territory (bool)
    """
    cfg = policy.configuration or {}
    max_leads: int = int(cfg.get("maximum_active_leads_per_rep", 20))
    respect_territory: bool = bool(cfg.get("respect_territory", True))

    active = req.sdr_active_leads
    sdr_territory = (req.sdr_territory or "").strip()
    lead_territory = (req.lead_territory or "").strip()

    # Territory mismatch check
    if respect_territory and sdr_territory and lead_territory:
        if sdr_territory.lower() != lead_territory.lower():
            return SingleEvaluationResult(
                policy_id=policy.id,
                policy_name=policy.name,
                policy_type=policy.policy_type,
                allowed=False,
                result="REVIEW",
                reason=(
                    f"SDR territory '{sdr_territory}' does not match "
                    f"lead territory '{lead_territory}'."
                ),
                action="REASSIGN",
                threshold_used=float(max_leads),
            )

    # Capacity check
    if active is not None and active >= max_leads:
        return SingleEvaluationResult(
            policy_id=policy.id,
            policy_name=policy.name,
            policy_type=policy.policy_type,
            allowed=False,
            result="REVIEW",
            reason=(
                f"SDR has {active} active leads which meets or exceeds "
                f"the configured maximum of {max_leads}."
            ),
            action="WORKBENCH",
            threshold_used=float(max_leads),
        )

    return SingleEvaluationResult(
        policy_id=policy.id,
        policy_name=policy.name,
        policy_type=policy.policy_type,
        allowed=True,
        result="ALLOWED",
        reason=(
            f"SDR capacity check passed "
            f"(active leads: {active if active is not None else 'N/A'}, "
            f"max: {max_leads})."
        ),
        action="PROCEED",
        threshold_used=float(max_leads),
    )


# ============================================================================
# Main engine entry point
# ============================================================================

EVALUATORS = {
    "consent_outreach": _evaluate_consent,
    "icp_threshold": _evaluate_icp_threshold,
    "territory_capacity": _evaluate_territory_capacity,
}


def evaluate_all_policies(db: Session, req: EvaluateRequest) -> EvaluateResponse:
    """
    Load all enabled policies, evaluate each one, log every result, return summary.

    Called from app/routers/agent.py before triggering the orchestrator.
    """
    # Ensure seed data exists
    seed_policies(db)

    policies = db.query(AIPolicy).filter(AIPolicy.enabled == True).order_by(AIPolicy.id).all()

    results: list[SingleEvaluationResult] = []

    for policy in policies:
        evaluator = EVALUATORS.get(policy.policy_type)

        if evaluator:
            try:
                result = evaluator(policy, req)
            except Exception as exc:
                log.error("Policy evaluator %s raised: %s", policy.policy_type, exc)
                result = SingleEvaluationResult(
                    policy_id=policy.id,
                    policy_name=policy.name,
                    policy_type=policy.policy_type,
                    allowed=True,
                    result="ALLOWED",
                    reason=f"Evaluator error (fail-open): {exc}",
                    action="PROCEED",
                )
        else:
            # Unknown / custom policy type — always allow
            result = SingleEvaluationResult(
                policy_id=policy.id,
                policy_name=policy.name,
                policy_type=policy.policy_type,
                allowed=True,
                result="ALLOWED",
                reason="Custom policy type — evaluation skipped (no evaluator registered).",
                action="PROCEED",
            )

        results.append(result)

        # Log every evaluation to the database
        _log_evaluation(db, policy, req, result)

        # Update execution stats on the policy row
        try:
            from datetime import datetime, timezone
            policy.execution_count = (policy.execution_count or 0) + 1
            policy.last_executed_at = datetime.now(timezone.utc)
            db.add(policy)
        except Exception as exc:
            log.warning("Failed to update execution stats for policy %s: %s", policy.id, exc)

    db.commit()

    blocking = [r.policy_name for r in results if not r.allowed]
    overall_allowed = len(blocking) == 0

    return EvaluateResponse(
        overall_allowed=overall_allowed,
        results=results,
        blocking_policies=blocking,
    )


def _log_evaluation(
    db: Session,
    policy: AIPolicy,
    req: EvaluateRequest,
    result: SingleEvaluationResult,
) -> None:
    """Write one PolicyEvaluation row."""
    input_snapshot: dict[str, Any] = {}
    if req.consent_status is not None:
        input_snapshot["consent_status"] = req.consent_status
    if req.intent_score is not None:
        input_snapshot["intent_score"] = req.intent_score
    if req.sdr_id is not None:
        input_snapshot["sdr_id"] = req.sdr_id
    if req.sdr_active_leads is not None:
        input_snapshot["sdr_active_leads"] = req.sdr_active_leads
    if req.sdr_territory is not None:
        input_snapshot["sdr_territory"] = req.sdr_territory
    if req.lead_territory is not None:
        input_snapshot["lead_territory"] = req.lead_territory

    ev = PolicyEvaluation(
        policy_id=policy.id,
        policy_name=policy.name,
        policy_type=policy.policy_type,
        lead_id=req.lead_id,
        input_data=input_snapshot,
        threshold_used=result.threshold_used,
        allowed=result.allowed,
        result=result.result,
        reason=result.reason,
        action=result.action,
    )
    db.add(ev)
    # Commit is done by the caller after processing all policies
