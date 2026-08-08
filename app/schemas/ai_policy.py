"""
Pydantic schemas for the AI Policies engine.
"""

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel, Field


# ============================================================================
# Policy schemas
# ============================================================================

class PolicyConfigBase(BaseModel):
    """Free-form config — validated per policy_type in the engine."""
    model_config = {"extra": "allow"}


class PolicyCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=255)
    description: Optional[str] = None
    policy_type: str = Field(..., min_length=1, max_length=100)
    configuration: dict[str, Any] = Field(default_factory=dict)
    enabled: bool = True


class PolicyUpdate(BaseModel):
    name: Optional[str] = Field(None, min_length=1, max_length=255)
    description: Optional[str] = None
    configuration: Optional[dict[str, Any]] = None
    enabled: Optional[bool] = None


class PolicyToggle(BaseModel):
    enabled: bool


class PolicyResponse(BaseModel):
    id: int
    name: str
    description: Optional[str] = None
    policy_type: str
    configuration: dict[str, Any]
    enabled: bool
    execution_count: int
    last_executed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


# ============================================================================
# Evaluation schemas
# ============================================================================

class EvaluateRequest(BaseModel):
    """
    Input for a policy evaluation call.
    All fields are optional — engine uses only what each policy needs.
    """
    lead_id: Optional[str] = None

    # Consent & Outreach
    consent_status: Optional[str] = None

    # ICP Outreach Threshold
    intent_score: Optional[float] = None

    # Territory & SDR Capacity
    sdr_id: Optional[str] = None
    sdr_active_leads: Optional[int] = None
    sdr_territory: Optional[str] = None
    lead_territory: Optional[str] = None


class SingleEvaluationResult(BaseModel):
    policy_id: int
    policy_name: str
    policy_type: str
    allowed: bool
    result: str          # ALLOWED / BLOCKED / REVIEW
    reason: str
    action: str          # PROCEED / BLOCK_OUTREACH / WORKBENCH / REASSIGN / etc.
    threshold_used: Optional[float] = None


class EvaluateResponse(BaseModel):
    overall_allowed: bool
    results: list[SingleEvaluationResult]
    blocking_policies: list[str]   # names of policies that blocked


class EvaluationLogResponse(BaseModel):
    id: int
    policy_id: int
    policy_name: Optional[str] = None
    policy_type: Optional[str] = None
    lead_id: Optional[str] = None
    input_data: Optional[dict[str, Any]] = None
    threshold_used: Optional[float] = None
    allowed: bool
    result: str
    reason: str
    action: str
    evaluated_at: datetime

    model_config = {"from_attributes": True}


class EvaluationLogListResponse(BaseModel):
    evaluations: list[EvaluationLogResponse]
    total: int
    page: int
    page_size: int
    total_pages: int
