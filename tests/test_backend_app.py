import unittest
from unittest.mock import patch

from fastapi.testclient import TestClient

from backend.app.config import Settings
from backend.app.main import create_app


class BackendApplicationTests(unittest.TestCase):
    def test_settings_load_environment_configuration(self) -> None:
        with patch.dict(
            "os.environ",
            {
                "CORS_ORIGINS": '["http://localhost:3000"]',
                "LOG_LEVEL": "debug",
            },
        ):
            settings = Settings()

        self.assertEqual(settings.cors_origins, ["http://localhost:3000"])
        self.assertEqual(settings.log_level, "DEBUG")

    def setUp(self) -> None:
        self.app = create_app(
            database_url="sqlite:///:memory:",
            settings=Settings(cors_origins=["http://localhost:3000"]),
        )

    def tearDown(self) -> None:
        self.app.state.database_engine.dispose()

    def test_cors_allows_configured_origin_only(self) -> None:
        with TestClient(self.app) as client:
            allowed = client.options(
                "/healthz",
                headers={
                    "Origin": "http://localhost:3000",
                    "Access-Control-Request-Method": "GET",
                },
            )
            blocked = client.get(
                "/healthz",
                headers={"Origin": "http://untrusted.example"},
            )

        self.assertEqual(allowed.status_code, 200)
        self.assertEqual(
            allowed.headers["access-control-allow-origin"],
            "http://localhost:3000",
        )
        self.assertNotIn("access-control-allow-origin", blocked.headers)

    def test_validation_errors_use_a_safe_api_error_shape(self) -> None:
        @self.app.get("/__test/validation", include_in_schema=False)
        def validation_probe(value: int) -> int:
            return value

        with TestClient(self.app) as client:
            response = client.get("/__test/validation?value=not-an-integer")

        self.assertEqual(response.status_code, 422)
        self.assertEqual(
            response.json(),
            {
                "success": False,
                "code": "VALIDATION_ERROR",
                "message": "Permintaan tidak valid.",
            },
        )

    def test_unhandled_errors_do_not_leak_exception_details(self) -> None:
        @self.app.get("/__test/error", include_in_schema=False)
        def error_probe() -> None:
            raise RuntimeError("sensitive internal details")

        with TestClient(self.app, raise_server_exceptions=False) as client:
            response = client.get("/__test/error")

        self.assertEqual(response.status_code, 500)
        self.assertNotIn("sensitive internal details", response.text)
        self.assertEqual(response.json()["code"], "INTERNAL_SERVER_ERROR")

    def test_request_logs_route_template_not_patient_identifier(self) -> None:
        @self.app.get("/__test/patients/{patient_id}", include_in_schema=False)
        def patient_probe(patient_id: str) -> dict[str, str]:
            return {"id": patient_id}

        with self.assertLogs("backend.app.main", level="INFO") as captured:
            with TestClient(self.app) as client:
                response = client.get("/__test/patients/RM-SECRET")

        self.assertEqual(response.status_code, 200)
        log_output = "\n".join(captured.output)
        self.assertIn("/__test/patients/{patient_id}", log_output)
        self.assertNotIn("RM-SECRET", log_output)


if __name__ == "__main__":
    unittest.main()
