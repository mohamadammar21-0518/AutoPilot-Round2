from .admin import router as admin_router
from .agent import router as agent_router
from .ai_policies import router as ai_policies_router
from .audit import router as audit_router
from .auth import router as auth_router
from .examples import router as examples_router
from .health import router as health_router
from .data_manager import router as data_manager_router
from .insights import router as insights_router
from .items import router as items_router


__all__ = [
    "health_router",
    "auth_router",
    "admin_router",
    "agent_router",
    "ai_policies_router",
    "audit_router",
    "data_manager_router",
    "insights_router",
    "items_router",
    "examples_router",
]
