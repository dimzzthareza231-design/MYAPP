import logging
import os
import time

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from starlette.concurrency import run_in_threadpool
from starlette.responses import JSONResponse

from backend.app.auth import (
    check_api_permission,
    is_staff_api,
    is_viewer_write_denied,
)
from backend.app.config import Settings
from backend.app.database import create_database_engine, create_session_factory
from backend.app.ai_engine import GeminiExecutor
from backend.app.permission_store import PermissionStoreError, load_role_permission_overrides
from backend.app.role_data import ROLE_MODULES
from backend.app.routers.ai import create_ai_router
from backend.app.routers.operations import create_operations_router
from backend.app.routers.registry import create_registry_router
from backend.app.routers.staff_auth import (
    authenticate_staff,
    create_staff_auth_router,
    ensure_seed_accounts,
    staff_state_imported,
)

logger = logging.getLogger(__name__)


def _route_template(request: Request) -> str:
    route = request.scope.get("route")
    return getattr(route, "path", "<unmatched>")


def create_app(
    database_url: str | None = None,
    staff_session_secret: str | None = None,
    *,
    settings: Settings | None = None,
) -> FastAPI:
    app_settings = settings or Settings()
    overrides: dict[str, str] = {}
    if database_url is not None:
        overrides["database_url"] = database_url
    if staff_session_secret is not None:
        overrides["staff_session_secret"] = staff_session_secret
    if overrides:
        app_settings = app_settings.model_copy(update=overrides)
    if app_settings.registry_python_pilot and (
        app_settings.app_env == "production"
        or os.getenv("NODE_ENV", "").lower() == "production"
    ):
        raise ValueError("Patient registry pilot is unavailable in production.")

    logging.basicConfig(
        level=logging.WARNING,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
    )
    logging.getLogger("backend").setLevel(app_settings.log_level)
    service = FastAPI(
        title=app_settings.service_name,
        version=app_settings.service_version,
    )
    engine = create_database_engine(app_settings.database_url)
    started_at = time.monotonic()
    service.state.database_engine = engine
    service.state.session_factory = create_session_factory(engine)
    service.state.settings = app_settings
    service.state.gemini_executor = GeminiExecutor(app_settings)

    service.add_middleware(
        CORSMiddleware,
        allow_origins=app_settings.cors_origins,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @service.middleware("http")
    async def log_request(request: Request, call_next):
        started = time.monotonic()
        response = await call_next(request)
        logger.info(
            "HTTP %s %s %s %.2fms",
            request.method,
            _route_template(request),
            response.status_code,
            (time.monotonic() - started) * 1000,
        )
        return response

    @service.middleware("http")
    async def staff_auth_gateway(request: Request, call_next):
        path = request.url.path
        is_staff_management = path.startswith("/api/staff/") and path not in {
            "/api/staff/session/password",
            "/api/staff/session/firebase",
            "/api/staff/authorize",
        }
        if not is_staff_api(path) and not is_staff_management:
            return await call_next(request)
        if len(app_settings.staff_session_secret) < 16:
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

        def authorize():
            with service.state.session_factory() as db:
                if (
                    app_settings.staff_state_import_required
                    and not staff_state_imported(db)
                ):
                    return None, {
                        "code": "STAFF_STATE_NOT_IMPORTED",
                        "message": "Impor state staf D1 belum diverifikasi.",
                    }, 503
                ensure_seed_accounts(db)
                identity = authenticate_staff(
                    db, raw_token, app_settings.staff_session_secret
                )
                if identity is None:
                    return None, None, None
                if is_viewer_write_denied(identity["roleId"], request.method):
                    return identity, {"message": "Akun viewer hanya bisa membaca data."}, 403
                overrides = load_role_permission_overrides(engine)
                denied = check_api_permission(
                    identity["roleId"],
                    request.method,
                    path,
                    ROLE_MODULES,
                    overrides,
                )
                if denied:
                    return identity, {
                        "code": "MODULE_FORBIDDEN",
                        "modules": list(denied.modules),
                        "message": (
                            "Role Anda tidak punya akses ke modul "
                            + " / ".join(denied.modules)
                            + "."
                        ),
                    }, 403
                return identity, None, None

        try:
            identity, denial, status = await run_in_threadpool(authorize)
        except PermissionStoreError as error:
            logger.error("Staff RBAC policy unavailable (%s)", type(error).__name__)
            return JSONResponse(
                status_code=503,
                content={
                    "success": False,
                    "code": "RBAC_OVERRIDE_UNAVAILABLE",
                    "message": "Izin modul belum dapat diverifikasi.",
                },
            )
        if status:
            return JSONResponse(status_code=status, content={"success": False, **(denial or {})})
        if identity is None:
            return JSONResponse(
                status_code=401,
                content={
                    "success": False,
                    "code": "STAFF_AUTH_REQUIRED",
                    "message": "Sesi staf tidak valid. Silakan masuk ulang.",
                },
            )
        if denial:
            return JSONResponse(status_code=403, content={"success": False, **denial})
        request.state.staff = identity
        return await call_next(request)

    @service.exception_handler(RequestValidationError)
    async def validation_exception_handler(
        request: Request,
        exc: RequestValidationError,
    ) -> JSONResponse:
        logger.info(
            "Request validation failed for %s %s",
            request.method,
            _route_template(request),
        )
        return JSONResponse(
            status_code=422,
            content={
                "success": False,
                "code": "VALIDATION_ERROR",
                "message": "Permintaan tidak valid.",
            },
        )

    @service.exception_handler(Exception)
    async def unhandled_exception_handler(
        request: Request,
        exc: Exception,
    ) -> JSONResponse:
        logger.error(
            "Unhandled API error %s %s (%s)",
            request.method,
            _route_template(request),
            type(exc).__name__,
        )
        return JSONResponse(
            status_code=500,
            content={
                "success": False,
                "code": "INTERNAL_SERVER_ERROR",
                "message": "Terjadi kesalahan internal.",
            },
        )

    service.include_router(
        create_operations_router(
            engine,
            app_settings.service_version,
            started_at,
        )
    )
    service.include_router(
        create_staff_auth_router(
            app_settings.staff_session_secret,
            service.state.session_factory,
            app_settings.firebase_project_id,
            app_settings.firestore_database_id,
            app_settings.staff_state_import_required,
        )
    )
    service.include_router(create_ai_router())
    if app_settings.registry_python_pilot:
        service.include_router(create_registry_router())
    return service


app = create_app()
