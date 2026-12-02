import asyncio
import logging
import re
import time
from dataclasses import dataclass
from typing import Any, Mapping

from google import genai
from google.genai import types

from backend.app.config import Settings

logger = logging.getLogger(__name__)

DEFAULT_MODELS = (
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-4-hydrogen",
)
MODEL_COOLDOWN_SECONDS = 60


@dataclass(frozen=True)
class GeminiResult:
    response: Any
    model_used: str

    @property
    def text(self) -> str | None:
        value = getattr(self.response, "text", None)
        return value if isinstance(value, str) and value.strip() else None


def _error_status(error: Exception) -> int | None:
    raw = " ".join(
        str(value)
        for value in (
            getattr(error, "status", None),
            getattr(error, "status_code", None),
            getattr(error, "code", None),
            str(error),
        )
        if value is not None
    )
    match = re.search(r"\b([45]\d\d)\b", raw)
    return int(match.group(1)) if match else None


class GeminiExecutor:
    def __init__(self, settings: Settings) -> None:
        self._api_key = settings.gemini_api_key
        configured_models = [
            model.strip()
            for model in settings.gemini_models.split(",")
            if model.strip()
        ]
        self._models = tuple(dict.fromkeys(configured_models or DEFAULT_MODELS))
        self._attempt_timeout_ms = settings.gemini_timeout_ms
        self._total_budget_ms = settings.gemini_total_budget_ms
        self._cooldown_until: dict[str, float] = {}

    async def generate(
        self,
        prompt: str,
        config: Mapping[str, Any] | None = None,
        preferred_model: str | None = None,
        label: str = "AI Engine",
        contents: Any | None = None,
    ) -> GeminiResult | None:
        if not self._api_key:
            return None

        candidates = tuple(
            dict.fromkeys(([preferred_model] if preferred_model else []) + list(self._models))
        )
        now = time.monotonic()
        ready = [
            model for model in candidates
            if self._cooldown_until.get(model, 0) <= now
        ]
        models_to_try = ready or list(candidates)
        deadline = now + self._total_budget_ms / 1000
        client = self._create_client()
        try:
            for model in models_to_try:
                remaining = deadline - time.monotonic()
                if remaining < 1:
                    break

                timeout_seconds = min(
                    self._attempt_timeout_ms / 1000,
                    remaining,
                )
                generation_config = dict(config or {})
                if "flash-lite" in model:
                    generation_config.setdefault(
                        "thinking_config",
                        types.ThinkingConfig(
                            thinking_level=types.ThinkingLevel.MINIMAL
                        ),
                    )

                try:
                    response = await asyncio.wait_for(
                        client.aio.models.generate_content(
                            model=model,
                            contents=contents if contents is not None else prompt,
                            config=types.GenerateContentConfig(**generation_config),
                        ),
                        timeout=timeout_seconds,
                    )
                    result = GeminiResult(response=response, model_used=model)
                    if result.text:
                        self._cooldown_until.pop(model, None)
                        return result
                    logger.warning(
                        "Gemini returned empty content label=%s model=%s",
                        label,
                        model,
                    )
                except Exception as error:
                    status = _error_status(error)
                    timed_out = isinstance(error, asyncio.TimeoutError)
                    if status in {404, 429, 503} or timed_out:
                        self._cooldown_until[model] = (
                            time.monotonic() + MODEL_COOLDOWN_SECONDS
                        )
                    logger.warning(
                        "Gemini attempt failed label=%s model=%s status=%s error=%s",
                        label,
                        model,
                        status or "unavailable",
                        type(error).__name__,
                    )
        finally:
            try:
                await client.aio.aclose()
            except Exception as error:
                logger.warning(
                    "Gemini client close failed error=%s",
                    type(error).__name__,
                )
        return None

    async def generate_once(
        self,
        model: str,
        contents: Any,
        config: Mapping[str, Any] | None = None,
        label: str = "AI Engine",
    ) -> GeminiResult | None:
        if not self._api_key:
            return None

        client = self._create_client()
        try:
            response = await asyncio.wait_for(
                client.aio.models.generate_content(
                    model=model,
                    contents=contents,
                    config=types.GenerateContentConfig(**dict(config or {})),
                ),
                timeout=self._attempt_timeout_ms / 1000,
            )
            result = GeminiResult(response=response, model_used=model)
            if result.text:
                return result
            logger.warning(
                "Gemini returned empty content label=%s model=%s",
                label,
                model,
            )
        except Exception as error:
            logger.warning(
                "Gemini request failed label=%s model=%s status=%s error=%s",
                label,
                model,
                _error_status(error) or "unavailable",
                type(error).__name__,
            )
        finally:
            try:
                await client.aio.aclose()
            except Exception as error:
                logger.warning(
                    "Gemini client close failed error=%s",
                    type(error).__name__,
                )
        return None

    def _create_client(self) -> genai.Client:
        return genai.Client(
            api_key=self._api_key,
            http_options=types.HttpOptions(
                headers={"User-Agent": "aistudio-build"},
                timeout=self._attempt_timeout_ms,
            ),
        )
