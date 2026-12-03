#!/usr/bin/env python3
"""Import staff account and RBAC state from a saved D1 query response."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import inspect, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from backend.app.database import create_database_engine  # noqa: E402
from backend.app.models import RolePermission, StaffAccount, StaffStateImport  # noqa: E402
from backend.app.role_data import ROLE_MODULES  # noqa: E402
from backend.app.staff_seed import STAFF_SEED  # noqa: E402


def _find_result_rows(value: Any) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    if isinstance(value, dict):
        if isinstance(value.get("name"), str) and "data" in value:
            rows.append(value)
        for nested in value.values():
            rows.extend(_find_result_rows(nested))
    elif isinstance(value, list):
        for nested in value:
            rows.extend(_find_result_rows(nested))
    return rows


def _decode_map(raw: Any, label: str) -> dict[str, Any]:
    try:
        value = json.loads(raw) if isinstance(raw, (str, bytes, bytearray)) else raw
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise ValueError(f"{label} contains invalid JSON") from error
    if isinstance(value, dict):
        return value
    if not isinstance(value, list):
        raise ValueError(f"{label} must be a list of key/value pairs")
    result: dict[str, Any] = {}
    for pair in value:
        if not isinstance(pair, list) or len(pair) != 2 or not isinstance(pair[0], str):
            raise ValueError(f"{label} contains an invalid key/value pair")
        result[pair[0]] = pair[1]
    return result


def _load_export(path: Path) -> tuple[dict[str, Any], dict[str, Any]]:
    try:
        document = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise ValueError("Unable to read the D1 query response JSON") from error
    rows = {
        row["name"]: row["data"]
        for row in _find_result_rows(document)
        if row["name"] in {"inti.staffAccounts", "inti.rolePermissions"}
    }
    accounts = _decode_map(rows.get("inti.staffAccounts", []), "inti.staffAccounts")
    permissions = _decode_map(rows.get("inti.rolePermissions", []), "inti.rolePermissions")
    return accounts, permissions


def _account_values(account_id: str, value: Any) -> dict[str, Any]:
    if not isinstance(value, dict):
        raise ValueError(f"Staff account {account_id} is invalid")
    if value.get("deleted") is True:
        return {"id": account_id, "deleted": True}
    fields = {
        "id": value.get("id"),
        "username": value.get("username"),
        "nama": value.get("nama"),
        "role_id": value.get("roleId"),
        "email": value.get("email"),
        "password_hash": value.get("passwordHash"),
        "aktif": value.get("aktif", True),
        "dibuat_pada": value.get("dibuatPada"),
        "must_change_password": value.get("mustChangePassword", False),
        "deleted": False,
    }
    if fields["id"] != account_id or any(
        not isinstance(fields[key], str)
        for key in ("username", "nama", "role_id", "email", "dibuat_pada")
    ):
        raise ValueError(f"Staff account {account_id} is missing required fields")
    if fields["role_id"] not in ROLE_MODULES:
        raise ValueError(f"Staff account {account_id} has an unknown role")
    if not isinstance(fields["password_hash"], str):
        raise ValueError(f"Staff account {account_id} has no password hash")
    if not isinstance(fields["aktif"], bool) or not isinstance(fields["must_change_password"], bool):
        raise ValueError(f"Staff account {account_id} has invalid flags")
    return fields


def _validate_target(engine) -> None:
    inspector = inspect(engine)
    if not all(
        inspector.has_table(table)
        for table in ("staff_users", "role_permissions", "staff_auth_import")
    ):
        raise ValueError("Run Alembic migrations through 0002_staff_and_rbac first")
    with engine.connect() as connection:
        accounts = connection.execute(select(StaffAccount.id).limit(1)).first()
        permissions = connection.execute(select(RolePermission.role_id).limit(1)).first()
        import_marker = connection.execute(select(StaffStateImport.id).limit(1)).first()
    if accounts or permissions or import_marker:
        raise ValueError("Target staff tables must be empty; refusing to merge independent state")


def _checksum(value: Any) -> str:
    canonical = json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def import_state(engine, accounts: dict[str, Any], permissions: dict[str, Any], apply: bool) -> tuple[int, int]:
    merged = {
        seed["id"]: {
            **seed,
            "aktif": True,
            "dibuat_pada": "2026-01-01",
            "must_change_password": False,
            "deleted": False,
        }
        for seed in STAFF_SEED
    }
    for account_id, value in accounts.items():
        imported = _account_values(account_id, value)
        if imported.get("deleted"):
            if account_id in merged:
                merged[account_id]["deleted"] = True
                merged[account_id]["aktif"] = False
            continue
        merged[account_id] = imported

    active = [value for value in merged.values() if not value["deleted"]]
    usernames = [value["username"].lower() for value in active]
    emails = [value["email"].lower() for value in active]
    if len(usernames) != len(set(usernames)) or len(emails) != len(set(emails)):
        raise ValueError("Imported accounts contain duplicate usernames or emails")

    for role_id, modules in permissions.items():
        if role_id not in ROLE_MODULES:
            raise ValueError(f"Role permission override contains unknown role {role_id}")
        if not isinstance(modules, list) or any(
            not isinstance(module, str) for module in modules
        ):
            raise ValueError(f"Role permission override for {role_id} is invalid")

    expected_accounts = {
        account_id: {
            key: value[key]
            for key in (
                "id", "username", "nama", "role_id", "email", "password_hash",
                "aktif", "dibuat_pada", "must_change_password", "deleted",
            )
        }
        for account_id, value in merged.items()
    }
    expected_permissions = {
        role_id: list(dict.fromkeys(modules))
        for role_id, modules in permissions.items()
    }
    if apply:
        with Session(engine) as db:
            db.add_all(
                [
                    StaffAccount(
                        id=value["id"],
                        username=value["username"],
                        nama=value["nama"],
                        role_id=value["role_id"],
                        email=value["email"],
                        password_hash=value["password_hash"],
                        aktif=value["aktif"],
                        dibuat_pada=value["dibuat_pada"],
                        must_change_password=value["must_change_password"],
                        deleted=value["deleted"],
                    )
                    for value in merged.values()
                ]
            )
            db.add_all(
                [
                    RolePermission(
                        role_id=role_id,
                        modules_json=json.dumps(
                            list(dict.fromkeys(modules)), separators=(",", ":")
                        ),
                        updated_at="D1 import",
                    )
                    for role_id, modules in permissions.items()
                ]
            )
            db.flush()
            stored_accounts = {
                account.id: {
                    "id": account.id,
                    "username": account.username,
                    "nama": account.nama,
                    "role_id": account.role_id,
                    "email": account.email,
                    "password_hash": account.password_hash,
                    "aktif": account.aktif,
                    "dibuat_pada": account.dibuat_pada,
                    "must_change_password": account.must_change_password,
                    "deleted": account.deleted,
                }
                for account in db.scalars(select(StaffAccount)).all()
            }
            stored_permissions = {
                row.role_id: json.loads(row.modules_json)
                for row in db.scalars(select(RolePermission)).all()
            }
            if (
                _checksum(expected_accounts) != _checksum(stored_accounts)
                or _checksum(expected_permissions) != _checksum(stored_permissions)
            ):
                db.rollback()
                raise ValueError("Imported row count or checksum verification failed")
            db.add(
                StaffStateImport(
                    id="inti.staffAuth",
                    checksum=_checksum(
                        {
                            "accounts": stored_accounts,
                            "permissions": stored_permissions,
                        }
                    ),
                    account_count=len(stored_accounts),
                    permission_count=len(stored_permissions),
                    imported_at=datetime.now(timezone.utc).isoformat(),
                )
            )
            db.commit()
    return len(active), len(permissions)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", required=True, type=Path, help="Saved JSON result of the D1 app_state query")
    parser.add_argument(
        "--database-url",
        default=os.getenv("DATABASE_URL"),
        help="Target SQLAlchemy URL; defaults to DATABASE_URL",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Write the import. Without this flag the command only validates and reports counts.",
    )
    args = parser.parse_args()
    if not args.database_url:
        parser.error("--database-url or DATABASE_URL is required")
    if make_url(args.database_url).get_backend_name() not in {"sqlite", "postgresql"}:
        parser.error("Only SQLite and PostgreSQL targets are supported")

    try:
        accounts, permissions = _load_export(args.input)
        engine = create_database_engine(args.database_url)
        _validate_target(engine)
        account_count, permission_count = import_state(
            engine, accounts, permissions, args.apply
        )
    except (ValueError, OSError) as error:
        print(f"Import refused: {error}", file=sys.stderr)
        return 2
    finally:
        if "engine" in locals():
            engine.dispose()

    action = "Imported" if args.apply else "Validated"
    print(f"{action} {account_count} staff accounts and {permission_count} role overrides.")
    if not args.apply:
        print("No data written. Re-run with --apply after reviewing the source and target.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
