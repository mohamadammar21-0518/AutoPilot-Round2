import json
import os

import httpx


async def execute_orchestrator(inputs: dict) -> dict:
    api_key = os.getenv("AUTO_WORKFLOW_API_KEY")

    base_url = os.getenv(
        "AUTO_API_BASE_URL",
        "https://auto-workflow-api.supervity.ai",
    )

    workflow_id = os.getenv("ORCHESTRATOR_WORKFLOW_ID")

    active_org = os.getenv(
        "AUTO_ACTIVE_ORG",
        "Mohamad Ammar Workspace",
    )

    active_team = os.getenv(
        "AUTO_ACTIVE_TEAM",
        "NOVA",
    )

    team_key = os.getenv(
        "AUTO_TEAM_KEY",
        "NOVA",
    )

    timezone = os.getenv(
        "AUTO_USER_TIMEZONE",
        "Asia/Kuala_Lumpur",
    )

    if not api_key:
        return {
            "accepted": False,
            "message": "AUTO_WORKFLOW_API_KEY is not configured.",
            "raw": {},
        }

    if not workflow_id:
        return {
            "accepted": False,
            "message": "ORCHESTRATOR_WORKFLOW_ID is not configured.",
            "raw": {},
        }

    url = (
        f"{base_url.rstrip('/')}"
        "/api/v1/workflow-runs/execute/stream"
    )

    headers = {
        "Authorization": f"Bearer {api_key}",
        "x-source": "external",
        "x-active-org": active_org,
        "x-active-team": active_team,
        "x-teamKey": team_key,
        "x-user-timezone": timezone,
    }

    form_data = {
        "workflowId": workflow_id,
    }

    for key, value in inputs.items():
        if value is not None:
            form_data[f"inputs[{key}]"] = str(value)

    try:
        timeout = httpx.Timeout(
            connect=30.0,
            read=300.0,
            write=30.0,
            pool=30.0,
        )

        async with httpx.AsyncClient(timeout=timeout) as client:
            response = await client.post(
                url,
                headers=headers,
                data=form_data,
            )

        raw_text = response.text

        if not response.is_success:
            return {
                "accepted": False,
                "message": (
                    f"Supervity Auto returned HTTP "
                    f"{response.status_code}."
                ),
                "raw": {
                    "status_code": response.status_code,
                    "response": raw_text,
                },
            }

        workflow_status = None
        workflow_run_id = None
        events = []

        for line in raw_text.splitlines():
            line = line.strip()

            if not line.startswith("data:"):
                continue

            data_text = line[5:].strip()

            if not data_text:
                continue

            try:
                event_data = json.loads(data_text)
            except json.JSONDecodeError:
                continue

            events.append(event_data)

            content = event_data.get("content")

            if not isinstance(content, dict):
                continue

            if content.get("workflowRunId"):
                workflow_run_id = content.get("workflowRunId")

            if content.get("status"):
                workflow_status = content.get("status")

        normalized_status = (
            str(workflow_status).lower()
            if workflow_status
            else None
        )

        successful_statuses = {
            "completed",
            "complete",
            "success",
            "succeeded",
        }

        failed_statuses = {
            "failed",
            "failure",
            "error",
            "cancelled",
            "canceled",
        }

        if normalized_status in successful_statuses:
            return {
                "accepted": True,
                "message": "Supervity Auto workflow completed successfully.",
                "raw": {
                    "status_code": response.status_code,
                    "workflow_status": workflow_status,
                    "workflow_run_id": workflow_run_id,
                    "events": events,
                    "response": raw_text,
                },
            }

        if normalized_status in failed_statuses:
            return {
                "accepted": False,
                "message": (
                    f"Supervity Auto workflow failed "
                    f"with status: {workflow_status}."
                ),
                "raw": {
                    "status_code": response.status_code,
                    "workflow_status": workflow_status,
                    "workflow_run_id": workflow_run_id,
                    "events": events,
                    "response": raw_text,
                },
            }

        return {
            "accepted": True,
            "message": (
                "Supervity Auto accepted the workflow request, "
                "but no final workflow status was detected."
            ),
            "raw": {
                "status_code": response.status_code,
                "workflow_status": workflow_status,
                "workflow_run_id": workflow_run_id,
                "events": events,
                "response": raw_text,
            },
        }

    except httpx.RequestError as exc:
        return {
            "accepted": False,
            "message": f"Failed to connect to Supervity Auto: {exc}",
            "raw": {},
        }

    except Exception as exc:
        return {
            "accepted": False,
            "message": (
                f"Unexpected error while processing "
                f"Supervity workflow: {exc}"
            ),
            "raw": {},
        }
