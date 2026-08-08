"""
AI Policies API Router

Endpoints:
  GET    /api/ai/policies              — list all policies
  POST   /api/ai/policies              — create a policy
  GET    /api/ai/policies/evaluations  — list evaluation log (paginated)
  POST   /api/ai/policies/evaluate     — run a manual evaluation
  GET    /api/ai/policies/{id}         — get single policy
  PUT    /api/ai/policies/{id}         — full update
  PATCH  /api/ai/policies/{id}         — partial update
  PATCH  /api/ai/policies/{id}/toggle  — enable/disable
  DELETE /api/ai/policies/{id}         — delete (soft-protected)

NOTE: /evaluations and /evaluate are declared BEFORE /{id} so that
FastAPI's path matching doesn't swallow them as integer IDs.
"""

import logging
from math import ceil
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..models.ai_policy import AIPolicy, PolicyEvaluation
from ..schemas.ai_policy import (
    EvaluateRequest,
    EvaluateResponse,
    EvaluationLogListResponse,
    EvaluationLogResponse,
    PolicyCreate,
    PolicyResponse,
    PolicyToggle,
    PolicyUpdate,
)
from ..security import get_current_user
from ..services.policy_engine import evaluate_all_policies, seed_policies

log = logging.getLogger(__name__)

router = APIRouter(prefix="/ai/policies", tags=["AI Policies"])

# ---------------------------------------------------------------------------
# List
# ---------------------------------------------------------------------------

@router.get("", response_model=list[PolicyResponse])
def list_policies(
    enabled: Optional[bool] = Query(None, description="Filter by enabled status"),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Return all AI policies (seed defaults if empty)."""
    seed_policies(db)
    q = db.query(AIPolicy)
    if enabled is not None:
        q = q.filter(AIPolicy.enabled == enabled)
    return q.order_by(AIPolicy.id).all()


# ---------------------------------------------------------------------------
# Create
# ---------------------------------------------------------------------------

@router.post("", response_model=PolicyResponse, status_code=201)
def create_policy(
    payload: PolicyCreate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Create a new AI policy."""
    policy = AIPolicy(
        name=payload.name,
        description=payload.description,
        policy_type=payload.policy_type,
        configuration=payload.configuration,
        enabled=payload.enabled,
    )
    db.add(policy)
    db.commit()
    db.refresh(policy)
    log.info("AI Policy created: id=%s name=%s by %s", policy.id, policy.name, user.get("email"))
    return policy


# ---------------------------------------------------------------------------
# Evaluation log  (MUST come before /{id})
# ---------------------------------------------------------------------------

@router.get("/evaluations", response_model=EvaluationLogListResponse)
def list_evaluations(
    lead_id: Optional[str] = Query(None),
    policy_type: Optional[str] = Query(None),
    result: Optional[str] = Query(None, description="ALLOWED / BLOCKED / REVIEW"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """Return policy evaluation log (most recent first)."""
    q = db.query(PolicyEvaluation)
    if lead_id:
        q = q.filter(PolicyEvaluation.lead_id == lead_id)
    if policy_type:
        q = q.filter(PolicyEvaluation.policy_type == policy_type)
    if result:
        q = q.filter(PolicyEvaluation.result == result.upper())

    total = q.count()
    offset = (page - 1) * page_size
    rows = q.order_by(PolicyEvaluation.evaluated_at.desc()).offset(offset).limit(page_size).all()

    return EvaluationLogListResponse(
        evaluations=[EvaluationLogResponse.model_validate(r) for r in rows],
        total=total,
        page=page,
        page_size=page_size,
        total_pages=ceil(total / page_size) if total > 0 else 1,
    )


# ---------------------------------------------------------------------------
# Manual evaluate  (MUST come before /{id})
# ---------------------------------------------------------------------------

@router.post("/evaluate", response_model=EvaluateResponse)
def evaluate_policies(
    payload: EvaluateRequest,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Manually evaluate all active policies against supplied lead data.
    Every evaluation is logged to policy_evaluations.
    """
    return evaluate_all_policies(db, payload)


# ---------------------------------------------------------------------------
# Get single
# ---------------------------------------------------------------------------

@router.get("/{policy_id}", response_model=PolicyResponse)
def get_policy(
    policy_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    policy = db.query(AIPolicy).filter(AIPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")
    return policy


# ---------------------------------------------------------------------------
# Full update (PUT)
# ---------------------------------------------------------------------------

@router.put("/{policy_id}", response_model=PolicyResponse)
def replace_policy(
    policy_id: int,
    payload: PolicyCreate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    policy = db.query(AIPolicy).filter(AIPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")

    policy.name = payload.name
    policy.description = payload.description
    policy.policy_type = payload.policy_type
    policy.configuration = payload.configuration
    policy.enabled = payload.enabled

    db.commit()
    db.refresh(policy)
    log.info("AI Policy replaced: id=%s by %s", policy_id, user.get("email"))
    return policy


# ---------------------------------------------------------------------------
# Partial update (PATCH)
# ---------------------------------------------------------------------------

@router.patch("/{policy_id}", response_model=PolicyResponse)
def update_policy(
    policy_id: int,
    payload: PolicyUpdate,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    policy = db.query(AIPolicy).filter(AIPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")

    if payload.name is not None:
        policy.name = payload.name
    if payload.description is not None:
        policy.description = payload.description
    if payload.configuration is not None:
        policy.configuration = payload.configuration
    if payload.enabled is not None:
        policy.enabled = payload.enabled

    db.commit()
    db.refresh(policy)
    log.info("AI Policy updated: id=%s by %s", policy_id, user.get("email"))
    return policy


# ---------------------------------------------------------------------------
# Toggle enable/disable
# ---------------------------------------------------------------------------

@router.patch("/{policy_id}/toggle", response_model=PolicyResponse)
def toggle_policy(
    policy_id: int,
    payload: PolicyToggle,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    policy = db.query(AIPolicy).filter(AIPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")

    policy.enabled = payload.enabled
    db.commit()
    db.refresh(policy)
    state = "enabled" if payload.enabled else "disabled"
    log.info("AI Policy %s: id=%s by %s", state, policy_id, user.get("email"))
    return policy


# ---------------------------------------------------------------------------
# Delete
# ---------------------------------------------------------------------------

@router.delete("/{policy_id}", status_code=204)
def delete_policy(
    policy_id: int,
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    policy = db.query(AIPolicy).filter(AIPolicy.id == policy_id).first()
    if not policy:
        raise HTTPException(status_code=404, detail="Policy not found")

    db.delete(policy)
    db.commit()
    log.info("AI Policy deleted: id=%s by %s", policy_id, user.get("email"))
