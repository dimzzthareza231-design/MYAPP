import base64
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.auth import StaffIdentity, issue_staff_token, verify_gateway_assertion
from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.models import Base, StaffAccount
from backend.app.routers.staff_auth import hash_password, staff_state_imported


SESSION_SECRET = "test-staff-session-secret"
PROJECT_ID = "test-project"


def _b64url(value: int) -> str:
    encoded = value.to_bytes((value.bit_length() + 7) // 8, "big")
    return base64.urlsafe_b64encode(encoded).rstrip(b"=").decode("ascii")


class BackendStaffAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = create_app(
            database_url="sqlite:///:memory:",
            staff_session_secret=SESSION_SECRET,
            settings=Settings(
                staff_session_secret=SESSION_SECRET,
                staff_state_import_required=False,
                firebase_project_id=PROJECT_ID,
            ),
        )
        Base.metadata.create_all(self.app.state.database_engine)
        with Session(self.app.state.database_engine) as db:
            db.add_all(
                [
                    StaffAccount(
                        id="staff-admin-test",
                        username="admin.test",
                        nama="Admin Test",
                        role_id="admin",
                        email="admin@example.test",
                        password_hash=hash_password("admin-password"),
                        aktif=True,
                        dibuat_pada="2026-01-01",
                        must_change_password=False,
                        deleted=False,
                    ),
                    StaffAccount(
                        id="staff-doctor-test",
                        username="doctor.test",
                        nama="Doctor Test",
                        role_id="dokter",
                        email="doctor@example.test",
                        password_hash=hash_password("doctor-password"),
                        aktif=True,
                        dibuat_pada="2026-01-01",
                        must_change_password=False,
                        deleted=False,
                    ),
                ]
            )
            db.commit()
        self.admin_identity: StaffIdentity = {
            "id": "staff-admin-test",
            "username": "admin.test",
            "nama": "Admin Test",
            "roleId": "admin",
            "email": "admin@example.test",
            "provider": "password",
        }
        self.admin_token, _ = issue_staff_token(self.admin_identity, SESSION_SECRET)
        self.admin_headers = {"X-Staff-Token": self.admin_token}

    def tearDown(self) -> None:
        self.app.state.database_engine.dispose()

    def test_staff_auth_stays_closed_until_verified_state_import(self) -> None:
        app = create_app(
            database_url="sqlite:///:memory:",
            staff_session_secret=SESSION_SECRET,
            settings=Settings(staff_session_secret=SESSION_SECRET),
        )
        Base.metadata.create_all(app.state.database_engine)
        try:
            with TestClient(app) as client:
                response = client.post(
                    "/api/staff/session/password",
                    json={"username": "admin.test", "password": "admin-password"},
                )
            self.assertEqual(response.status_code, 503)
            self.assertEqual(response.json()["code"], "STAFF_STATE_NOT_IMPORTED")
        finally:
            app.state.database_engine.dispose()

    def test_staff_auth_stays_closed_before_database_migration(self) -> None:
        app = create_app(
            database_url="sqlite:///:memory:",
            staff_session_secret=SESSION_SECRET,
            settings=Settings(staff_session_secret=SESSION_SECRET),
        )
        try:
            with Session(app.state.database_engine) as db:
                self.assertFalse(staff_state_imported(db))
        finally:
            app.state.database_engine.dispose()

    def test_password_login_returns_compatible_session_and_account_lockout_applies(self) -> None:
        with TestClient(self.app) as client:
            login = client.post(
                "/api/staff/session/password",
                json={"username": "doctor.test", "password": "doctor-password"},
            )
            session = client.get(
                "/api/staff/session",
                headers={"X-Staff-Token": login.json()["token"]},
            )

        self.assertEqual(login.status_code, 200)
        self.assertTrue(login.json()["mustChangePassword"] is False)
        self.assertNotIn("passwordHash", login.json()["user"])
        self.assertEqual(session.json()["user"]["roleId"], "dokter")

    def test_role_override_is_shared_with_legacy_authorization_assertion(self) -> None:
        doctor_identity: StaffIdentity = {
            "id": "staff-doctor-test",
            "username": "doctor.test",
            "nama": "Doctor Test",
            "roleId": "dokter",
            "email": "doctor@example.test",
            "provider": "password",
        }
        doctor_token, _ = issue_staff_token(doctor_identity, SESSION_SECRET)
        with TestClient(self.app) as client:
            denied = client.post(
                "/api/staff/authorize",
                headers={"X-Staff-Token": doctor_token},
                json={"method": "POST", "path": "/api/v1/billing"},
            )
            changed = client.put(
                "/api/staff/permissions/dokter",
                headers=self.admin_headers,
                json={"modules": ["kasir"]},
            )
            allowed = client.post(
                "/api/staff/authorize",
                headers={"X-Staff-Token": doctor_token},
                json={"method": "POST", "path": "/api/v1/billing"},
            )

        self.assertEqual(denied.status_code, 403)
        self.assertEqual(denied.json()["code"], "MODULE_FORBIDDEN")
        self.assertEqual(changed.status_code, 200)
        self.assertEqual(allowed.status_code, 200)
        assertion = allowed.json()["assertion"]
        self.assertEqual(
            verify_gateway_assertion(
                assertion, "POST", "/api/v1/billing", SESSION_SECRET
            ),
            doctor_identity,
        )
        self.assertIsNone(
            verify_gateway_assertion(
                assertion, "POST", "/api/v1/system", SESSION_SECRET
            )
        )

    def test_password_account_deactivation_invalidates_existing_session(self) -> None:
        doctor_identity: StaffIdentity = {
            "id": "staff-doctor-test",
            "username": "doctor.test",
            "nama": "Doctor Test",
            "roleId": "dokter",
            "email": "doctor@example.test",
            "provider": "password",
        }
        doctor_token, _ = issue_staff_token(doctor_identity, SESSION_SECRET)
        with TestClient(self.app) as client:
            updated = client.put(
                "/api/staff/users/staff-doctor-test",
                headers=self.admin_headers,
                json={"aktif": False},
            )
            session = client.get(
                "/api/staff/session",
                headers={"X-Staff-Token": doctor_token},
            )

        self.assertEqual(updated.status_code, 200)
        self.assertEqual(session.status_code, 401)

    def test_firebase_login_validates_jwks_claims_and_firestore_profile(self) -> None:
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_numbers = private_key.public_key().public_numbers()
        jwk = {
            "kid": "test-key",
            "kty": "RSA",
            "alg": "RS256",
            "use": "sig",
            "n": _b64url(public_numbers.n),
            "e": _b64url(public_numbers.e),
        }
        now = datetime.now(timezone.utc)
        id_token = jwt.encode(
            {
                "aud": PROJECT_ID,
                "iss": f"https://securetoken.google.com/{PROJECT_ID}",
                "sub": "firebase-user-1",
                "email": "firebase@example.test",
                "name": "Firebase User",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            private_key,
            algorithm="RS256",
            headers={"kid": "test-key"},
        )
        jwks_response = httpx.Response(
            200,
            json={"keys": [jwk]},
            request=httpx.Request("GET", "https://www.googleapis.com/jwks"),
        )
        profile_response = httpx.Response(
            200,
            json={
                "fields": {
                    "roleId": {"stringValue": "dokter"},
                    "nama": {"stringValue": "Dokter Firebase"},
                    "aktif": {"booleanValue": True},
                }
            },
            request=httpx.Request("GET", "https://firestore.googleapis.com/profile"),
        )
        with patch("backend.app.routers.staff_auth.httpx.get", side_effect=[jwks_response, profile_response]):
            with TestClient(self.app) as client:
                response = client.post(
                    "/api/staff/session/firebase",
                    json={"idToken": id_token},
                )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["user"]["roleId"], "dokter")
        self.assertEqual(response.json()["user"]["nama"], "Dokter Firebase")
        self.assertEqual(response.json()["user"]["provider"], "firebase")


if __name__ == "__main__":
    unittest.main()
