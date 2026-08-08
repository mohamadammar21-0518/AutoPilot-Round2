"""
AI Insights API Router

Endpoints:
  GET  /api/ai/insights          — return latest generated insights + run metadata
  POST /api/ai/insights/analyze  — trigger a fresh analysis run (writes to DB)
  GET  /api/ai/insights/runs     — list past analysis runs
"""

import logging
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..models.insight import Insight, InsightRun
from ..schemas.insight import InsightResponse, InsightRunResponse, InsightsListResponse
from ..security import get_current_user
from ..services.insights_engine import run_analysis

log = logging.getLogger(__name__)

router = APIRouter(prefix="/ai/insights", tags=["AI Insights"])


@router.get("", response_model=InsightsListResponse)
def list_insights(
    category: Optional[str] = Query(None, description="Filter by insight_category"),
    severity: Optional[str] = Query(None, description="Filter by severity"),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Return all insights from the most recent analysis run.
    If no analysis has been run yet, return empty results (do NOT auto-generate
    — that would silently mutate state on a GET request).
    """
    q = db.query(Insight)
    if category:
        q = q.filter(Insight.insight_category == category)
    if severity:
        q = q.filter(Insight.severity == severity)
    insights = q.order_by(Insight.generated_at.desc()).all()

    # Latest run metadata
    latest_run: Optional[InsightRun] = (
        db.query(InsightRun)
        .order_by(InsightRun.started_at.desc())
        .first()
    )

    total = len(insights)
    critical = sum(1 for i in insights if i.severity == "critical")
    warning = sum(1 for i in insights if i.severity == "warning")
    info = sum(1 for i in insights if i.severity == "info")

    return InsightsListResponse(
        insights=[InsightResponse.model_validate(i) for i in insights],
        latest_run=InsightRunResponse.model_validate(latest_run) if latest_run else None,
        total=total,
        critical_count=critical,
        warning_count=warning,
        info_count=info,
    )


@router.post("/analyze", response_model=InsightRunResponse)
def trigger_analysis(
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """
    Trigger a fresh analysis run. Reads current DB data, computes insights,
    replaces previous insight records, and returns the run summary.
    """
    actor = user.get("email") or user.get("sub") or "user"
    log.info("Insights analysis triggered by %s", actor)
    run = run_analysis(db, triggered_by=actor)
    return InsightRunResponse.model_validate(run)


@router.get("/runs", response_model=list[InsightRunResponse])
def list_runs(
    limit: int = Query(10, ge=1, le=50),
    db: Session = Depends(get_db),
    user: dict = Depends(get_current_user),
):
    """List recent analysis runs (most recent first)."""
    runs = (
        db.query(InsightRun)
        .order_by(InsightRun.started_at.desc())
        .limit(limit)
        .all()
    )
    return [InsightRunResponse.model_validate(r) for r in runs]
