"""Shared by the engines that speak the OpenAI chat API (the cloud connectors). Reads a streamed /chat/completions
reply as text chunks; with a ToolCallSink, the model's tool calls are joined and put in it at the end."""

import json
from collections.abc import AsyncGenerator

import httpx

from app.services.cloud_chat_tools import NO_TOOLS, CloudChatTools
from app.services.llamacpp_messages import ToolCallCollector
from app.services.tool_call_sink import ToolCallSink


class StreamErrorEvent(Exception):
    """The provider reported an error inside the stream (e.g. OpenRouter's mid-stream rate limit), not as HTTP."""


class OpenAIChatStream:
    """Streams one chat completion; any failure becomes `error_type`, so callers keep their own error class."""

    def __init__(self, provider: str, error_type: type[Exception]) -> None:
        self._provider = provider
        self._error_type = error_type

    @classmethod
    def content_of(cls, line: str) -> str | None:
        """The text in one SSE line; "" for a line without text, None at the end of the stream."""
        delta = cls.delta_of(line)
        if delta is None:
            return None
        content = delta.get("content")
        return "" if content in (None, "") else str(content)

    @staticmethod
    def delta_of(line: str) -> dict | None:
        """The `delta` of one SSE line ({} for a line without one), None at the end of the stream."""
        if not line.startswith("data:"):
            return {}
        data = line[len("data:") :].strip()
        if data == "[DONE]":
            return None
        event = json.loads(data)
        if event.get("error"):
            error = event["error"]
            raise StreamErrorEvent(error.get("message", str(error)) if isinstance(error, dict) else str(error))
        choices = event.get("choices") or [{}]
        return choices[0].get("delta") or {}

    async def stream(
        self,
        url: str,
        payload: dict,
        headers: dict[str, str],
        timeout: httpx.Timeout,
        body: bytes | None = None,
        sink: ToolCallSink | None = None,
    ) -> AsyncGenerator[str, None]:
        """`body`: the payload already encoded, sent as is (a signed request must send the exact bytes it signed).
        `sink`: where the model's tool calls go (params["tool_sink"]), when tools were offered."""
        sent = {"json": payload} if body is None else {"content": body}
        collector = ToolCallCollector()
        async with httpx.AsyncClient(timeout=timeout) as client:
            try:
                async with client.stream("POST", url, headers=headers, **sent) as resp:
                    try:
                        resp.raise_for_status()
                    except httpx.HTTPStatusError as exc:
                        # Read the reason now: the body is gone once the stream closes.
                        detail = (await resp.aread()).decode(errors="replace")[:300]
                        if CloudChatTools.refused_tools(payload, resp.status_code, detail):
                            raise self._error_type(
                                f"{self._provider}: {NO_TOOLS} ({resp.status_code}): {detail}"
                            ) from exc
                        raise self._error_type(
                            f"{self._provider} chat request failed ({resp.status_code}): {detail}"
                        ) from exc
                    async for line in resp.aiter_lines():
                        try:
                            delta = self.delta_of(line)
                        except StreamErrorEvent as exc:
                            raise self._error_type(f"{self._provider} stopped the reply: {exc}") from exc
                        if delta is None:
                            break
                        if delta.get("tool_calls"):
                            collector.add(delta["tool_calls"])
                        content = delta.get("content")
                        if content not in (None, ""):
                            yield str(content)  # Workers AI may send a bare number as the content
            except httpx.HTTPError as exc:
                raise self._error_type(f"{self._provider} chat request failed: {exc}") from exc
        if sink is not None:
            sink.add_calls(collector.calls())
