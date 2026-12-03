from __future__ import annotations

import base64
import hashlib
import json
import logging
import re
import secrets
import time
import uuid
from datetime import datetime, timezone
from threading import Lock
from typing import Any
from urllib.parse import quote

import httpx
import jwt
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker
from starlette.responses import JSONResponse

from backend.app.auth import (
    StaffIdentity,
    check_api_permission,
    is_viewer_write_denied,
    issue_gateway_assertion,
    issue_staff_token,
    verify_password,
    verify_staff_token,
)
from backend.app.models import (
    RolePermission,
    StaffAccount,
    StaffAuthAudit,
    StaffStateImport,
)
from backend.app.role_data import KNOWN_MODULES, ROLE_MODULES
from backend.app.staff_seed import STAFF_SEED

logger = logging.getLogger(__name__)
ADMIN_ROLES = frozenset({"admin", "super_admin"})
PBKDF2_ITERATIONS = 100_000
FIREBASE_JWKS_URL = (
    "https://www.googleapis.com/service_accounts/v1/jwk/"
    "securetoken@system.gserviceaccount.com"
)
_jwks_lock = Lock()
_jwks_cache: tuple[float, dict[str, dict[str, Any]]] | None = None
_failed_logins: dict[str, tuple[int, float]] = {}


class AuthorizationRequest(BaseModel):
    method: str
    path: str


class FirebaseProviderError(RuntimeError):
    pass


def _b64url(value: bytes) -> str:
    return base64.urlsafe_b64encode(value).rstrip(b"=").decode("ascii")


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    derived = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS, dklen=32
    )
    return f"pbkdf2${PBKDF2_ITERATIONS}${_b64url(salt)}${_b64url(derived)}"


def ensure_seed_accounts(db: Session) -> None:
    if db.scalar(select(StaffAccount.id).limit(1)) is not None:
        return
    db.add_all(
        [
            StaffAccount(
                **seed,
                aktif=True,
                dibuat_pada="2026-01-01",
                must_change_password=False,
                deleted=False,
            )
            for seed in STAFF_SEED
        ]
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if db.scalar(select(StaffAccount.id).limit(1)) is None:
            raise


def staff_state_imported(db: Session) -> bool:
    try:
        return db.get(StaffStateImport, "inti.staffAuth") is not None
    except SQLAlchemyError as error:
        logger.error("Staff auth import state unavailable (%s)", type(error).__name__)
        return False


def _identity_for_account(account: StaffAccount) -> StaffIdentity:
    return {
        "id": account.id,
        "username": account.username,
        "nama": account.nama,
        "roleId": account.role_id,
        "email": account.email,
        "provider": "password",
    }


def authenticate_staff(db: Session, raw_token: str, secret: str) -> StaffIdentity | None:
    identity = verify_staff_token(raw_token, secret)
    if identity is None:
        return None
    if identity["provider"] != "password":
        return identity
    account = db.get(StaffAccount, identity["id"])
    if account is None or account.deleted or not account.aktif:
        return None
    return _identity_for_account(account)


def _public_account(account: StaffAccount) -> dict[str, Any]:
    return {
        "id": account.id,
        "username": account.username,
        "nama": account.nama,
        "roleId": account.role_id,
        "email": account.email,
        "aktif": account.aktif,
        "dibuatPada": account.dibuat_pada,
        "mustChangePassword": account.must_change_password,
    }


def _find_login(db: Session, identifier: str) -> StaffAccount | None:
    normalized = identifier.strip().lower()
    return db.scalar(
        select(StaffAccount).where(
            (StaffAccount.username == normalized)
            | (StaffAccount.email == normalized),
            StaffAccount.deleted.is_(False),
        )
    )


def _effective_modules(db: Session, role_id: str) -> list[str]:
    override = db.get(RolePermission, role_id)
    if override is not None:
        decoded = json.loads(override.modules_json)
        if not isinstance(decoded, list) or any(not isinstance(item, str) for item in decoded):
            raise ValueError(f"Invalid persisted modules for role {role_id}")
        return decoded
    return list(ROLE_MODULES.get(role_id, []))


def _audit(
    db: Session,
    request: Request,
    *,
    user: str,
    role: str,
    action: str,
    module: str,
    status: str,
    details: str,
) -> None:
    forwarded_ip = request.headers.get("cf-connecting-ip")
    client_ip = request.client.host if request.client else "-"
    db.add(
        StaffAuthAudit(
            id=uuid.uuid4().hex,
            user=user,
            role=role,
            action=action,
            module=module,
            ip=forwarded_ip or client_ip,
            status=status,
            details=details,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
    )


def _error(status: int, message: str, code: str | None = None, **extra: Any) -> JSONResponse:
    body: dict[str, Any] = {"success": False, "message": message}
    if code:
        body["code"] = code
    body.update(extra)
    return JSONResponse(status_code=status, content=body)


def _firebase_keys() -> dict[str, dict[str, Any]]:
    global _jwks_cache
    now = time.monotonic()
    with _jwks_lock:
        if _jwks_cache and _jwks_cache[0] > now:
            return _jwks_cache[1]
    try:
        response = httpx.get(FIREBASE_JWKS_URL, timeout=8.0)
        response.raise_for_status()
        document = response.json()
    except (httpx.HTTPError, ValueError) as error:
        raise FirebaseProviderError("Unable to fetch Firebase signing keys") from error
    keys = document.get("keys")
    if not isinstance(keys, list):
        raise FirebaseProviderError("Firebase returned an invalid signing-key document")
    indexed = {
        item["kid"]: item
        for item in keys
        if isinstance(item, dict) and isinstance(item.get("kid"), str)
    }
    if not indexed:
        raise FirebaseProviderError("Firebase returned no usable signing keys")
    with _jwks_lock:
        _jwks_cache = (time.monotonic() + 3600, indexed)
    return indexed


def _verify_firebase_id_token(
    token: str,
    project_id: str,
) -> dict[str, Any] | None:
    try:
        header = jwt.get_unverified_header(token)
        if header.get("alg") != "RS256" or not isinstance(header.get("kid"), str):
            return None
        jwk = _firebase_keys().get(header["kid"])
        if jwk is None:
            return None
        signing_key = jwt.PyJWK.from_dict(jwk, algorithm="RS256").key
        claims = jwt.decode(
            token,
            signing_key,
            algorithms=["RS256"],
            audience=project_id,
            issuer=f"https://securetoken.google.com/{project_id}",
            options={"require": ["exp", "iat", "sub"], "verify_iat": False},
        )
        issued_at = claims.get("iat")
        if (
            isinstance(issued_at, bool)
            or not isinstance(issued_at, (int, float))
            or issued_at > time.time() + 300
        ):
            return None
        return claims if isinstance(claims.get("sub"), str) and claims["sub"] else None
    except jwt.PyJWTError:
        return None


def _firestore_profile(
    uid: str,
    id_token: str,
    project_id: str,
    database_id: str,
) -> dict[str, Any] | None:
    url = (
        "https://firestore.googleapis.com/v1/projects/"
        f"{quote(project_id, safe='')}/databases/{quote(database_id, safe='')}"
        f"/documents/users/{quote(uid, safe='')}"
    )
    try:
        response = httpx.get(
            url,
            headers={"Authorization": f"Bearer {id_token}"},
            timeout=8.0,
        )
    except httpx.HTTPError as error:
        raise FirebaseProviderError("Unable to read Firebase staff profile") from error
    if response.status_code == 404:
        return None
    if not response.is_success:
        raise FirebaseProviderError(
            f"Firebase staff profile returned HTTP {response.status_code}"
        )
    try:
        document = response.json()
    except ValueError as error:
        raise FirebaseProviderError("Firebase staff profile is invalid JSON") from error
    fields = document.get("fields") if isinstance(document, dict) else None
    if not isinstance(fields, dict):
        raise FirebaseProviderError("Firebase staff profile is missing fields")
    role_field = fields.get("roleId")
    name_field = fields.get("nama")
    active_field = fields.get("aktif")
    role_value = role_field.get("stringValue") if isinstance(role_field, dict) else None
    role = role_value if isinstance(role_value, str) and role_value else "viewer"
    name_value = name_field.get("stringValue") if isinstance(name_field, dict) else None
    name = name_value if isinstance(name_value, str) else None
    active = not (
        isinstance(active_field, dict) and active_field.get("booleanValue") is False
    )
    return {"roleId": role, "nama": name, "aktif": active}


def create_staff_auth_router(
    session_secret: str,
    session_factory: sessionmaker[Session],
    firebase_project_id: str,
    firestore_database_id: str,
    staff_state_import_required: bool = True,
) -> APIRouter:
    router = APIRouter(prefix="/api/staff", tags=["auth"])

    def get_db():
        db = session_factory()
        try:
            yield db
        finally:
            db.close()

    def get_identity(
        request: Request,
        db: Session,
        *,
        query_fallback: bool = False,
    ) -> tuple[StaffIdentity | None, JSONResponse | None]:
        if staff_state_import_required and not staff_state_imported(db):
            return None, _error(
                503,
                "Impor state staf D1 belum diverifikasi.",
                "STAFF_STATE_NOT_IMPORTED",
            )
        existing_identity = getattr(request.state, "staff", None)
        if existing_identity is not None:
            return existing_identity, None
        if len(session_secret) < 16:
            return None, _error(
                503,
                "Sesi staf belum dikonfigurasi.",
                "STAFF_AUTH_NOT_CONFIGURED",
            )
        raw_token = request.headers.get("x-staff-token", "")
        if query_fallback and not raw_token:
            raw_token = request.query_params.get("staff_token", "")
        identity = authenticate_staff(db, raw_token, session_secret)
        if identity is None:
            return None, _error(
                401,
                "Sesi staf tidak valid. Silakan masuk ulang.",
                "STAFF_AUTH_REQUIRED",
            )
        return identity, None

    def admin_error(identity: StaffIdentity) -> JSONResponse | None:
        if identity["roleId"] not in ADMIN_ROLES:
            return _error(403, "Hanya admin yang bisa mengelola akun staf.")
        return None

    @router.get("/session", response_model=None)
    def staff_session(
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        ensure_seed_accounts(db)
        identity, error = get_identity(request, db, query_fallback=True)
        if error:
            return error
        return {"success": True, "user": identity}

    @router.post("/authorize", response_model=None)
    def authorize_legacy_request(
        body: AuthorizationRequest,
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        if staff_state_import_required and not staff_state_imported(db):
            return _error(
                503,
                "Impor state staf D1 belum diverifikasi.",
                "STAFF_STATE_NOT_IMPORTED",
            )
        if len(session_secret) < 16:
            return _error(
                503,
                "Sesi staf belum dikonfigurasi.",
                "STAFF_AUTH_NOT_CONFIGURED",
            )
        ensure_seed_accounts(db)
        if (
            body.method.upper() not in {"GET", "HEAD", "OPTIONS", "POST", "PUT", "PATCH", "DELETE"}
            or "?" in body.path
            or "#" in body.path
            or not body.path.startswith(("/api/v1/", "/api/satusehat/", "/api/vclaim/", "/api/cloudflare/"))
        ):
            return _error(400, "Target otorisasi tidak valid.")
        identity = authenticate_staff(
            db, request.headers.get("x-staff-token", ""), session_secret
        )
        if identity is None:
            return _error(
                401,
                "Sesi staf tidak valid atau kedaluwarsa. Silakan masuk ulang.",
                "STAFF_AUTH_REQUIRED",
            )
        if is_viewer_write_denied(identity["roleId"], body.method):
            return _error(403, "Akun viewer hanya bisa membaca data.")
        denied = check_api_permission(
            identity["roleId"],
            body.method,
            body.path,
            ROLE_MODULES,
            {identity["roleId"]: _effective_modules(db, identity["roleId"])},
        )
        if denied:
            return _error(
                403,
                "Role Anda tidak punya akses ke modul "
                + " / ".join(denied.modules)
                + ".",
                "MODULE_FORBIDDEN",
                modules=list(denied.modules),
            )
        return {
            "success": True,
            "assertion": issue_gateway_assertion(
                identity, body.method, body.path, session_secret
            ),
        }

    @router.get("/permissions", response_model=None)
    def get_permissions(
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        identity, error = get_identity(request, db)
        if error:
            return error
        overrides = {
            row.role_id: json.loads(row.modules_json)
            for row in db.scalars(select(RolePermission)).all()
        }
        return {
            "success": True,
            "overrides": overrides,
            "roleId": identity["roleId"],
            "modules": overrides.get(identity["roleId"], ROLE_MODULES.get(identity["roleId"], [])),
        }

    @router.put("/permissions/{role_id}", response_model=None)
    def update_permissions(
        role_id: str,
        request: Request,
        body: dict[str, Any],
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        if role_id not in ROLE_MODULES:
            return _error(404, f"Role {role_id} tidak dikenal.")
        if role_id == "super_admin":
            return _error(400, "Super Admin selalu punya akses penuh dan tidak bisa dibatasi.")
        modules = body.get("modules")
        if not isinstance(modules, list) or any(not isinstance(item, str) for item in modules):
            return _error(400, "Field modules harus berupa array ID modul.")
        unknown = [module for module in modules if module not in KNOWN_MODULES]
        if unknown:
            return _error(400, f"Modul tidak dikenal: {', '.join(unknown[:5])}")
        clean = sorted(set(modules).difference(
            {"profile", "notifikasi", "panduan", "dashboard", "blueprint", "checkpoint", "command-center"}
        ))
        row = db.get(RolePermission, role_id)
        if row is None:
            row = RolePermission(
                role_id=role_id,
                modules_json=json.dumps(clean, separators=(",", ":")),
                updated_at=datetime.now(timezone.utc).isoformat(),
            )
            db.add(row)
        else:
            row.modules_json = json.dumps(clean, separators=(",", ":"))
            row.updated_at = datetime.now(timezone.utc).isoformat()
        db.commit()
        _audit(
            db, request, user=f"{identity['nama']} ({identity['username']})",
            role=identity["roleId"], action=f"PUT /api/staff/permissions/{role_id}",
            module="Roles & Permissions", status="SUCCESS", details=f"{len(clean)} modul",
        )
        db.commit()
        return {"success": True, "roleId": role_id, "modules": clean}

    @router.delete("/permissions/{role_id}", response_model=None)
    def reset_permissions(
        role_id: str,
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        row = db.get(RolePermission, role_id)
        if row:
            db.delete(row)
            db.commit()
        modules = list(ROLE_MODULES.get(role_id, []))
        _audit(
            db, request, user=f"{identity['nama']} ({identity['username']})",
            role=identity["roleId"], action=f"DELETE /api/staff/permissions/{role_id}",
            module="Roles & Permissions", status="SUCCESS",
            details="kembali ke bawaan" if row else "tidak ada override",
        )
        db.commit()
        return {"success": True, "roleId": role_id, "modules": modules}

    @router.post("/session/password", response_model=None)
    def login_password(
        body: dict[str, Any],
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        if staff_state_import_required and not staff_state_imported(db):
            return _error(
                503,
                "Impor state staf D1 belum diverifikasi.",
                "STAFF_STATE_NOT_IMPORTED",
            )
        if len(session_secret) < 16:
            return _error(503, "Sesi staf belum dikonfigurasi.", "STAFF_AUTH_NOT_CONFIGURED")
        identifier = str(body.get("username") or "").strip().lower()
        password = str(body.get("password") or "")
        if not identifier or not password:
            return _error(400, "Username dan kata sandi wajib diisi.")
        now = time.time()
        lock = _failed_logins.get(identifier)
        if lock and lock[0] >= 5 and lock[1] > now:
            return _error(429, "Terlalu banyak percobaan gagal. Coba lagi dalam 15 menit.")
        ensure_seed_accounts(db)
        account = _find_login(db, identifier)
        valid = bool(
            account
            and account.password_hash
            and verify_password(password, account.password_hash)
        )
        if not valid:
            count = lock[0] + 1 if lock and lock[1] > now else 1
            _failed_logins[identifier] = (count, now + 15 * 60)
            _audit(
                db, request, user=identifier, role="-", action="STAFF_LOGIN",
                module="Autentikasi Staf", status="FAILED",
                details="Username atau kata sandi salah.",
            )
            db.commit()
            return _error(401, "Username atau kata sandi salah.")
        if not account.aktif:
            return _error(403, "Akun staf dinonaktifkan. Hubungi administrator.")
        _failed_logins.pop(identifier, None)
        identity = _identity_for_account(account)
        token, expires_at = issue_staff_token(identity, session_secret)
        _audit(
            db, request, user=f"{account.nama} ({account.username})",
            role=account.role_id, action="STAFF_LOGIN", module="Autentikasi Staf",
            status="SUCCESS", details="Login akun lokal.",
        )
        db.commit()
        return {
            "success": True,
            "token": token,
            "expires_at": expires_at,
            "user": identity,
            "mustChangePassword": account.must_change_password,
            "secretConfigured": True,
        }

    @router.post("/session/firebase", response_model=None)
    def login_firebase(
        body: dict[str, Any],
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        if staff_state_import_required and not staff_state_imported(db):
            return _error(
                503,
                "Impor state staf D1 belum diverifikasi.",
                "STAFF_STATE_NOT_IMPORTED",
            )
        if len(session_secret) < 16:
            return _error(503, "Sesi staf belum dikonfigurasi.", "STAFF_AUTH_NOT_CONFIGURED")
        raw_token = str(body.get("idToken") or "")
        try:
            claims = _verify_firebase_id_token(raw_token, firebase_project_id)
        except FirebaseProviderError as error:
            logger.error("Firebase token verification unavailable (%s)", type(error).__name__)
            return _error(503, "Verifikasi Firebase sementara tidak tersedia.", "FIREBASE_UNAVAILABLE")
        if claims is None:
            return _error(401, "Token Firebase tidak valid.")
        email = str(claims.get("email") or "").lower()
        ensure_seed_accounts(db)
        local = _find_login(db, email) if email else None
        try:
            profile = _firestore_profile(
                str(claims["sub"]), raw_token, firebase_project_id, firestore_database_id
            )
        except FirebaseProviderError as error:
            logger.error("Firebase staff profile unavailable (%s)", type(error).__name__)
            return _error(503, "Profil staf Firebase sementara tidak tersedia.", "FIREBASE_UNAVAILABLE")
        if profile and not profile["aktif"]:
            return _error(403, "Akun dinonaktifkan. Hubungi administrator.")
        profile_role = profile.get("roleId") if profile else None
        role_id = (
            profile_role
            if isinstance(profile_role, str) and profile_role in ROLE_MODULES
            else local.role_id
            if local and local.aktif
            else "viewer"
        )
        identity: StaffIdentity = {
            "id": str(claims["sub"]),
            "username": email.split("@", 1)[0] or str(claims["sub"]),
            "nama": (
                (profile or {}).get("nama")
                or str(claims.get("name") or "")
                or (local.nama if local else "")
                or email
            ),
            "roleId": role_id,
            "email": email,
            "provider": "firebase",
        }
        token, expires_at = issue_staff_token(identity, session_secret)
        _audit(
            db, request, user=f"{identity['nama']} ({email})", role=role_id,
            action="STAFF_LOGIN", module="Autentikasi Staf", status="SUCCESS",
            details="Login Firebase.",
        )
        db.commit()
        return {"success": True, "token": token, "expires_at": expires_at, "user": identity}

    @router.get("/users", response_model=None)
    def list_users(
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        ensure_seed_accounts(db)
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        accounts = db.scalars(
            select(StaffAccount).where(StaffAccount.deleted.is_(False)).order_by(StaffAccount.username)
        ).all()
        return {"success": True, "users": [_public_account(account) for account in accounts]}

    @router.post("/users", response_model=None)
    def create_user(
        body: dict[str, Any],
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        ensure_seed_accounts(db)
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        username = str(body.get("username") or "").strip().lower()
        password = str(body.get("password") or "")
        role_id = str(body.get("roleId") or "")
        email = str(body.get("email") or f"{username}@myitaru.id").strip().lower()[:160]
        if re.fullmatch(r"[a-z0-9._-]{3,40}", username) is None:
            return _error(400, "Username 3–40 karakter (huruf kecil, angka, . _ -).")
        if len(password) < 8:
            return _error(400, "Kata sandi minimal 8 karakter.")
        if role_id not in ROLE_MODULES:
            return _error(400, "Peran tidak dikenal.")
        if role_id == "super_admin" and identity["roleId"] != "super_admin":
            return _error(403, "Hanya super admin yang bisa membuat super admin.")
        if _find_login(db, username) or _find_login(db, email):
            return _error(409, "Username atau email sudah dipakai.")
        account = StaffAccount(
            id=f"u_{uuid.uuid4().hex[:16]}",
            username=username,
            nama=str(body.get("nama") or username)[:120],
            role_id=role_id,
            email=email,
            password_hash=hash_password(password),
            aktif=body.get("aktif") is not False,
            dibuat_pada=datetime.now(timezone.utc).date().isoformat(),
            must_change_password=True,
            deleted=False,
        )
        db.add(account)
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return _error(409, "Username atau email sudah dipakai.")
        return {"success": True, "user": _public_account(account)}

    @router.put("/users/{account_id}", response_model=None)
    def update_user(
        account_id: str,
        body: dict[str, Any],
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        ensure_seed_accounts(db)
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        account = db.get(StaffAccount, account_id)
        if account is None or account.deleted:
            return _error(404, "Akun tidak ditemukan.")
        next_role = str(body["roleId"]) if "roleId" in body else account.role_id
        if "roleId" in body and next_role not in ROLE_MODULES:
            return _error(400, "Peran tidak dikenal.")
        if (
            next_role == "super_admin" or account.role_id == "super_admin"
        ) and identity["roleId"] != "super_admin":
            return _error(403, "Hanya super admin yang bisa mengubah peran super admin.")
        if "email" in body:
            email = str(body.get("email") or "").strip().lower()[:160]
            existing = _find_login(db, email)
            if existing and existing.id != account.id:
                return _error(409, "Username atau email sudah dipakai.")
            account.email = email
        if "nama" in body:
            account.nama = str(body.get("nama") or "")[:120]
        if "aktif" in body:
            account.aktif = bool(body["aktif"])
        account.role_id = next_role
        if body.get("password"):
            password = str(body["password"])
            if len(password) < 8:
                return _error(400, "Kata sandi minimal 8 karakter.")
            account.password_hash = hash_password(password)
            account.must_change_password = True
        try:
            db.commit()
        except IntegrityError:
            db.rollback()
            return _error(409, "Username atau email sudah dipakai.")
        return {"success": True, "user": _public_account(account)}

    @router.delete("/users/{account_id}", response_model=None)
    def delete_user(
        account_id: str,
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        ensure_seed_accounts(db)
        identity, error = get_identity(request, db)
        if error:
            return error
        if denied := admin_error(identity):
            return denied
        if account_id == identity["id"]:
            return _error(400, "Tidak bisa menghapus akun sendiri.")
        account = db.get(StaffAccount, account_id)
        if account is None or account.deleted:
            return _error(404, "Akun tidak ditemukan.")
        account.deleted = True
        account.aktif = False
        db.commit()
        return {"success": True}

    @router.post("/password", response_model=None)
    def change_password(
        body: dict[str, Any],
        request: Request,
        db: Session = Depends(get_db),
    ) -> dict[str, Any] | JSONResponse:
        identity, error = get_identity(request, db)
        if error:
            return error
        if identity["provider"] != "password":
            return _error(400, "Akun Google/Firebase mengganti kata sandi lewat Firebase.")
        account = db.get(StaffAccount, identity["id"])
        if (
            account is None
            or account.deleted
            or not account.password_hash
            or not verify_password(str(body.get("current") or ""), account.password_hash)
        ):
            return _error(400, "Kata sandi lama salah.")
        password = str(body.get("password") or "")
        if len(password) < 8:
            return _error(400, "Kata sandi baru minimal 8 karakter.")
        account.password_hash = hash_password(password)
        account.must_change_password = False
        _audit(
            db, request, user=f"{account.nama} ({account.username})",
            role=account.role_id, action="STAFF_PASSWORD_CHANGE",
            module="Autentikasi Staf", status="SUCCESS",
            details="Kata sandi diganti.",
        )
        db.commit()
        return {"success": True, "message": "Kata sandi berhasil diganti."}

    return router
