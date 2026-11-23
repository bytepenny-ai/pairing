"""Anthropic (Claude models) through the official anthropic SDK. Chat only: Anthropic has no embedding models. Text
and tools (MCP tools through tool_loop_service.py; shapes in anthropic_messages.py), no images yet. Reads its key
from connector_config_cache on every call.

No sampling options are sent (temperature, top_p): the newest Claude models choose their own, and refuse some
combinations. pAIring's reply length setting (num_predict) becomes max_tokens."""

import logging
from collections.abc import AsyncGenerator

import anthropic

from app.services import connector_config_cache
from app.services.anthropic_messages import AnthropicMessages
from app.services.tool_call_sink import sink_from

logger = logging.getLogger(__name__)
_CONNECTOR_ID = "anthropic"
_DEFAULT_MAX_TOKENS = 16000  # when no reply length is set; replies stream, so a long one doesn't time out
_HEALTH_TIMEOUT = 10.0


class AnthropicError(Exception):
    """Anthropic is unreachable, refused the call, or isn't configured and enabled on the Connectors page."""


def _live_config() -> dict[str, str]:
    if not connector_config_cache.is_ready(_CONNECTOR_ID):
        raise AnthropicError("Anthropic isn't set up yet — enable it on the Connectors page.")
    return connector_config_cache.get_config(_CONNECTOR_ID)


def _client(config: dict[str, str], timeout: float | None = None) -> anthropic.AsyncAnthropic:
    options = {"timeout": timeout} if timeout else {}
    return anthropic.AsyncAnthropic(api_key=config.get("api_key", "").strip(), max_retries=2, **options)


def _plain(exc: anthropic.AnthropicError) -> str:
    if isinstance(exc, anthropic.AuthenticationError):
        return "Anthropic refused the API key — check it on the Connectors page."
    if isinstance(exc, anthropic.RateLimitError):
        return "Anthropic's rate limit was reached; try again in a minute."
    if isinstance(exc, anthropic.APIStatusError):
        return f"Anthropic API error {exc.status_code}: {exc.message}"
    if isinstance(exc, anthropic.APIConnectionError):
        return f"Could not reach Anthropic: {exc}"
    return str(exc)


def _model_info(model) -> dict:
    return {
        "name": model.id,
        "capabilities": ["completion", "tools"],
        "display_name": model.display_name or model.id,
        "vendor": "Anthropic",
        "details": {"context_length": getattr(model, "max_input_tokens", None)},
    }


async def list_models() -> list[dict]:
    try:
        models = [_model_info(m) async for m in _client(_live_config()).models.list(limit=100)]
    except anthropic.AnthropicError as exc:
        raise AnthropicError(_plain(exc)) from exc
    return sorted(models, key=lambda m: m["name"])


def _request(model: str, messages: list[dict], params: dict) -> dict:
    """Anthropic takes the system prompt apart from the turns; pAIring's system messages are joined into it."""
    system = AnthropicMessages.system(messages)
    turns = AnthropicMessages.turns(messages)
    limit = params.get("num_predict")
    request = {
        "model": model,
        "messages": turns or [{"role": "user", "content": "Hello"}],
        "max_tokens": int(limit) if isinstance(limit, int) and limit > 0 else _DEFAULT_MAX_TOKENS,
    }
    if system.strip():
        request["system"] = system
    if params.get("tools"):
        request["tools"] = AnthropicMessages.tools(params["tools"])
    # Claude caches only when asked: this caches the whole prompt up to its last block, so the chat's next message
    # (or the next tool round) reads it at a tenth of the price. Prompts under the model's minimum aren't cached.
    request["cache_control"] = {"type": "ephemeral"}
    return request


async def chat_stream(model: str, messages: list[dict], params: dict) -> AsyncGenerator[str, None]:
    client = _client(_live_config())
    try:
        async with client.messages.stream(**_request(model, messages, params)) as stream:
            async for text in stream.text_stream:
                yield text
            final = await stream.get_final_message()
    except anthropic.AnthropicError as exc:
        raise AnthropicError(_plain(exc)) from exc
    if final.stop_reason == "refusal":
        raise AnthropicError("Claude declined to answer this.")
    _log_cache(model, getattr(final, "usage", None))
    sink = sink_from(params)
    if sink is not None:  # the tool loop runs them and calls again with the results
        sink.add_calls(AnthropicMessages.calls(getattr(final, "content", None) or []))


def _log_cache(model: str, usage) -> None:
    if usage is None:
        return
    logger.info(
        "Anthropic %s: %s input tokens read from the cache, %s written to it, %s uncached",
        model,
        getattr(usage, "cache_read_input_tokens", 0) or 0,
        getattr(usage, "cache_creation_input_tokens", 0) or 0,
        getattr(usage, "input_tokens", 0) or 0,
    )


async def chat_once(model: str, messages: list[dict], params: dict | None = None) -> str:
    """Non-streaming helper for one-off internal calls (chat titles, the Soul helper), built on chat_stream."""
    return "".join([chunk async for chunk in chat_stream(model, messages, params or {})])


async def test_connection(config: dict[str, str]) -> tuple[bool, str]:
    """Checks a candidate config (explicitly given: an untested config isn't ready yet) by listing the models."""
    if not config.get("api_key", "").strip():
        return False, "An API key is required."
    try:
        count = len([m async for m in _client(config, _HEALTH_TIMEOUT).models.list(limit=100)])
    except anthropic.AnthropicError as exc:
        return False, _plain(exc)
    return True, f"Connected successfully: {count} models."


async def check_health() -> dict[str, bool]:
    """Reachable or not; False without a network call when unconfigured."""
    if not connector_config_cache.is_ready(_CONNECTOR_ID):
        return {"anthropic": False}
    try:
        await _client(connector_config_cache.get_config(_CONNECTOR_ID), _HEALTH_TIMEOUT).models.list(limit=1)
    except anthropic.AnthropicError:
        return {"anthropic": False}
    return {"anthropic": True}
