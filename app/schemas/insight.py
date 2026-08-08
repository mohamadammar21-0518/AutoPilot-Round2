"""
Pydantic schemas for the AI Insights engine.
"""

from datetime import datetime
from typing import Any, Optional

from pydantic import BaseModel


class InsightResponse(BaseModel):
    id: int
    analysis_run_id: str
    insight_category: str
    insight_type: str
    severity: str
    confidence: Optional[float] = None
    title: str
    description: str
    recommended_action: Optional[str] = None
    evidence: Optional[dict[str, Any]] = None
    generated_at: datetime

    model_config = {"from_attributes": True}


class InsightRunResponse(BaseModel):
    id: str
    started_at: datetime
    completed_at: Optional[datetime] = None
    triggered_by: Optional[str] = None
    policy_evaluations_scanned: Optional[int] = None
    audit_logs_scanned: Optional[int] = None
    insights_generated: Optional[int] = None
    critical_count: Optional[int] = None
    warning_count: Optional[int] = None
    info_count: Optional[int] = None
    error_message: Optional[str] = None
    success: bool

    model_config = {"from_attributes": True}


class InsightsListResponse(BaseModel):
    insights: list[InsightResponse]
    latest_run: Optional[InsightRunResponse] = None
    total: int
    critical_count: int
    warning_count: int
    info_count: int
