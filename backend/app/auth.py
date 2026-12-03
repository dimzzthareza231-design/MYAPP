"""Reusable staff-auth primitives; routes and identity providers remain in Express."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import math
import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Literal, TypedDict

SESSION_TTL_SECONDS = 12 * 60 * 60
GATEWAY_ASSERTION_TTL_SECONDS = 30
MAX_PBKDF2_ITERATIONS = 1_000_000
STAFF_API_PREFIXES = (
    "/api/v1/",
    "/api/python/registry/",
    "/api/ai/",
    "/api/satusehat/",
    "/api/vclaim/",
    "/api/cloudflare/",
)
PUBLIC_STAFF_PATHS = frozenset({"/api/v1/health"})
COMMON_MODULES = frozenset(
    {"profile", "notifikasi", "panduan", "dashboard", "blueprint", "checkpoint", "command-center"}
)


class StaffIdentity(TypedDict):
    id: str
    username: str
    nama: str
    roleId: str
    email: str
    provider: Literal["password", "firebase"]


@dataclass(frozen=True)
class ApiModuleRule:
    prefix: str
    modules: tuple[str, ...]
    write_only: bool = False


CLINICAL = ("pelayanan", "rawat-jalan", "igd", "rawat-inap", "icu", "operasi", "telemedicine")
PHARMACY = ("farmasi", "apotek-ralan", "apotek-ranap", "stok-obat")
API_MODULE_RULES = (
    ApiModuleRule("/api/python/registry", ("pendaftaran",), True),
    ApiModuleRule("/api/v1/audit", ("audit", "security")),
    ApiModuleRule("/api/v1/backup", ("backup",)),
    ApiModuleRule("/api/v1/system", ("sistem", "monitoring", "pengaturan-klinik")),
    ApiModuleRule("/api/cloudflare/status", ("cloudflare", "monitoring")),
    ApiModuleRule("/api/v1/billing/qris/callback", ("kasir", "keuangan", "monitoring")),
    ApiModuleRule("/api/v1/billing", ("kasir", "keuangan")),
    ApiModuleRule("/api/v1/bpjs", ("bpjs-klaim", "vclaim")),
    ApiModuleRule("/api/vclaim/", ("vclaim", "pendaftaran", "bpjs-klaim")),
    ApiModuleRule("/api/v1/satusehat", ("satu-sehat", "monitoring")),
    ApiModuleRule("/api/satusehat/", ("satu-sehat",)),
    ApiModuleRule("/api/v1/inventory", ("inventory", *PHARMACY), True),
    ApiModuleRule("/api/v1/bed-management", ("rawat-inap", "icu", "igd", "pendaftaran", "hfis"), True),
    ApiModuleRule("/api/v1/branches", ("multi-branch", "manajemen"), True),
    ApiModuleRule(
        "/api/v1/whatsapp",
        (
            "wa-gateway",
            "bridging-hub",
            "api",
            "anjungan",
            "pendaftaran",
            "rekam-medis",
            "kasir",
            "laboratorium",
            "radiologi",
            *CLINICAL,
            *PHARMACY,
        ),
        True,
    ),
    ApiModuleRule(
        "/api/v1/patient-notifications/broadcast",
        ("api", "bridging-hub", "wa-gateway", "patient-portal", "crm", "manajemen"),
    ),
    ApiModuleRule("/api/v1/scribe", CLINICAL),
    ApiModuleRule("/api/v1/safety", (*CLINICAL, *PHARMACY)),
    ApiModuleRule("/api/ai/radiology-analyze", ("radiologi", "orthanc")),
    ApiModuleRule("/api/ai/bpjs-audit", ("bpjs-klaim", "vedika", "veronisa", "kasir", "keuangan")),
)
READ_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})
MODULE_ALIASES = {
    "rekam-medis": ("master-data", "rme", "rekammedis"),
    "pendaftaran": ("registrasi", "admisi", "pasien-baru"),
    "rawat-jalan": ("poli", "poliklinik", "rawatjalan"),
    "rawat-inap": ("bangsal", "ranap", "rawatinap", "bed"),
    "laboratorium": ("lab", "lis"),
    "radiologi": ("rad", "pacs"),
    "orthanc": ("dicom", "orthanc-pacs"),
    "vclaim": ("bpjs", "v-claim"),
    "bpjs-klaim": ("klaim", "inacbg", "ina-cbg"),
    "satu-sehat": ("kemenkes", "satusehat", "fhir"),
    "api": ("integrasi", "api-management"),
    "bridging-hub": ("bridging", "hub"),
    "kasir": ("billing", "keuangan", "pembayaran"),
    "sdm": ("pegawai", "hrd", "staff"),
    "inventory": ("gudang", "logistik"),
    "mutu": ("patient-safety", "safety", "komite-mutu"),
    "pengaturan-klinik": ("settings", "pengaturan"),
    "apotek-ralan": ("farmasi-ralan",),
    "apotek-ranap": ("farmasi-ranap",),
    "stok-obat": ("farmasi-stok", "obat"),
    "security": ("user-management", "auth-management", "users", "roles"),
}


def _decode_base64url(value: str) -> bytes:
    if not value or re.fullmatch(r"[A-Za-z0-9_-]+", value) is None:
        raise ValueError("Invalid base64url value")
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _secret_bytes(secret: str) -> bytes:
    if not isinstance(secret, str) or len(secret) < 16:
        raise ValueError("A configured session secret of at least 16 characters is required")
    return secret.encode("utf-8")


def issue_staff_token(
    identity: StaffIdentity,
    session_secret: str,
    now_ms: int | None = None,
) -> tuple[str, str]:
    secret = _secret_bytes(session_secret)
    if identity.get("provider") not in ("password", "firebase") or any(
        not isinstance(identity.get(key), str)
        for key in ("id", "username", "nama", "roleId", "email")
    ):
        raise ValueError("Staff identity does not match the session contract")

    current_ms = datetime.now(timezone.utc).timestamp() * 1000 if now_ms is None else now_ms
    expires_at_seconds = math.floor(current_ms / 1000) + SESSION_TTL_SECONDS
    payload = {key: identity[key] for key in ("id", "username", "nama", "roleId", "email", "provider")}
    payload["exp"] = expires_at_seconds
    encoded_payload = base64.urlsafe_b64encode(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    signature = hmac.new(secret, encoded_payload.encode("ascii"), hashlib.sha256).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    expires_at = datetime.fromtimestamp(expires_at_seconds, timezone.utc).isoformat(timespec="milliseconds")
    return f"stf.{encoded_payload}.{encoded_signature}", expires_at.replace("+00:00", "Z")


def verify_staff_token(
    raw: object,
    session_secret: str,
    now_ms: int | None = None,
) -> StaffIdentity | None:
    try:
        secret = _secret_bytes(session_secret)
        if not isinstance(raw, str) or len(raw) > 16_384:
            return None
        prefix, encoded_payload, encoded_signature = raw.split(".")
        if prefix != "stf":
            return None
        supplied_signature = _decode_base64url(encoded_signature)
        expected_signature = hmac.new(
            secret,
            encoded_payload.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(expected_signature, supplied_signature):
            return None

        payload = json.loads(_decode_base64url(encoded_payload))
        if not isinstance(payload, dict):
            return None
        expiry = payload.get("exp")
        if isinstance(expiry, bool) or not isinstance(expiry, (int, float)):
            return None
        current_ms = datetime.now(timezone.utc).timestamp() * 1000 if now_ms is None else now_ms
        if not math.isfinite(expiry) or expiry * 1000 < current_ms:
            return None
        if payload.get("provider") not in ("password", "firebase"):
            return None
        keys = ("id", "username", "nama", "roleId", "email")
        if any(not isinstance(payload.get(key), str) for key in keys):
            return None
        return {
            "id": payload["id"],
            "username": payload["username"],
            "nama": payload["nama"],
            "roleId": payload["roleId"],
            "email": payload["email"],
            "provider": payload["provider"],
        }
    except (UnicodeDecodeError, UnicodeEncodeError, ValueError, TypeError, json.JSONDecodeError):
        return None


def issue_gateway_assertion(
    identity: StaffIdentity,
    method: str,
    path: str,
    session_secret: str,
    now_seconds: int | None = None,
) -> str:
    secret = _secret_bytes(session_secret)
    if not method or not path.startswith("/"):
        raise ValueError("A gateway assertion requires an HTTP method and absolute path")
    current_seconds = int(datetime.now(timezone.utc).timestamp()) if now_seconds is None else now_seconds
    payload = {
        "user": {key: identity[key] for key in ("id", "username", "nama", "roleId", "email", "provider")},
        "method": method.upper(),
        "path": path,
        "exp": current_seconds + GATEWAY_ASSERTION_TTL_SECONDS,
    }
    encoded_payload = base64.urlsafe_b64encode(
        json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    ).rstrip(b"=").decode("ascii")
    signature = hmac.new(secret, encoded_payload.encode("ascii"), hashlib.sha256).digest()
    encoded_signature = base64.urlsafe_b64encode(signature).rstrip(b"=").decode("ascii")
    return f"gwy.{encoded_payload}.{encoded_signature}"


def verify_gateway_assertion(
    raw: object,
    method: str,
    path: str,
    session_secret: str,
    now_seconds: int | None = None,
) -> StaffIdentity | None:
    try:
        secret = _secret_bytes(session_secret)
        if not isinstance(raw, str) or len(raw) > 16_384:
            return None
        prefix, encoded_payload, encoded_signature = raw.split(".")
        if prefix != "gwy":
            return None
        supplied = _decode_base64url(encoded_signature)
        expected = hmac.new(secret, encoded_payload.encode("ascii"), hashlib.sha256).digest()
        if not hmac.compare_digest(expected, supplied):
            return None
        payload = json.loads(_decode_base64url(encoded_payload))
        if (
            not isinstance(payload, dict)
            or payload.get("method") != method.upper()
            or payload.get("path") != path
        ):
            return None
        expiry = payload.get("exp")
        current_seconds = int(datetime.now(timezone.utc).timestamp()) if now_seconds is None else now_seconds
        if isinstance(expiry, bool) or not isinstance(expiry, int) or expiry < current_seconds:
            return None
        if expiry > current_seconds + GATEWAY_ASSERTION_TTL_SECONDS:
            return None
        identity = payload.get("user")
        if not isinstance(identity, dict):
            return None
        keys = ("id", "username", "nama", "roleId", "email")
        if any(not isinstance(identity.get(key), str) for key in keys):
            return None
        if identity.get("provider") not in ("password", "firebase"):
            return None
        return {
            "id": identity["id"],
            "username": identity["username"],
            "nama": identity["nama"],
            "roleId": identity["roleId"],
            "email": identity["email"],
            "provider": identity["provider"],
        }
    except (UnicodeDecodeError, UnicodeEncodeError, ValueError, TypeError, json.JSONDecodeError):
        return None


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        algorithm, raw_iterations, salt_encoded, expected_encoded = stored_hash.split("$")
        if algorithm != "pbkdf2" or re.fullmatch(r"[1-9][0-9]*", raw_iterations) is None:
            return False
        iterations = int(raw_iterations)
        if iterations > MAX_PBKDF2_ITERATIONS:
            return False
        salt = _decode_base64url(salt_encoded)
        expected = _decode_base64url(expected_encoded)
        if len(expected) != 32:
            return False
        actual = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, iterations, dklen=32)
        return hmac.compare_digest(actual, expected)
    except (AttributeError, TypeError, ValueError):
        return False


def is_staff_api(path: str) -> bool:
    return any(path.startswith(prefix) for prefix in STAFF_API_PREFIXES) and path not in PUBLIC_STAFF_PATHS


def rule_for_request(method: str, path: str) -> ApiModuleRule | None:
    for rule in API_MODULE_RULES:
        prefix = rule.prefix
        if path != prefix and not path.startswith(prefix if prefix.endswith("/") else prefix + "/") and not path.startswith(prefix + "?"):
            continue
        if rule.write_only and method.upper() in READ_METHODS:
            return None
        return rule
    return None


def module_list_allows(modules: Sequence[str], module_id: str) -> bool:
    if module_id in modules:
        return True
    for canonical, aliases in MODULE_ALIASES.items():
        if canonical == module_id and any(alias in modules for alias in aliases):
            return True
        if module_id in aliases and (canonical in modules or any(alias in modules for alias in aliases)):
            return True
    return False


def check_api_permission(
    role_id: str,
    method: str,
    path: str,
    role_modules: Mapping[str, Sequence[str]],
    overrides: Mapping[str, Sequence[str]] | None = None,
) -> ApiModuleRule | None:
    if role_id == "super_admin":
        return None
    rule = rule_for_request(method, path)
    if rule is None:
        return None
    if role_id not in role_modules:
        return rule
    effective_modules = (overrides or {}).get(role_id, role_modules[role_id])
    if any(
        module in COMMON_MODULES or module_list_allows(effective_modules, module)
        for module in rule.modules
    ):
        return None
    return rule


def is_viewer_write_denied(role_id: str, method: str) -> bool:
    return role_id == "viewer" and method.upper() != "GET"
