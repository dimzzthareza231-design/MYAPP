import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app.auth import StaffIdentity, issue_staff_token
from backend.app.main import create_app


SESSION_SECRET = "test-staff-session-secret"
STAFF: StaffIdentity = {
    "id": "staff-test",
    "username": "test.user",
    "nama": "Synthetic Staff",
    "roleId": "dokter",
    "email": "staff@example.test",
    "provider": "password",
}


class StaffSessionEndpointTests(unittest.TestCase):
    def test_returns_identity_for_a_valid_express_compatible_token(self) -> None:
        token, _ = issue_staff_token(STAFF, SESSION_SECRET)
        with tempfile.TemporaryDirectory() as directory:
            database_path = Path(directory) / "clinic.sqlite3"
            with patch.dict("os.environ", {"STAFF_SESSION_SECRET": SESSION_SECRET}):
                app = create_app(f"sqlite:///{database_path.as_posix()}")
            try:
                with TestClient(app) as client:
                    response = client.get(
                        "/api/staff/session",
                        headers={"X-Staff-Token": token},
                    )
            finally:
                app.state.database_engine.dispose()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"success": True, "user": STAFF})

    def test_accepts_legacy_query_token_fallback(self) -> None:
        token, _ = issue_staff_token(STAFF, SESSION_SECRET)
        app = create_app(staff_session_secret=SESSION_SECRET)
        try:
            with TestClient(app) as client:
                response = client.get("/api/staff/session", params={"staff_token": token})
        finally:
            app.state.database_engine.dispose()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"], STAFF)

    def test_rejects_missing_or_expired_session(self) -> None:
        expired_token, _ = issue_staff_token(
            STAFF,
            SESSION_SECRET,
            now_ms=1_600_000_000_000,
        )
        app = create_app(staff_session_secret=SESSION_SECRET)
        try:
            with TestClient(app) as client:
                missing = client.get("/api/staff/session")
                expired = client.get(
                    "/api/staff/session",
                    headers={"X-Staff-Token": expired_token},
                )
        finally:
            app.state.database_engine.dispose()

        self.assertEqual(missing.status_code, 401)
        self.assertEqual(missing.json()["code"], "STAFF_AUTH_REQUIRED")
        self.assertEqual(expired.status_code, 401)
        self.assertEqual(expired.json()["code"], "STAFF_AUTH_REQUIRED")

    def test_reports_missing_session_secret_as_service_unavailable(self) -> None:
        app = create_app(staff_session_secret="")
        try:
            with TestClient(app) as client:
                response = client.get("/api/staff/session")
        finally:
            app.state.database_engine.dispose()

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["code"], "STAFF_AUTH_NOT_CONFIGURED")


if __name__ == "__main__":
    unittest.main()
