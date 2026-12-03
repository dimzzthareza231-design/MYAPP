import tempfile
import unittest
from pathlib import Path

from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.orm import Session

from backend.app.auth import StaffIdentity, issue_staff_token
from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.models import StaffAccount


ROOT = Path(__file__).resolve().parents[1]
SESSION_SECRET = "test-registry-session-secret"
STAFF: StaffIdentity = {
    "id": "staff-test",
    "username": "registry-test",
    "nama": "Synthetic Staff",
    "roleId": "pendaftaran",
    "email": "registry-test@example.invalid",
    "provider": "password",
}


class PatientRegistryRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.directory = tempfile.TemporaryDirectory()
        database_path = Path(self.directory.name) / "registry.sqlite3"
        self.database_url = f"sqlite:///{database_path.as_posix()}"
        config = Config(str(ROOT / "backend" / "alembic.ini"))
        config.set_main_option("sqlalchemy.url", self.database_url)
        command.upgrade(config, "head")
        self.app = create_app(
            database_url=self.database_url,
            staff_session_secret=SESSION_SECRET,
            settings=Settings(
                staff_session_secret=SESSION_SECRET,
                staff_state_import_required=False,
                app_env="test",
                registry_python_pilot=True,
            ),
        )
        self.token, _ = issue_staff_token(STAFF, SESSION_SECRET)
        self.headers = {"X-Staff-Token": self.token}
        with Session(self.app.state.database_engine) as db:
            db.add_all(
                [
                    StaffAccount(
                        id="staff-test",
                        username="registry-test",
                        nama="Synthetic Staff",
                        role_id="pendaftaran",
                        email="registry-test@example.invalid",
                        password_hash=None,
                        aktif=True,
                        dibuat_pada="2026-01-01",
                        must_change_password=False,
                        deleted=False,
                    ),
                    StaffAccount(
                        id="staff-doctor",
                        username="registry-doctor",
                        nama="Synthetic Doctor",
                        role_id="dokter",
                        email="registry-doctor@example.invalid",
                        password_hash=None,
                        aktif=True,
                        dibuat_pada="2026-01-01",
                        must_change_password=False,
                        deleted=False,
                    ),
                    StaffAccount(
                        id="staff-viewer",
                        username="registry-viewer",
                        nama="Synthetic Viewer",
                        role_id="viewer",
                        email="registry-viewer@example.invalid",
                        password_hash=None,
                        aktif=True,
                        dibuat_pada="2026-01-01",
                        must_change_password=False,
                        deleted=False,
                    ),
                ]
            )
            db.commit()

    def tearDown(self) -> None:
        self.app.state.database_engine.dispose()
        self.directory.cleanup()

    def test_requires_staff_session_and_registration_permission_for_writes(self) -> None:
        doctor: StaffIdentity = {**STAFF, "id": "staff-doctor", "roleId": "dokter"}
        doctor_token, _ = issue_staff_token(doctor, SESSION_SECRET)
        viewer: StaffIdentity = {**STAFF, "id": "staff-viewer", "roleId": "viewer"}
        viewer_token, _ = issue_staff_token(viewer, SESSION_SECRET)
        with TestClient(self.app) as client:
            missing = client.get("/api/python/registry/patients")
            denied_doctor = client.post(
                "/api/python/registry/patients",
                headers={"X-Staff-Token": doctor_token},
                json={"nama": "Synthetic Patient"},
            )
            denied_viewer = client.post(
                "/api/python/registry/patients",
                headers={"X-Staff-Token": viewer_token},
                json={"nama": "Synthetic Patient"},
            )
            viewer_read = client.get(
                "/api/python/registry/patients",
                headers={"X-Staff-Token": viewer_token},
            )

        self.assertEqual(missing.status_code, 401)
        self.assertEqual(denied_doctor.status_code, 403)
        self.assertEqual(denied_viewer.status_code, 403)
        self.assertEqual(viewer_read.status_code, 200)

    def test_patient_validation_duplicate_detection_and_persistence(self) -> None:
        patient_body = {
            "nik": "3171010203950001",
            "nama": "Synthetic Patient",
            "tanggal_lahir": "1995-03-02",
            "jenis_kelamin": "P",
            "alamat": "Jl. Contoh 1",
            "alergi": ["Lateks"],
        }
        with TestClient(self.app) as client:
            invalid = client.post(
                "/api/python/registry/patients",
                headers=self.headers,
                json={**patient_body, "nik": "123"},
            )
            created = client.post(
                "/api/python/registry/patients",
                headers=self.headers,
                json=patient_body,
            )
            duplicate = client.post(
                "/api/python/registry/patients",
                headers=self.headers,
                json=patient_body,
            )
            listing = client.get(
                "/api/python/registry/patients?q=Synthetic&page=1&limit=10",
                headers=self.headers,
            )

        self.assertEqual(invalid.status_code, 422)
        self.assertEqual(created.status_code, 201)
        self.assertEqual(duplicate.status_code, 409)
        self.assertEqual(listing.status_code, 200)
        patient = created.json()["data"]
        self.assertRegex(patient["no_rm"], r"^RM-\d{6}-\d{4}$")
        self.assertEqual(patient["alergi"], ["Lateks"])
        self.assertEqual(listing.json()["total"], 1)
        self.assertEqual(listing.json()["data"][0]["id"], patient["id"])

    def test_appointment_requires_existing_patient_and_persists_queue(self) -> None:
        patient_body = {
            "nama": "Appointment Patient",
            "tanggal_lahir": "1990-01-01",
            "jenis_kelamin": "L",
            "alamat": "Jl. Contoh 2",
        }
        appointment_body = {
            "poli": "Poli Anak",
            "dokter": "dr. Synthetic",
            "tanggal": "2026-12-03",
        }
        with TestClient(self.app) as client:
            missing_patient = client.post(
                "/api/python/registry/appointments",
                headers=self.headers,
                json={**appointment_body, "no_rm": "RM-UNKNOWN"},
            )
            patient = client.post(
                "/api/python/registry/patients",
                headers=self.headers,
                json=patient_body,
            ).json()["data"]
            appointment = client.post(
                "/api/python/registry/appointments",
                headers=self.headers,
                json={**appointment_body, "pasien_id": patient["id"]},
            )
            appointments = client.get(
                "/api/python/registry/appointments?poli=Anak&tanggal=2026-12-03",
                headers=self.headers,
            )

        self.assertEqual(missing_patient.status_code, 404)
        self.assertEqual(appointment.status_code, 201)
        self.assertEqual(appointment.json()["data"]["nomor_antrian"], "AN-001")
        self.assertEqual(appointments.status_code, 200)
        self.assertEqual(appointments.json()["total"], 1)
        self.assertEqual(
            appointments.json()["data"][0]["pasien_id"],
            patient["id"],
        )

    def test_permission_override_denial_is_honored(self) -> None:
        with self.app.state.database_engine.begin() as connection:
            connection.execute(
                text(
                    "INSERT INTO role_permissions(role_id, modules_json, updated_at) "
                    "VALUES ('pendaftaran', '[]', '2026-01-01')"
                )
            )

        with TestClient(self.app) as client:
            response = client.post(
                "/api/python/registry/patients",
                headers=self.headers,
                json={
                    "nama": "Synthetic Patient",
                    "tanggal_lahir": "1995-03-02",
                    "jenis_kelamin": "P",
                    "alamat": "Jl. Contoh 1",
                },
            )

        self.assertEqual(response.status_code, 403)
        self.assertEqual(
            response.json()["code"],
            "MODULE_FORBIDDEN",
        )

    def test_pilot_is_opt_in_and_rejected_in_production(self) -> None:
        disabled_app = create_app(
            database_url=self.database_url,
            staff_session_secret=SESSION_SECRET,
            settings=Settings(
                staff_session_secret=SESSION_SECRET,
                staff_state_import_required=False,
                app_env="test",
                registry_python_pilot=False,
            ),
        )
        try:
            with TestClient(disabled_app) as client:
                response = client.get(
                    "/api/python/registry/patients",
                    headers=self.headers,
                )
            self.assertEqual(response.status_code, 404)
        finally:
            disabled_app.state.database_engine.dispose()

        with self.assertRaisesRegex(ValueError, "unavailable in production"):
            create_app(
                database_url=self.database_url,
                staff_session_secret=SESSION_SECRET,
                settings=Settings(
                    staff_session_secret=SESSION_SECRET,
                    app_env="production",
                    registry_python_pilot=True,
                ),
            )


if __name__ == "__main__":
    unittest.main()
