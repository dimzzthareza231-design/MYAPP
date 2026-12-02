import unittest

from fastapi.testclient import TestClient

from backend.app.main import app


class PythonApiTests(unittest.TestCase):
    def setUp(self) -> None:
        self.client = TestClient(app)

    def test_health_endpoint_reports_python_service_liveness(self) -> None:
        response = self.client.get("/healthz")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            set(response.json()),
            {"status", "service", "version", "uptime_seconds"},
        )
        self.assertEqual(response.json()["status"], "ok")
        self.assertEqual(response.json()["service"], "myitaru-python-api")
        self.assertGreaterEqual(response.json()["uptime_seconds"], 0)

    def test_openapi_exposes_health_endpoint(self) -> None:
        response = self.client.get("/openapi.json")

        self.assertEqual(response.status_code, 200)
        self.assertIn("/healthz", response.json()["paths"])


if __name__ == "__main__":
    unittest.main()
