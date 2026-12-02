import logging
from time import monotonic

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    uptime_seconds: int


def create_operations_router(
    engine: Engine,
    service_version: str,
    started_at: float,
) -> APIRouter:
    router = APIRouter(tags=["operations"])

    @router.get("/healthz", response_model=HealthResponse)
    def healthz() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service="myitaru-python-api",
            version=service_version,
            uptime_seconds=max(0, int(monotonic() - started_at)),
        )

    @router.get("/readyz")
    def readyz() -> dict[str, str]:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
                tables = set(inspect(connection).get_table_names())
        except SQLAlchemyError as exc:
            logger.warning("Database readiness check failed (%s)", type(exc).__name__)
            raise HTTPException(
                status_code=503,
                detail={"code": "DATABASE_UNAVAILABLE"},
            ) from exc

        if not {"pasien", "janji_temu"}.issubset(tables):
            raise HTTPException(
                status_code=503,
                detail={"code": "DATABASE_SCHEMA_NOT_READY"},
            )
        return {"status": "ready", "database": "connected"}

    return router
