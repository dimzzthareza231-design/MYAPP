import logging
import os
from time import monotonic

from fastapi import FastAPI, HTTPException, Request
from pydantic import BaseModel
from sqlalchemy import inspect, text
from sqlalchemy.exc import SQLAlchemyError
from starlette.responses import JSONResponse

from backend.app.auth import verify_staff_token
from backend.app.database import create_database_engine, create_session_factory

logger = logging.getLogger(__name__)


class HealthResponse(BaseModel):
    status: str
    service: str
    version: str
    uptime_seconds: int


def create_app(
    database_url: str | None = None,
    staff_session_secret: str | None = None,
) -> FastAPI:
    service = FastAPI(title="MYITARU Python API", version="0.2.0")
    engine = create_database_engine(database_url)
    started_at = monotonic()
    session_secret = (
        staff_session_secret
        if staff_session_secret is not None
        else os.getenv("STAFF_SESSION_SECRET", "")
    )
    service.state.database_engine = engine
    service.state.session_factory = create_session_factory(engine)

    @service.get("/healthz", response_model=HealthResponse, tags=["operations"])
    def healthz() -> HealthResponse:
        return HealthResponse(
            status="ok",
            service="myitaru-python-api",
            version=service.version,
            uptime_seconds=max(0, int(monotonic() - started_at)),
        )

    @service.get("/readyz", tags=["operations"])
    def readyz() -> dict[str, str]:
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
                tables = set(inspect(connection).get_table_names())
        except SQLAlchemyError as exc:
            logger.exception("Database readiness check failed")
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

    @service.get("/api/staff/session", tags=["auth"], response_model=None)
    def staff_session(request: Request) -> dict[str, object] | JSONResponse:
        if len(session_secret) < 16:
            return JSONResponse(
                status_code=503,
                content={
                    "success": False,
                    "code": "STAFF_AUTH_NOT_CONFIGURED",
                    "message": "Sesi staf belum dikonfigurasi.",
                },
            )

        raw_token = request.headers.get("x-staff-token") or request.query_params.get(
            "staff_token", ""
        )
        identity = verify_staff_token(raw_token, session_secret)
        if identity is None:
            return JSONResponse(
                status_code=401,
                content={
                    "success": False,
                    "code": "STAFF_AUTH_REQUIRED",
                    "message": "Sesi staf tidak valid. Silakan masuk ulang.",
                },
            )
        return {"success": True, "user": identity}

    return service


app = create_app()
