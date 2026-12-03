import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory

from sqlalchemy import select

from backend.app.database import create_database_engine
from backend.app.models import Base, RolePermission, StaffAccount
from scripts.import_staff_state import _load_export, _validate_target, import_state


class StaffStateImportTests(unittest.TestCase):
    def test_validates_and_imports_d1_map_entries_once(self) -> None:
        export = {
            "success": True,
            "results": [
                {
                    "results": [
                        {
                            "name": "inti.staffAccounts",
                            "data": json.dumps(
                                [
                                    [
                                        "staff-custom",
                                        {
                                            "id": "staff-custom",
                                            "username": "custom",
                                            "nama": "Custom Staff",
                                            "roleId": "dokter",
                                            "email": "custom@example.test",
                                            "passwordHash": "pbkdf2$100000$salt$hash",
                                            "aktif": True,
                                            "dibuatPada": "2026-01-02",
                                            "mustChangePassword": True,
                                        },
                                    ]
                                ]
                            ),
                        },
                        {
                            "name": "inti.rolePermissions",
                            "data": json.dumps([["dokter", ["kasir"]]]),
                        },
                    ]
                }
            ],
        }
        with TemporaryDirectory() as directory:
            path = Path(directory) / "d1-export.json"
            path.write_text(json.dumps(export), encoding="utf-8")
            accounts, permissions = _load_export(path)

        engine = create_database_engine("sqlite:///:memory:")
        try:
            Base.metadata.create_all(engine)
            _validate_target(engine)
            self.assertEqual(import_state(engine, accounts, permissions, apply=False), (11, 1))
            with engine.connect() as connection:
                self.assertEqual(
                    connection.execute(select(StaffAccount.id)).all(),
                    [],
                )

            self.assertEqual(import_state(engine, accounts, permissions, apply=True), (11, 1))
            with engine.connect() as connection:
                self.assertEqual(len(connection.execute(select(StaffAccount.id)).all()), 11)
                self.assertEqual(
                    connection.execute(select(RolePermission.role_id)).scalar_one(),
                    "dokter",
                )
            with self.assertRaisesRegex(ValueError, "must be empty"):
                _validate_target(engine)
        finally:
            engine.dispose()


if __name__ == "__main__":
    unittest.main()
