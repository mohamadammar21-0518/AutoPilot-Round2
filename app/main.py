# app/main.py

"""
FastAPI Application Entry Point

This is the main application file that:
- Creates the FastAPI app instance
- Configures CORS middleware
- Configures Audit middleware
- Registers all API routers
- Sets up authorization middleware
"""

import io
import logging
import os

from fastapi import APIRouter, Depends, FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse

from .authz import AuthzEngine
from .core.storage import GCSStorage, LocalStorage, StorageBackend
from .middleware import AuditMiddleware
from .routers import (
    admin_router,
    agent_router,
    ai_policies_router,
    insights_router,
    data_manager_router,
    audit_router,
    auth_router,
    examples_router,
    health_router,
    items_router,
)
from .security import get_current_user, verify_access

log = logging.getLogger(__name__)


# =============================================================================
# BASE PATH CONFIGURATION
# =============================================================================

BASE_PATH = os.getenv("BASE_PATH", "")

if BASE_PATH and not BASE_PATH.startswith("/"):
    BASE_PATH = f"/{BASE_PATH}"

if BASE_PATH == "/":
    BASE_PATH = ""

log.info(f"API Base Path: '{BASE_PATH}' (empty means root)")


# =============================================================================
# APPLICATION SETUP
# =============================================================================

app = FastAPI(
    title="AutoPilot API",
    description="AI Command Center — Full-stack template with FastAPI, Next.js, and PostgreSQL",
    version="2.0.0",
    docs_url=f"{BASE_PATH}/api/docs",
    redoc_url=f"{BASE_PATH}/api/redoc",
    openapi_url=f"{BASE_PATH}/api/openapi.json",
)


# =============================================================================
# CORS CONFIGURATION
# =============================================================================

cors_origins = [
    # Vite frontend
    "http://localhost:5173",
    "http://127.0.0.1:5173",

    # Other possible frontend ports
    "http://localhost:3000",
    "http://127.0.0.1:3000",

    "http://localhost:3001",
    "http://127.0.0.1:3001",
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)


# =============================================================================
# AUDIT MIDDLEWARE
# =============================================================================

app.add_middleware(AuditMiddleware)


# =============================================================================
# API ROUTER WITH AUTHORIZATION
# =============================================================================

api_router = APIRouter(
    prefix=f"{BASE_PATH}/api",
    dependencies=[Depends(verify_access)],
)


# =============================================================================
# STORAGE DEPENDENCY
# =============================================================================

def get_storage_dependency() -> StorageBackend:
    """Get the appropriate storage backend based on environment."""

    backend = os.getenv("STORAGE_BACKEND", "local")

    if backend == "gcs":
        bucket = os.getenv("GCS_BUCKET")
        prefix = os.getenv("GCS_PREFIX", "")

        if not bucket:
            raise ValueError(
                "GCS_BUCKET environment variable is required"
            )

        return GCSStorage(bucket, prefix)

    path = os.getenv(
        "LOCAL_STORAGE_PATH",
        "./document_storage",
    )

    return LocalStorage(path)


# =============================================================================
# INCLUDE ROUTERS
# =============================================================================

# Health checks
api_router.include_router(health_router)

# Authentication
api_router.include_router(auth_router)

# Admin
api_router.include_router(admin_router)

# Audit logs
api_router.include_router(audit_router)

# Items
api_router.include_router(items_router)

# Agent / Supervity Auto integration
api_router.include_router(agent_router)

# AI Policies engine
api_router.include_router(ai_policies_router)

# AI Insights engine
api_router.include_router(insights_router)

# Data Manager — integration health
api_router.include_router(data_manager_router)

# Authorization examples
api_router.include_router(examples_router)


# =============================================================================
# FILE STORAGE ENDPOINTS
# =============================================================================

@api_router.get(
    "/files/",
    tags=["Files"],
)
async def list_files(
    prefix: str = "",
    storage: StorageBackend = Depends(get_storage_dependency),
    user: dict = Depends(get_current_user),
):
    """List all files in storage."""

    files = await storage.list_files(prefix)

    return {
        "files": files,
        "count": len(files),
    }


@api_router.post(
    "/files/{file_path:path}",
    tags=["Files"],
)
async def upload_file(
    file_path: str,
    file: UploadFile = File(...),
    storage: StorageBackend = Depends(get_storage_dependency),
    user: dict = Depends(get_current_user),
):
    """Upload a file to storage."""

    content = await file.read()

    url = await storage.save(
        file_path,
        content,
        file.content_type,
    )

    return {
        "path": file_path,
        "url": url,
        "content_type": file.content_type,
        "size": len(content),
    }


@api_router.get(
    "/files/{file_path:path}",
    tags=["Files"],
)
async def download_file(
    file_path: str,
    storage: StorageBackend = Depends(get_storage_dependency),
    user: dict = Depends(get_current_user),
):
    """Download a file from storage."""

    try:
        content, content_type = await storage.load(file_path)

        return StreamingResponse(
            io.BytesIO(content),
            media_type=content_type or "application/octet-stream",
            headers={
                "Content-Disposition": (
                    f'attachment; filename="{file_path}"'
                )
            },
        )

    except FileNotFoundError:
        raise HTTPException(
            status_code=404,
            detail="File not found",
        )


@api_router.delete(
    "/files/{file_path:path}",
    tags=["Files"],
)
async def delete_file(
    file_path: str,
    storage: StorageBackend = Depends(get_storage_dependency),
    user: dict = Depends(get_current_user),
):
    """Delete a file from storage."""

    await storage.delete(file_path)

    return {
        "status": "deleted",
        "path": file_path,
    }


# =============================================================================
# MOUNT API ROUTER
# =============================================================================

app.include_router(api_router)


# =============================================================================
# ROOT ENDPOINT
# =============================================================================

@app.get("/")
async def root():
    """Root endpoint - API information."""

    return {
        "name": "AutoPilot API",
        "version": "2.0.0",
        "docs": f"{BASE_PATH}/api/docs",
        "health": f"{BASE_PATH}/api/health",
        "base_path": BASE_PATH or "/",
    }


# =============================================================================
# BASE PATH ROOT
# =============================================================================

if BASE_PATH:

    @app.get(BASE_PATH)
    async def base_path_root():
        """Base path root endpoint."""

        return {
            "name": "AutoPilot API",
            "version": "2.0.0",
            "docs": f"{BASE_PATH}/api/docs",
            "health": f"{BASE_PATH}/api/health",
            "base_path": BASE_PATH,
        }
