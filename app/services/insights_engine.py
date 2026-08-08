"""
Sales Intelligence Insights Engine

Derives real insights from the operational data already in the database:
  - policy_evaluations  (lead-level decisions logged by the agent router)
  - audit_logs          (every API request logged by AuditMiddleware)
  - ai_policies         (execution counts, enabled status)

Five insight categories matching Round 2 requirements:
  1. high_intent      — leads with strong intent signals (score present in evaluations)
  2. buying_group     — multiple leads from the same company domain in a time window
  3. rep_capacity     — routing risk from capacity-blocked evaluations
  4. duplicate_lead   — near-duplicate leads (same email or same domain + similar activity)
  5. consent_anomaly  — consent policy blocks and missing-consent patterns

HONESTY PRINCIPLE:
  If a category has no evidence, the function returns an empty list rather than
  fabricating metrics.  The UI will show "No data yet for this category."
"""

import logging
import uuid
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy.orm import Session

from ..models.ai_policy import AIPolicy, PolicyEvaluation
from ..models.audit import AuditLog
from ..models.insight import Insight, InsightRun

log = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

WINDOW_DAYS = 30          # rolling window for all analysis
BUYING_GROUP_WINDOW_DAYS = 7   # tighter window for buying-group detection
MIN_INTENT_SCORE = 0.0    # any numeric score triggers high-intent analysis
HIGH_INTENT_THRESHOLD = 6.0   # score >= this = high intent signal


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _now() -> datetime:
    return datetime.now(timezone.utc)


def _window_start(days: int = WINDOW_DAYS) -> datetime:
    return _now() - timedelta(days=days)


def _safe_float(val: Any) -> float | None:
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


# ---------------------------------------------------------------------------
# 1. HIGH-INTENT ANONYMOUS ACCOUNTS
# ---------------------------------------------------------------------------

def _high_intent_insights(
    evaluations: list[PolicyEvaluation],
) -> list[dict]:
    """
    Find leads that passed or failed the ICP threshold check — they had a
    numeric intent score.  Group by lead_id; pick the highest score per lead.
    Flag leads with score >= HIGH_INTENT_THRESHOLD that were BLOCKED by some
    other policy (consent/capacity) — they are high-value leads being missed.
    """
    # lead_id → best score + evaluation details
    lead_scores: dict[str, dict] = {}

    for ev in evaluations:
        if ev.policy_type != "icp_threshold":
            continue
        if ev.threshold_used is None:
            continue
        input_data = ev.input_data or {}
        score = _safe_float(input_data.get("intent_score"))
        if score is None:
            continue
        lid = ev.lead_id or "unknown"
        existing = lead_scores.get(lid, {})
        if score > existing.get("score", -1):
            lead_scores[lid] = {
                "lead_id": lid,
                "score": score,
                "threshold": ev.threshold_used,
                "result": ev.result,
                "action": ev.action,
                "evaluation_id": ev.id,
                "evaluated_at": ev.evaluated_at.isoformat() if ev.evaluated_at else None,
                "input_data": input_data,
            }

    if not lead_scores:
        return []

    insights = []

    # High-intent leads blocked by the score threshold itself (score < threshold)
    blocked_high = [
        v for v in lead_scores.values()
        if v["result"] == "BLOCKED" and v["score"] >= HIGH_INTENT_THRESHOLD - 1
    ]
    if blocked_high:
        examples = sorted(blocked_high, key=lambda x: -x["score"])[:5]
        insights.append({
            "insight_category": "high_intent",
            "insight_type": "alert",
            "severity": "warning",
            "confidence": 0.85,
            "title": f"{len(blocked_high)} High-Intent Lead(s) Blocked by ICP Threshold",
            "description": (
                f"{len(blocked_high)} lead(s) with intent scores near or above "
                f"{HIGH_INTENT_THRESHOLD} were blocked by the current ICP threshold "
                f"({examples[0]['threshold']:.0f}). These leads may warrant manual review "
                f"or a threshold adjustment."
            ),
            "recommended_action": (
                "Review the ICP Outreach Threshold in AI Policies. "
                "Consider lowering the threshold or manually routing these leads."
            ),
            "evidence": {
                "blocked_count": len(blocked_high),
                "threshold_applied": examples[0]["threshold"],
                "top_leads": [
                    {
                        "lead_id": e["lead_id"],
                        "intent_score": e["score"],
                        "evaluation_id": e["evaluation_id"],
                        "evaluated_at": e["evaluated_at"],
                    }
                    for e in examples
                ],
            },
        })

    # High-intent leads that passed — informational insight
    passed = [v for v in lead_scores.values() if v["result"] == "ALLOWED" and v["score"] >= HIGH_INTENT_THRESHOLD]
    if passed:
        insights.append({
            "insight_category": "high_intent",
            "insight_type": "trend",
            "severity": "info",
            "confidence": 0.90,
            "title": f"{len(passed)} High-Intent Lead(s) Cleared for Outreach",
            "description": (
                f"{len(passed)} lead(s) with intent scores ≥ {HIGH_INTENT_THRESHOLD:.0f} "
                f"passed all policies and were cleared for outreach in the last "
                f"{WINDOW_DAYS} days."
            ),
            "recommended_action": "Verify these leads have been picked up by an SDR promptly.",
            "evidence": {
                "cleared_count": len(passed),
                "avg_score": round(sum(v["score"] for v in passed) / len(passed), 1),
                "sample_lead_ids": [v["lead_id"] for v in passed[:5]],
            },
        })

    return insights


# ---------------------------------------------------------------------------
# 2. BUYING-GROUP SIGNALS
# ---------------------------------------------------------------------------

def _buying_group_insights(
    evaluations: list[PolicyEvaluation],
) -> list[dict]:
    """
    Multiple leads from the same company_domain active in a 7-day window
    → buying-group signal.
    """
    window = _window_start(BUYING_GROUP_WINDOW_DAYS)
    recent = [ev for ev in evaluations if ev.evaluated_at and ev.evaluated_at >= window]

    # Group by company_domain
    domain_leads: dict[str, list[dict]] = defaultdict(list)
    for ev in recent:
        input_data = ev.input_data or {}
        domain = (
            input_data.get("company_domain")
            or input_data.get("lead_territory")
            or ""
        )
        if not domain:
            continue
        domain_leads[domain].append({
            "lead_id": ev.lead_id,
            "email": input_data.get("email"),
            "job_title": input_data.get("job_title"),
            "evaluation_id": ev.id,
            "evaluated_at": ev.evaluated_at.isoformat() if ev.evaluated_at else None,
            "result": ev.result,
        })

    insights = []
    for domain, leads in domain_leads.items():
        unique_leads = {l["lead_id"] for l in leads if l["lead_id"]}
        if len(unique_leads) < 2:
            continue
        strength = min(0.95, 0.5 + 0.1 * len(unique_leads))
        severity = "critical" if len(unique_leads) >= 4 else "warning"
        insights.append({
            "insight_category": "buying_group",
            "insight_type": "pattern",
            "severity": severity,
            "confidence": round(strength, 2),
            "title": f"Buying-Group Signal: {len(unique_leads)} Contacts from {domain}",
            "description": (
                f"{len(unique_leads)} distinct leads from {domain} triggered the "
                f"agent within the last {BUYING_GROUP_WINDOW_DAYS} days. "
                f"This co-ordinated activity suggests an active buying group."
            ),
            "recommended_action": (
                f"Assign an account executive to {domain}. "
                "Coordinate outreach to avoid duplicate contact."
            ),
            "evidence": {
                "domain": domain,
                "contact_count": len(unique_leads),
                "window_days": BUYING_GROUP_WINDOW_DAYS,
                "contacts": [
                    {
                        "lead_id": l["lead_id"],
                        "email": l["email"],
                        "job_title": l["job_title"],
                        "evaluation_id": l["evaluation_id"],
                        "result": l["result"],
                    }
                    for l in leads[:8]
                ],
            },
        })

    # Sort strongest signals first
    insights.sort(key=lambda x: -x["evidence"]["contact_count"])
    return insights[:5]  # cap at 5 to keep the page readable


# ---------------------------------------------------------------------------
# 3. REP CAPACITY / ROUTING RISK
# ---------------------------------------------------------------------------

def _rep_capacity_insights(
    evaluations: list[PolicyEvaluation],
) -> list[dict]:
    """
    territory_capacity evaluations that were BLOCKED or REVIEW signal
    routing risk — reps over capacity or territory mismatches.
    """
    capacity_evals = [
        ev for ev in evaluations
        if ev.policy_type == "territory_capacity" and ev.result in ("BLOCKED", "REVIEW")
    ]

    if not capacity_evals:
        return []

    # Group by action
    action_counts = Counter(ev.action for ev in capacity_evals)
    overload_count = action_counts.get("WORKBENCH", 0)
    reassign_count = action_counts.get("REASSIGN", 0)
    total_risk = len(capacity_evals)

    # Collect affected leads
    affected_leads = [
        {
            "lead_id": ev.lead_id,
            "action": ev.action,
            "reason": ev.reason[:120] if ev.reason else "",
            "evaluation_id": ev.id,
            "evaluated_at": ev.evaluated_at.isoformat() if ev.evaluated_at else None,
        }
        for ev in capacity_evals[:10]
    ]

    severity = "critical" if overload_count >= 3 else "warning"
    insights = [{
        "insight_category": "rep_capacity",
        "insight_type": "alert",
        "severity": severity,
        "confidence": 0.88,
        "title": f"{total_risk} Lead Routing Event(s) Flagged — Capacity/Territory Risk",
        "description": (
            f"{total_risk} leads were flagged by the Territory & SDR Capacity policy "
            f"in the last {WINDOW_DAYS} days. "
            f"{overload_count} sent to Workbench (rep at capacity), "
            f"{reassign_count} marked for reassignment (territory mismatch)."
        ),
        "recommended_action": (
            "Review Workbench for unassigned leads. "
            "Consider increasing SDR capacity limits in AI Policies "
            "or redistributing territory assignments."
        ),
        "evidence": {
            "total_flagged": total_risk,
            "workbench_escalations": overload_count,
            "territory_mismatches": reassign_count,
            "affected_leads": affected_leads,
        },
    }]
    return insights


# ---------------------------------------------------------------------------
# 4. DUPLICATE / NEAR-DUPLICATE LEADS
# ---------------------------------------------------------------------------

def _duplicate_lead_insights(
    evaluations: list[PolicyEvaluation],
) -> list[dict]:
    """
    Detect leads that appear multiple times with the same email or
    same (company_domain + job_title) combination.
    """
    email_map: dict[str, list[dict]] = defaultdict(list)
    domain_title_map: dict[str, list[dict]] = defaultdict(list)

    for ev in evaluations:
        input_data = ev.input_data or {}
        email = (input_data.get("email") or "").lower().strip()
        domain = (input_data.get("company_domain") or "").lower().strip()
        title = (input_data.get("job_title") or "").lower().strip()
        lid = ev.lead_id or "unknown"

        rec = {
            "lead_id": lid,
            "email": email,
            "company_domain": domain,
            "job_title": title,
            "evaluation_id": ev.id,
            "evaluated_at": ev.evaluated_at.isoformat() if ev.evaluated_at else None,
        }

        if email and email != "unknown":
            email_map[email].append(rec)
        if domain and title:
            domain_title_map[f"{domain}|{title}"].append(rec)

    insights = []

    # Email duplicates
    email_dupes = {k: v for k, v in email_map.items() if len(v) >= 2}
    if email_dupes:
        total_dupes = sum(len(v) for v in email_dupes.values())
        examples = list(email_dupes.items())[:5]
        insights.append({
            "insight_category": "duplicate_lead",
            "insight_type": "anomaly",
            "severity": "warning",
            "confidence": 0.92,
            "title": f"{len(email_dupes)} Email Address(es) Submitted Multiple Times",
            "description": (
                f"{len(email_dupes)} unique email address(es) appear in "
                f"{total_dupes} separate lead submissions. "
                f"These are likely duplicate or repeated entries that could lead "
                f"to duplicate outreach."
            ),
            "recommended_action": (
                "De-duplicate leads before routing to SDRs. "
                "Consider adding a deduplication check to the orchestrator flow."
            ),
            "evidence": {
                "duplicate_email_count": len(email_dupes),
                "total_submissions": total_dupes,
                "examples": [
                    {
                        "email": email,
                        "submission_count": len(records),
                        "lead_ids": [r["lead_id"] for r in records],
                        "evaluation_ids": [r["evaluation_id"] for r in records],
                    }
                    for email, records in examples
                ],
            },
        })

    # Domain + title duplicates
    dt_dupes = {k: v for k, v in domain_title_map.items() if len(v) >= 2}
    if dt_dupes:
        examples = list(dt_dupes.items())[:3]
        insights.append({
            "insight_category": "duplicate_lead",
            "insight_type": "anomaly",
            "severity": "info",
            "confidence": 0.75,
            "title": f"{len(dt_dupes)} Probable Near-Duplicate Lead(s) (Domain + Title Match)",
            "description": (
                f"{len(dt_dupes)} domain/job-title combination(s) were submitted "
                f"more than once. These may be the same contact submitted via "
                f"different visitor sessions."
            ),
            "recommended_action": "Review these contacts and merge or suppress duplicates before routing.",
            "evidence": {
                "near_duplicate_groups": len(dt_dupes),
                "examples": [
                    {
                        "key": k,
                        "submission_count": len(v),
                        "lead_ids": [r["lead_id"] for r in v],
                    }
                    for k, v in examples
                ],
            },
        })

    return insights


# ---------------------------------------------------------------------------
# 5. CONSENT / COMPLIANCE ANOMALIES
# ---------------------------------------------------------------------------

def _consent_insights(
    evaluations: list[PolicyEvaluation],
) -> list[dict]:
    """
    Analyse consent_outreach evaluations for blocked/missing consent patterns.
    """
    consent_evals = [
        ev for ev in evaluations
        if ev.policy_type == "consent_outreach"
    ]

    if not consent_evals:
        return []

    blocked = [ev for ev in consent_evals if ev.result in ("BLOCKED", "REVIEW")]
    allowed = [ev for ev in consent_evals if ev.result == "ALLOWED"]

    insights = []

    if blocked:
        # Categorise the reason
        missing = [ev for ev in blocked if "missing" in (ev.reason or "").lower()]
        invalid = [ev for ev in blocked if "missing" not in (ev.reason or "").lower()]

        description_parts = []
        if missing:
            description_parts.append(f"{len(missing)} with missing consent")
        if invalid:
            description_parts.append(f"{len(invalid)} with invalid consent status")

        affected_leads = [
            {
                "lead_id": ev.lead_id,
                "consent_status": (ev.input_data or {}).get("consent_status", "not provided"),
                "action": ev.action,
                "evaluation_id": ev.id,
                "evaluated_at": ev.evaluated_at.isoformat() if ev.evaluated_at else None,
            }
            for ev in blocked[:10]
        ]

        severity = "critical" if len(missing) >= 3 else "warning"
        insights.append({
            "insight_category": "consent_anomaly",
            "insight_type": "alert",
            "severity": severity,
            "confidence": 0.95,
            "title": f"{len(blocked)} Lead(s) Blocked — Consent / Compliance Issue",
            "description": (
                f"{len(blocked)} outreach attempt(s) were blocked by the Consent & Outreach "
                f"policy in the last {WINDOW_DAYS} days "
                f"({', '.join(description_parts) if description_parts else 'consent invalid'}). "
                f"These leads require human review before any contact."
            ),
            "recommended_action": (
                "Review blocked leads in Workbench. "
                "Obtain valid consent before attempting outreach. "
                "Verify the Consent & Outreach Policy allowed_statuses list is correct."
            ),
            "evidence": {
                "total_blocked": len(blocked),
                "missing_consent": len(missing),
                "invalid_consent": len(invalid),
                "compliance_rate": round(len(allowed) / len(consent_evals) * 100, 1) if consent_evals else 0,
                "affected_leads": affected_leads,
            },
        })

    # If consent check is passing for everything — good news signal
    if allowed and not blocked:
        insights.append({
            "insight_category": "consent_anomaly",
            "insight_type": "trend",
            "severity": "info",
            "confidence": 0.90,
            "title": "100% Consent Compliance in Active Window",
            "description": (
                f"All {len(allowed)} lead(s) evaluated against the Consent & Outreach "
                f"policy passed in the last {WINDOW_DAYS} days. "
                f"No consent violations detected."
            ),
            "recommended_action": "Maintain current consent collection practices.",
            "evidence": {
                "compliant_leads": len(allowed),
                "violations": 0,
            },
        })

    return insights


# ---------------------------------------------------------------------------
# Main engine entry point
# ---------------------------------------------------------------------------

def run_analysis(db: Session, triggered_by: str = "user") -> InsightRun:
    """
    Run the full insights analysis pipeline against current DB data.
    Deletes the previous run's insights and writes a fresh batch.

    Returns the InsightRun record for the new run.
    """
    run_id = str(uuid.uuid4())
    run = InsightRun(
        id=run_id,
        triggered_by=triggered_by,
    )
    db.add(run)
    db.flush()  # get run into session without committing yet

    try:
        window = _window_start()

        # Load source data
        evaluations: list[PolicyEvaluation] = (
            db.query(PolicyEvaluation)
            .filter(PolicyEvaluation.evaluated_at >= window)
            .order_by(PolicyEvaluation.evaluated_at.desc())
            .all()
        )

        audit_count: int = (
            db.query(AuditLog)
            .filter(AuditLog.timestamp >= window)
            .count()
        )

        log.info(
            "Insights analysis started: run_id=%s evals=%d audit_logs=%d",
            run_id, len(evaluations), audit_count,
        )

        # Run all analysers
        all_raw_insights: list[dict] = []
        all_raw_insights.extend(_high_intent_insights(evaluations))
        all_raw_insights.extend(_buying_group_insights(evaluations))
        all_raw_insights.extend(_rep_capacity_insights(evaluations))
        all_raw_insights.extend(_duplicate_lead_insights(evaluations))
        all_raw_insights.extend(_consent_insights(evaluations))

        # Delete previous insights
        db.query(Insight).delete()

        # Persist new insights
        insight_objects = []
        for raw in all_raw_insights:
            obj = Insight(
                analysis_run_id=run_id,
                insight_category=raw["insight_category"],
                insight_type=raw["insight_type"],
                severity=raw["severity"],
                confidence=raw.get("confidence"),
                title=raw["title"],
                description=raw["description"],
                recommended_action=raw.get("recommended_action"),
                evidence=raw.get("evidence"),
            )
            db.add(obj)
            insight_objects.append(obj)

        # Update run metadata
        run.completed_at = _now()
        run.policy_evaluations_scanned = len(evaluations)
        run.audit_logs_scanned = audit_count
        run.insights_generated = len(insight_objects)
        run.critical_count = sum(1 for o in insight_objects if o.severity == "critical")
        run.warning_count = sum(1 for o in insight_objects if o.severity == "warning")
        run.info_count = sum(1 for o in insight_objects if o.severity == "info")
        run.success = True

        db.commit()
        log.info(
            "Insights analysis complete: run_id=%s insights=%d",
            run_id, len(insight_objects),
        )

    except Exception as exc:
        log.exception("Insights analysis failed: %s", exc)
        run.error_message = str(exc)
        run.success = False
        run.completed_at = _now()
        db.commit()

    return run
