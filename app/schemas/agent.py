from typing import Any

from pydantic import BaseModel, Field


class AgentRunRequest(BaseModel):
    visitor_id: str = Field(..., min_length=1)
    prospect_id: str | None = None
    job_title: str | None = None
    email: str | None = None
    company_domain: str | None = None
    company_name: str | None = None
    visited_url: str | None = None
    visit_duration: int | None = None
    campaign: str | None = None
    source: str | None = None
    event_id: str | None = None
    activity_type: str | None = None
    slack_recipient: str | None = None


class AgentRunResponse(BaseModel):
    accepted: bool
    message: str
    raw: dict[str, Any] = {}