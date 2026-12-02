import asyncio
import time
import unittest
from types import SimpleNamespace

from backend.app.ai_engine import GeminiExecutor
from backend.app.config import Settings


class FakeModels:
    def __init__(self) -> None:
        self.calls: list[str] = []
        self.configs = []

    async def generate_content(self, model, contents, config):
        self.calls.append(model)
        self.configs.append(config)
        if model == "model-a":
            raise RuntimeError("HTTP 503")
        return SimpleNamespace(text="synthetic result")


class FakeClient:
    def __init__(self) -> None:
        self.models = FakeModels()
        self.aio = SimpleNamespace(
            models=self.models,
            aclose=self.aclose,
        )
        self.closed = False

    async def aclose(self) -> None:
        self.closed = True


class GeminiExecutorTests(unittest.TestCase):
    def test_falls_through_in_configured_order_and_honors_cooldown(self) -> None:
        settings = Settings(
            gemini_api_key="synthetic-key",
            gemini_models="model-a, model-b, model-a",
            gemini_timeout_ms=1_000,
            gemini_total_budget_ms=3_000,
        )
        executor = GeminiExecutor(settings)
        client = FakeClient()
        executor._create_client = lambda: client

        first_result = asyncio.run(executor.generate("synthetic prompt"))
        second_result = asyncio.run(executor.generate("synthetic prompt"))

        self.assertEqual(first_result.model_used, "model-b")
        self.assertEqual(second_result.model_used, "model-b")
        self.assertEqual(client.models.calls, ["model-a", "model-b", "model-b"])
        self.assertGreater(executor._cooldown_until["model-a"], time.monotonic())
        self.assertTrue(client.closed)

    def test_missing_api_key_skips_client_creation(self) -> None:
        executor = GeminiExecutor(Settings(gemini_api_key=""))
        executor._create_client = lambda: self.fail("client must not be created")

        result = asyncio.run(executor.generate("synthetic prompt"))

        self.assertIsNone(result)

    def test_flash_lite_uses_minimal_thinking(self) -> None:
        settings = Settings(
            gemini_api_key="synthetic-key",
            gemini_models="gemini-3.1-flash-lite",
            gemini_timeout_ms=1_000,
            gemini_total_budget_ms=3_000,
        )
        executor = GeminiExecutor(settings)
        client = FakeClient()
        executor._create_client = lambda: client

        asyncio.run(executor.generate("synthetic prompt"))

        thinking = client.models.configs[0].thinking_config
        self.assertEqual(thinking.thinking_level, "MINIMAL")


if __name__ == "__main__":
    unittest.main()
