import sqlite3
import tempfile
import unittest
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import select

from backend.app.database import create_database_engine, create_session_factory
from backend.app.main import create_app
from backend.app.models import Appointment, Patient


ROOT = Path(__file__).resolve().parents[1]


class BackendDatabaseTests(unittest.TestCase):
    def test_initial_migration_creates_patient_registry_tables_idempotently(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            database_path = Path(directory) / "clinic.sqlite3"
            config = Config(str(ROOT / "backend" / "alembic.ini"))
            config.set_main_option(
                "sqlalchemy.url",
                f"sqlite:///{database_path.as_posix()}",
            )

            command.upgrade(config, "head")
            command.upgrade(config, "head")

            engine = create_database_engine(f"sqlite:///{database_path.as_posix()}")
            sessions = create_session_factory(engine)
            try:
                with sessions() as session:
                    session.add(
                        Patient(
                            no_rm="RM-TEST-0001",
                            nama="Synthetic Patient",
                            updated_at="2026-01-01T00:00:00Z",
                            row_hash="patient-hash",
                        )
                    )
                    session.add(
                        Appointment(
                            id="APT-TEST-0001",
                            no_rm="RM-TEST-0001",
                            updated_at="2026-01-01T00:00:00Z",
                            row_hash="appointment-hash",
                        )
                    )
                    session.commit()
                with sessions() as session:
                    self.assertIsNotNone(
                        session.scalar(
                            select(Patient).where(Patient.no_rm == "RM-TEST-0001")
                        )
                    )
                    self.assertIsNotNone(
                        session.scalar(
                            select(Appointment).where(
                                Appointment.id == "APT-TEST-0001"
                            )
                        )
                    )
            finally:
                engine.dispose()

            connection = sqlite3.connect(database_path)
            try:
                tables = {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'table'"
                    )
                }
                self.assertIn("pasien", tables)
                self.assertIn("janji_temu", tables)
                self.assertIn("alembic_version", tables)
                indexes = {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'index'"
                    )
                }
                self.assertIn("idx_pasien_hp", indexes)
                self.assertIn("idx_janji_temu_rm", indexes)
                self.assertIn("uq_pasien_id", indexes)
                self.assertIn("uq_pasien_nik", indexes)
                self.assertIn("uq_janji_temu_queue", indexes)

                columns = {
                    row[1]
                    for row in connection.execute("PRAGMA table_info(pasien)")
                }
                self.assertIn("no_rm", columns)
                self.assertIn("id", columns)
                self.assertIn("row_hash", columns)
            finally:
                connection.close()

            command.downgrade(config, "base")
            connection = sqlite3.connect(database_path)
            try:
                tables = {
                    row[0]
                    for row in connection.execute(
                        "SELECT name FROM sqlite_master WHERE type = 'table'"
                    )
                }
            finally:
                connection.close()
            self.assertNotIn("pasien", tables)
            self.assertNotIn("janji_temu", tables)

    def test_readiness_checks_database_connection(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            database_path = Path(directory) / "clinic.sqlite3"
            app = create_app(f"sqlite:///{database_path.as_posix()}")

            try:
                with TestClient(app) as client:
                    response = client.get("/readyz")
                    self.assertEqual(response.status_code, 503)
                    self.assertEqual(
                        response.json()["detail"]["code"],
                        "DATABASE_SCHEMA_NOT_READY",
                    )

                    config = Config(str(ROOT / "backend" / "alembic.ini"))
                    config.set_main_option(
                        "sqlalchemy.url",
                        f"sqlite:///{database_path.as_posix()}",
                    )
                    command.upgrade(config, "head")
                    app.state.database_engine.dispose()

                    response = client.get("/readyz")
            finally:
                app.state.database_engine.dispose()

            self.assertEqual(response.status_code, 200)
            self.assertEqual(
                response.json(),
                {"status": "ready", "database": "connected"},
            )


if __name__ == "__main__":
    unittest.main()
