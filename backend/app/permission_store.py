import json
from collections.abc import Mapping
from typing import Any

from sqlalchemy import inspect, text
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError


class PermissionStoreError(RuntimeError):
    pass


def _decode_overrides(raw: Any) -> dict[str, list[str]]:
    try:
        value = json.loads(raw) if isinstance(raw, (str, bytes, bytearray)) else raw
    except (json.JSONDecodeError, UnicodeDecodeError) as error:
        raise PermissionStoreError("Invalid role permission JSON") from error

    if isinstance(value, Mapping):
        entries = value.items()
    elif isinstance(value, list):
        entries = value
    else:
        raise PermissionStoreError("Invalid role permission map")

    overrides: dict[str, list[str]] = {}
    for entry in entries:
        if isinstance(value, Mapping):
            role_id, modules = entry
        elif isinstance(entry, (list, tuple)) and len(entry) == 2:
            role_id, modules = entry
        else:
            raise PermissionStoreError("Invalid role permission entry")
        if (
            not isinstance(role_id, str)
            or not isinstance(modules, list)
            or any(not isinstance(module, str) for module in modules)
        ):
            raise PermissionStoreError("Invalid role permission values")
        overrides[role_id] = list(dict.fromkeys(modules))
    return overrides


def load_role_permission_overrides(engine: Engine) -> dict[str, list[str]]:
    try:
        inspector = inspect(engine)
        with engine.connect() as connection:
            if inspector.has_table("role_permissions"):
                rows = connection.execute(
                    text("SELECT role_id, modules_json FROM role_permissions")
                ).all()
                overrides: dict[str, list[str]] = {}
                for role_id, modules_json in rows:
                    modules = json.loads(modules_json)
                    if not isinstance(role_id, str) or not isinstance(modules, list) or any(
                        not isinstance(module, str) for module in modules
                    ):
                        raise PermissionStoreError("Invalid relational role permission")
                    overrides[role_id] = list(dict.fromkeys(modules))
                return overrides
            if not inspector.has_table("app_state"):
                return {}
            raw = connection.execute(
                text("SELECT data FROM app_state WHERE name = :name"),
                {"name": "inti.rolePermissions"},
            ).scalar_one_or_none()
    except PermissionStoreError:
        raise
    except json.JSONDecodeError as error:
        raise PermissionStoreError("Invalid role permission JSON") from error
    except SQLAlchemyError as error:
        raise PermissionStoreError("Unable to read role permissions") from error

    return {} if raw is None else _decode_overrides(raw)
