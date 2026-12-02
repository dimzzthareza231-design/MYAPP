import base64
import hashlib
import hmac
import json
import secrets
import unittest

from backend.app.auth import (
    check_api_permission,
    is_staff_api,
    is_viewer_write_denied,
    issue_staff_token,
    module_list_allows,
    rule_for_request,
    verify_password,
    verify_staff_token,
)


class PythonAuthTests(unittest.TestCase):
    def setUp(self) -> None:
        self.secret = secrets.token_urlsafe(32)
        self.identity = {
            "id": "staff-17",
            "username": "dokter",
            "nama": "Dokter",
            "roleId": "dokter",
            "email": "dokter@example.invalid",
            "provider": "password",
        }

    def test_staff_session_token_matches_express_wire_contract(self) -> None:
        token, expires_at = issue_staff_token(self.identity, self.secret, now_ms=1_000_123)
        prefix, encoded_payload, encoded_signature = token.split(".")
        payload = json.loads(
            base64.urlsafe_b64decode(encoded_payload + "=" * (-len(encoded_payload) % 4))
        )
        expected_signature = hmac.new(
            self.secret.encode(),
            encoded_payload.encode(),
            hashlib.sha256,
        ).digest()

        self.assertEqual(prefix, "stf")
        self.assertEqual(payload, {**self.identity, "exp": 44_200})
        self.assertEqual(
            base64.urlsafe_b64decode(encoded_signature + "=" * (-len(encoded_signature) % 4)),
            expected_signature,
        )
        self.assertEqual(expires_at, "1970-01-01T12:16:40.000Z")
        self.assertEqual(verify_staff_token(token, self.secret, now_ms=2_000), self.identity)
        self.assertIsNone(verify_staff_token(token, secrets.token_urlsafe(32), now_ms=2_000))
        tampered_signature = (
            ("B" if encoded_signature[0] == "A" else "A") + encoded_signature[1:]
        )
        tampered_token = f"{prefix}.{encoded_payload}.{tampered_signature}"
        self.assertIsNone(verify_staff_token(tampered_token, self.secret, now_ms=2_000))
        self.assertIsNone(verify_staff_token(token, self.secret, now_ms=44_200_001))
        self.assertIsNone(verify_staff_token(token, "short", now_ms=2_000))

    def test_password_hash_verification_uses_existing_pbkdf2_format(self) -> None:
        salt = secrets.token_bytes(16)
        password = "only-created-in-memory"
        digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt, 100_000, dklen=32)
        encode = lambda value: base64.urlsafe_b64encode(value).rstrip(b"=").decode()
        stored_hash = f"pbkdf2$100000${encode(salt)}${encode(digest)}"

        self.assertTrue(verify_password(password, stored_hash))
        self.assertFalse(verify_password("incorrect", stored_hash))
        self.assertFalse(verify_password(password, "invalid"))
        self.assertFalse(verify_password(password, f"pbkdf2$999999999${encode(salt)}${encode(digest)}"))

    def test_staff_api_scope_and_public_health_match_express(self) -> None:
        self.assertTrue(is_staff_api("/api/v1/patients"))
        self.assertTrue(is_staff_api("/api/cloudflare/status"))
        self.assertFalse(is_staff_api("/api/staff/session/password"))
        self.assertFalse(is_staff_api("/api/v1/health"))

    def test_module_rules_keep_prefix_read_only_and_role_override_semantics(self) -> None:
        self.assertEqual(rule_for_request("GET", "/api/v1/audit/logs").modules, ("audit", "security"))
        self.assertIsNone(rule_for_request("GET", "/api/v1/auditx"))
        self.assertIsNone(rule_for_request("GET", "/api/v1/inventory"))
        self.assertIsNotNone(rule_for_request("POST", "/api/v1/inventory/items"))
        self.assertIsNone(rule_for_request("GET", "/api/v1/patients"))

        roles = {"doctor": ["rawat-jalan"], "cashier": ["kasir"]}
        self.assertIsNone(check_api_permission("cashier", "GET", "/api/v1/billing", roles))
        self.assertIsNotNone(check_api_permission("doctor", "GET", "/api/v1/billing", roles))
        self.assertIsNone(check_api_permission("doctor", "GET", "/api/v1/billing", roles, {"doctor": ["kasir"]}))
        self.assertIsNotNone(check_api_permission("doctor", "GET", "/api/v1/billing", roles, {"doctor": []}))
        self.assertIsNone(check_api_permission("super_admin", "GET", "/api/v1/billing", roles))
        self.assertIsNotNone(check_api_permission("unknown", "GET", "/api/v1/billing", roles))
        self.assertTrue(module_list_allows(["poli"], "rawat-jalan"))
        self.assertFalse(is_viewer_write_denied("viewer", "GET"))
        self.assertTrue(is_viewer_write_denied("viewer", "POST"))


if __name__ == "__main__":
    unittest.main()
