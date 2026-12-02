from fastapi import APIRouter, Request
from starlette.responses import JSONResponse

from backend.app.auth import verify_staff_token


def create_staff_auth_router(session_secret: str) -> APIRouter:
    router = APIRouter(prefix="/api/staff", tags=["auth"])

    @router.get("/session", response_model=None)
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

    return router
