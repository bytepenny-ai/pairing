"""AnthropicEngine: InferenceEngine adapter over anthropic_client. Forwards by module reference, looked up per call
(monkeypatch-testable, see base.py); its key comes from connector_config_cache."""

from collections.abc import AsyncGenerator

from app.services import anthropic_client, connector_config_cache
from app.services.anthropic_client import AnthropicError
from app.services.engines.base import InferenceEngine
from app.services.engines.openai_compatible_engine import cloud_capabilities

_USAGE_NOTE = "See your usage and costs in the Anthropic Console (platform.claude.com > Usage, and Cost)."


class AnthropicEngine(InferenceEngine):
    name = "anthropic"
    display_name = "Anthropic Claude"
    capabilities = cloud_capabilities(embeddings=False)  # MCP tools through anthropic_messages.py
    error_types = (AnthropicError,)

    async def list_models(self) -> list[dict]:
        return await anthropic_client.list_models()

    def chat_stream(self, model: str, messages: list[dict], params: dict) -> AsyncGenerator[str, None]:
        return anthropic_client.chat_stream(model, messages, params)

    async def chat_once(self, model: str, messages: list[dict], params: dict | None = None) -> str:
        return await anthropic_client.chat_once(model, messages, params)

    async def check_health(self) -> dict[str, bool]:
        return await anthropic_client.check_health()

    async def usage_summary(self) -> tuple[dict | None, str | None]:
        return None, _USAGE_NOTE

    async def is_ready(self) -> bool:
        """Ready once saved, enabled and "Test connection" passed (connector_config_cache)."""
        return connector_config_cache.is_ready("anthropic")

    async def test_connection(self, config: dict[str, str]) -> tuple[bool, str]:
        return await anthropic_client.test_connection(config)
