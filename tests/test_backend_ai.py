import base64
import json
import unittest
from types import SimpleNamespace

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from backend.app.ai_engine import GeminiResult
from backend.app.auth import StaffIdentity, issue_staff_token
from backend.app.config import Settings
from backend.app.main import create_app
from backend.app.models import Base, RolePermission, StaffAccount


SESSION_SECRET = "test-staff-session-secret"
STAFF: StaffIdentity = {
    "id": "staff-ai-test",
    "username": "ai.admin",
    "nama": "Synthetic Admin",
    "roleId": "admin",
    "email": "ai@example.test",
    "provider": "password",
}


class StubGeminiExecutor:
    def __init__(self) -> None:
        self.calls: list[dict] = []

    async def generate(self, prompt, config=None, preferred_model=None, label="AI Engine", contents=None):
        self.calls.append(
            {
                "prompt": prompt,
                "config": config,
                "label": label,
                "contents": contents,
            }
        )
        response = SimpleNamespace(
            text=json.dumps({"ok": True}),
            candidates=[],
        )
        return GeminiResult(response=response, model_used="test-model")

    async def generate_once(self, model, contents, config=None, label="AI Engine"):
        self.calls.append(
            {
                "model": model,
                "contents": contents,
                "config": config,
                "label": label,
            }
        )
        return GeminiResult(
            response=SimpleNamespace(text="synthetic transcript"),
            model_used=model,
        )


class BackendAiRouteTests(unittest.TestCase):
    def setUp(self) -> None:
        self.app = create_app(
            database_url="sqlite:///:memory:",
            staff_session_secret=SESSION_SECRET,
            settings=Settings(
                staff_session_secret=SESSION_SECRET,
                staff_state_import_required=False,
                gemini_api_key="not-used-by-stub",
            ),
        )
        self.executor = StubGeminiExecutor()
        self.app.state.gemini_executor = self.executor
        Base.metadata.create_all(self.app.state.database_engine)
        with Session(self.app.state.database_engine) as db:
            db.add(
                StaffAccount(
                    id=STAFF["id"],
                    username=STAFF["username"],
                    nama=STAFF["nama"],
                    role_id=STAFF["roleId"],
                    email=STAFF["email"],
                    password_hash=None,
                    aktif=True,
                    dibuat_pada="2026-01-01",
                    must_change_password=False,
                    deleted=False,
                )
            )
            db.commit()
        self.token, _ = issue_staff_token(STAFF, SESSION_SECRET)
        self.headers = {"X-Staff-Token": self.token}

    def tearDown(self) -> None:
        self.app.state.database_engine.dispose()

    def test_requires_staff_session_and_denies_viewer_writes(self) -> None:
        viewer: StaffIdentity = {**STAFF, "roleId": "viewer", "provider": "firebase"}
        viewer_token, _ = issue_staff_token(viewer, SESSION_SECRET)
        with TestClient(self.app) as client:
            missing = client.post("/api/ai/health-updates-sync")
            denied = client.post(
                "/api/ai/health-updates-sync",
                headers={"X-Staff-Token": viewer_token},
            )

        self.assertEqual(missing.status_code, 401)
        self.assertEqual(denied.status_code, 403)

    def test_bpjs_and_radiology_routes_enforce_module_permissions(self) -> None:
        doctor: StaffIdentity = {**STAFF, "roleId": "dokter", "provider": "firebase"}
        doctor_token, _ = issue_staff_token(doctor, SESSION_SECRET)
        with TestClient(self.app) as client:
            bpjs = client.post(
                "/api/ai/bpjs-audit",
                headers={"X-Staff-Token": doctor_token},
                json={},
            )
            radiology_missing_image = client.post(
                "/api/ai/radiology-analyze",
                headers={"X-Staff-Token": doctor_token},
                json={},
            )

        self.assertEqual(bpjs.status_code, 403)
        self.assertEqual(radiology_missing_image.status_code, 400)
        self.assertEqual(
            radiology_missing_image.json()["code"],
            "RADIOLOGY_IMAGE_REQUIRED",
        )

    def test_reads_relational_role_permission_overrides(self) -> None:
        doctor: StaffIdentity = {**STAFF, "roleId": "dokter", "provider": "firebase"}
        doctor_token, _ = issue_staff_token(doctor, SESSION_SECRET)
        with TestClient(self.app) as client:
            denied = client.post(
                "/api/ai/bpjs-audit",
                headers={"X-Staff-Token": doctor_token},
                json={},
            )
        self.assertEqual(denied.status_code, 403)

        with Session(self.app.state.database_engine) as db:
            db.add(
                RolePermission(
                    role_id="dokter",
                    modules_json=json.dumps(["bpjs-klaim"]),
                    updated_at="2026-01-01T00:00:00Z",
                )
            )
            db.commit()

        with TestClient(self.app) as client:
            allowed = client.post(
                "/api/ai/bpjs-audit",
                headers={"X-Staff-Token": doctor_token},
                json={},
            )
        self.assertEqual(allowed.status_code, 200)

        with Session(self.app.state.database_engine) as db:
            db.get(RolePermission, "dokter").modules_json = "invalid-json"
            db.commit()
        with TestClient(self.app) as client:
            unavailable = client.post(
                "/api/ai/bpjs-audit",
                headers={"X-Staff-Token": doctor_token},
                json={},
            )
        self.assertEqual(unavailable.status_code, 503)
        self.assertEqual(
            unavailable.json()["code"],
            "RBAC_OVERRIDE_UNAVAILABLE",
        )

    def test_all_twelve_routes_run_without_live_gemini_calls(self) -> None:
        endpoints = [
            ("/api/ai/health-updates-sync", {}),
            ("/api/ai/analyze", {"clinicalNote": "synthetic note"}),
            (
                "/api/ai/clinical-decision-support",
                {"symptoms": {"chiefComplaint": "synthetic complaint"}},
            ),
            ("/api/ai/grounded-search", {"query": "synthetic query"}),
            (
                "/api/ai/maps-grounding",
                {"query": "synthetic clinic", "latitude": 0, "longitude": 0},
            ),
            (
                "/api/ai/transcribe",
                {
                    "audioBase64": base64.b64encode(b"synthetic audio").decode(),
                    "mimeType": "audio/webm",
                },
            ),
            ("/api/ai/copilot", {"message": "synthetic question"}),
            ("/api/ai/bpjs-audit", {}),
            (
                "/api/ai/radiology-analyze",
                {
                    "imageBase64": base64.b64encode(b"synthetic image").decode(),
                    "mimeType": "image/jpeg",
                },
            ),
            ("/api/ai/drug-interaction", {"medications": ["synthetic medicine"]}),
            ("/api/ai/document-completeness", {}),
            ("/api/ai/clinical-summary", {}),
        ]
        with TestClient(self.app) as client:
            responses = [
                client.post(path, headers=self.headers, json=payload)
                for path, payload in endpoints
            ]

        self.assertEqual([response.status_code for response in responses], [200] * 12)
        self.assertFalse(responses[0].json()["syncedViaAI"])
        self.assertEqual(responses[5].json(), {"transcript": "synthetic transcript"})
        self.assertEqual(len(self.executor.calls), 11)
        radiology_call = next(
            call for call in self.executor.calls if call["label"] == "Radiology Analysis"
        )
        self.assertIsNotNone(radiology_call["contents"])
        image_part = radiology_call["contents"][0].parts[1].inline_data
        self.assertEqual(image_part.mime_type, "image/jpeg")
        self.assertEqual(image_part.data, b"synthetic image")

    def test_radiology_rejects_invalid_image_payloads(self) -> None:
        with TestClient(self.app) as client:
            invalid_base64 = client.post(
                "/api/ai/radiology-analyze",
                headers=self.headers,
                json={
                    "imageBase64": "not-base64!",
                    "mimeType": "image/jpeg",
                },
            )
            unsupported_mime = client.post(
                "/api/ai/radiology-analyze",
                headers=self.headers,
                json={
                    "imageBase64": base64.b64encode(b"synthetic image").decode(),
                    "mimeType": "image/gif",
                },
            )

        self.assertEqual(invalid_base64.status_code, 400)
        self.assertEqual(unsupported_mime.status_code, 400)

    def test_rejects_bad_audio_and_missing_required_inputs(self) -> None:
        with TestClient(self.app) as client:
            bad_audio = client.post(
                "/api/ai/transcribe",
                headers=self.headers,
                json={"audioBase64": "not-base64!"},
            )
            missing_note = client.post(
                "/api/ai/analyze",
                headers=self.headers,
                json={},
            )
            missing_meds = client.post(
                "/api/ai/drug-interaction",
                headers=self.headers,
                json={},
            )
            invalid_json = client.post(
                "/api/ai/bpjs-audit",
                headers=self.headers,
                content="{invalid",
            )

        self.assertEqual(bad_audio.status_code, 400)
        self.assertEqual(missing_note.status_code, 400)
        self.assertEqual(missing_meds.status_code, 400)
        self.assertEqual(invalid_json.status_code, 400)

    def test_unavailable_model_returns_explicit_error_and_never_fabricates_result(self) -> None:
        class UnavailableExecutor:
            async def generate(self, *args, **kwargs):
                return None

        self.app.state.gemini_executor = UnavailableExecutor()
        with TestClient(self.app) as client:
            response = client.post(
                "/api/ai/analyze",
                headers=self.headers,
                json={"clinicalNote": "synthetic note"},
            )

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["detail"]["code"], "AI_UNAVAILABLE")


if __name__ == "__main__":
    unittest.main()
