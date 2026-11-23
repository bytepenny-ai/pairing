"""MCP tools on the OpenAI-style cloud connectors (cloud_chat_tools.py, openai_compat.py), through Groq: the tools and
the tool turns go out in OpenAI's shape, streamed tool calls come back whole in the sink, and a model that refuses
tools gets the error the tool loop answers plainly after. httpx gets a MockTransport: no network."""

import json

import httpx
import pytest

from app.services import connector_config_cache, groq_client
from app.services.groq_client import GroqError
from app.services.tool_call_sink import ToolCallSink

TOOL = {"type": "function", "function": {"name": "docs__search", "description": "Search", "parameters": {}}}
PARAMS = {"temperature": 0.5, "top_p": 0.9, "top_k": 40, "repeat_penalty": 1.1, "num_predict": -1, "seed": -1}
CALL_SSE = (
    'data: {"choices":[{"delta":{"content":"Looking."}}]}\n\n'
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"docs__search",'
    '"arguments":"{\\"q\\": "}}]}}]}\n\n'
    'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"vault\\"}"}}]}}]}\n\n'
    "data: [DONE]\n\n"
)


@pytest.fixture(autouse=True)
def ready():
    connector_config_cache._cache = {
        "groq": {"config": {"api_key": "gsk"}, "enabled": True, "configured": True, "last_test_passed": True}
    }
    yield
    connector_config_cache._cache = {}


def _fake_api(monkeypatch, handler) -> list[dict]:
    bodies: list[dict] = []
    real = httpx.AsyncClient

    def record(request: httpx.Request) -> httpx.Response:
        bodies.append(json.loads(request.content))
        return handler(request)

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real(transport=httpx.MockTransport(record), **kw))
    return bodies


@pytest.mark.asyncio
async def test_tools_go_out_and_the_streamed_call_comes_back_whole(monkeypatch):
    bodies = _fake_api(monkeypatch, lambda r: httpx.Response(200, text=CALL_SSE))
    sink = ToolCallSink()
    messages = [
        {"role": "user", "content": "Find", "images": ["abc"]},
        {"role": "assistant", "content": "", "tool_calls": [{"id": "c0", "function": {"name": "a", "arguments": {}}}]},
        {"role": "tool", "content": "one", "tool_name": "a", "tool_call_id": "c0"},
    ]
    text = "".join(
        [c async for c in groq_client.chat_stream("m", messages, {**PARAMS, "tools": [TOOL], "tool_sink": sink})]
    )
    assert text == "Looking."
    assert sink.take() == [{"id": "call_1", "function": {"name": "docs__search", "arguments": {"q": "vault"}}}]
    sent = bodies[0]
    assert sent["tools"] == [TOOL]
    assert sent["messages"] == [
        {"role": "user", "content": "Find"},  # text only: the image stays home
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"id": "c0", "type": "function", "function": {"name": "a", "arguments": "{}"}}],
        },
        {"role": "tool", "tool_call_id": "c0", "content": "one"},
    ]


@pytest.mark.asyncio
async def test_a_model_that_refuses_tools_says_so_for_the_tool_loop(monkeypatch):
    refusal = {"error": {"message": "model `m` does not support tool calling"}}
    _fake_api(monkeypatch, lambda r: httpx.Response(400, json=refusal))
    with pytest.raises(GroqError, match="support tools"):
        [
            c
            async for c in groq_client.chat_stream(
                "m", [{"role": "user", "content": "hi"}], {**PARAMS, "tools": [TOOL]}
            )
        ]


@pytest.mark.asyncio
async def test_another_bad_request_keeps_its_own_error(monkeypatch):
    _fake_api(monkeypatch, lambda r: httpx.Response(400, json={"error": {"message": "context too long"}}))
    with pytest.raises(GroqError) as raised:
        [
            c
            async for c in groq_client.chat_stream(
                "m", [{"role": "user", "content": "hi"}], {**PARAMS, "tools": [TOOL]}
            )
        ]
    assert "support tools" not in str(raised.value)


@pytest.mark.asyncio
async def test_a_bare_number_as_content_comes_out_as_text(monkeypatch):
    sse = 'data: {"choices":[{"delta":{"content":7}}]}\n\ndata: [DONE]\n\n'  # seen from Workers AI
    _fake_api(monkeypatch, lambda r: httpx.Response(200, text=sse))
    assert [c async for c in groq_client.chat_stream("m", [{"role": "user", "content": "hi"}], PARAMS)] == ["7"]


@pytest.mark.asyncio
async def test_a_thought_signature_goes_back_as_it_came(monkeypatch):
    """Gemini 3 sends one with each tool call and refuses the next round without it."""
    signed = {"google": {"thought_signature": "sig=="}}
    sse = (
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","extra_content":'
        + json.dumps(signed)
        + ',"function":{"name":"a","arguments":"{}"}}]}}]}\n\ndata: [DONE]\n\n'
    )
    bodies = _fake_api(monkeypatch, lambda r: httpx.Response(200, text=sse))
    sink = ToolCallSink()
    hi = [{"role": "user", "content": "hi"}]
    [c async for c in groq_client.chat_stream("m", hi, {**PARAMS, "tools": [TOOL], "tool_sink": sink})]
    [call] = sink.take()
    assert call["extra_content"] == signed
    turns = [*hi, {"role": "assistant", "content": "", "tool_calls": [call]}]
    [c async for c in groq_client.chat_stream("m", turns, {**PARAMS, "tools": [TOOL]})]
    assert bodies[1]["messages"][1]["tool_calls"][0]["extra_content"] == signed


@pytest.mark.asyncio
async def test_an_error_that_only_mentions_tools_is_not_a_refusal(monkeypatch):
    message = "Function call is missing a thought_signature. This is required for tools to work correctly."
    _fake_api(monkeypatch, lambda r: httpx.Response(400, json={"error": {"message": message}}))
    with pytest.raises(GroqError) as raised:
        [
            c
            async for c in groq_client.chat_stream(
                "m", [{"role": "user", "content": "hi"}], {**PARAMS, "tools": [TOOL]}
            )
        ]
    assert "support tools" not in str(raised.value)
