import logging

from fastapi import APIRouter, HTTPException

from ..schemas.agent import AgentRunRequest, AgentRunResponse
from ..services.auto_client import execute_orchestrator

log = logging.getLogger(__name__)

router = APIRouter(prefix="/agent", tags=["Agent"])


@router.post("/trigger", response_model=AgentRunResponse)
async def trigger_agent(payload: AgentRunRequest):
    """Trigger the Inbound Revenue Capture Orchestrator."""

    inputs = {
        "visitor_id": payload.visitor_id,
        "prospect_id": payload.prospect_id,
        "job_title": payload.job_title,
        "email": payload.email,
        "company_domain": payload.company_domain,
        "company_name": payload.company_name,
        "visited_url": payload.visited_url,
        "visit_duration": payload.visit_duration,
        "campaign": payload.campaign,
        "source": payload.source,
        "event_id": payload.event_id,
        "activity_type": payload.activity_type,
        "slack_recipient": payload.slack_recipient,
    }

    # Remove fields that were not provided
    inputs = {
        key: value
        for key, value in inputs.items()
        if value is not None
    }

    try:
        result = await execute_orchestrator(inputs)

    except Exception as e:
        log.exception("Failed to trigger Supervity Orchestrator")
        raise HTTPException(
            status_code=502,
            detail=str(e),
        )

    return AgentRunResponse(
        accepted=result.get("accepted", False),
        message=result.get("message", ""),
        raw=result,
    )