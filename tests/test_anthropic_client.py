"""The Anthropic connector (services/anthropic_client.py): system prompts go apart from the turns, the reply length
becomes max_tokens, text streams, and errors come out plain. The SDK client is faked."""

from types import SimpleNamespace

import anthropic
import httpx
import pytest

from app.services import anthropic_client, connector_config_cache
from app.services.anthropic_messages import AnthropicMessages
from app.services.tool_call_sink import ToolCallSink

SCHEMA = {"type": "object", "properties": {"q": {"type": "string"}}}


class FakeStream:
    def __init__(self, parts: list[str], stop: str = "end_turn", content: list | None = None) -> None:
        self.parts, self.stop, self.content = parts, stop, content or []

    async def __aenter__(self):
        return self

    async def __aexit__(self, *exc):
        return False

    @property
    async def text_stream(self):
        for part in self.parts:
            yield part

    async def get_final_message(self):
        return SimpleNamespace(stop_reason=self.stop, content=self.content)


class FakeModels:
    def __init__(self, fail: Exception | None = None) -> None:
        self.fail = fail

    def list(self, limit: int = 100):
        fail = self.fail

        class Page:
            def __aiter__(self):
                return self._gen()

            async def _gen(self):
                if fail:
                    raise fail
                yield SimpleNamespace(id="claude-opus-5-5", display_name="Claude Opus 5.5", max_input_tokens=1000000)
                yield SimpleNamespace(id="claude-haiku-5-5", display_name="Claude Haiku 5.5", max_input_tokens=200000)

            def __await__(self):
                async def page():
                    if fail:
                        raise fail
                    return self

                return page().__await__()

        return Page()


class FakeClient:
    last: dict = {}

    def __init__(self, stream: FakeStream | None = None, fail: Exception | None = None) -> None:
        self.models = FakeModels(fail)
        self.messages = SimpleNamespace(stream=self._stream)
        self._stream_value = stream or FakeStream(["Hel", "lo"])

    def _stream(self, **request):
        FakeClient.last = request
        return self._stream_value


@pytest.fixture
def ready(monkeypatch):
    monkeypatch.setattr(connector_config_cache, "is_ready", lambda cid: cid == "anthropic")
    monkeypatch.setattr(connector_config_cache, "get_config", lambda cid: {"api_key": "sk-ant-x"})


def _use(monkeypatch, client: FakeClient) -> None:
    monkeypatch.setattr(anthropic_client, "_client", lambda config, timeout=None: client)


@pytest.mark.asyncio
async def test_chat_splits_the_system_prompt_and_streams(ready, monkeypatch):
    _use(monkeypatch, FakeClient())
    messages = [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "Hi"}]
    assert (
        await anthropic_client.chat_once("claude-opus-5-5", messages, {"num_predict": 300, "temperature": 0.2})
        == "Hello"
    )
    assert FakeClient.last == {
        "model": "claude-opus-5-5",
        "messages": [{"role": "user", "content": "Hi"}],
        "max_tokens": 300,
        "system": "Be brief.",
        "cache_control": {"type": "ephemeral"},  # Claude caches only when asked
    }  # no temperature: newer Claude models choose their own
    await anthropic_client.chat_once("claude-opus-5-5", [{"role": "user", "content": "Hi"}], {"num_predict": -1})
    assert FakeClient.last["max_tokens"] == 16000 and "system" not in FakeClient.last


@pytest.mark.asyncio
async def test_models_and_test_connection(ready, monkeypatch):
    _use(monkeypatch, FakeClient())
    models = await anthropic_client.list_models()
    assert [m["name"] for m in models] == ["claude-haiku-5-5", "claude-opus-5-5"]
    assert models[1]["details"]["context_length"] == 1000000 and models[0]["capabilities"] == ["completion", "tools"]
    assert await anthropic_client.test_connection({"api_key": "k"}) == (True, "Connected successfully: 2 models.")
    assert (await anthropic_client.test_connection({"api_key": " "}))[0] is False


@pytest.mark.asyncio
async def test_errors_come_out_plain(ready, monkeypatch):
    request = httpx.Request("GET", "https://api.anthropic.com/v1/models")
    refused = anthropic.AuthenticationError("bad key", response=httpx.Response(401, request=request), body=None)
    _use(monkeypatch, FakeClient(fail=refused))
    ok, message = await anthropic_client.test_connection({"api_key": "k"})
    assert not ok and "refused the API key" in message
    with pytest.raises(anthropic_client.AnthropicError, match="refused the API key"):
        await anthropic_client.list_models()
    _use(monkeypatch, FakeClient(stream=FakeStream(["no"], stop="refusal")))
    with pytest.raises(anthropic_client.AnthropicError, match="declined"):
        await anthropic_client.chat_once("m", [{"role": "user", "content": "x"}])


@pytest.mark.asyncio
async def test_not_ready_until_set_up(monkeypatch):
    monkeypatch.setattr(connector_config_cache, "is_ready", lambda cid: False)
    with pytest.raises(anthropic_client.AnthropicError, match="Connectors page"):
        await anthropic_client.list_models()
    assert await anthropic_client.check_health() == {"anthropic": False}


@pytest.mark.asyncio
async def test_tools_go_out_and_claude_calls_come_back(ready, monkeypatch):
    use = SimpleNamespace(type="tool_use", id="toolu_1", name="docs__search", input={"q": "vault"})
    _use(monkeypatch, FakeClient(FakeStream(["Looking."], "tool_use", [SimpleNamespace(type="text"), use])))
    sink = ToolCallSink()
    tool = {"type": "function", "function": {"name": "docs__search", "description": "Search", "parameters": SCHEMA}}
    text = await anthropic_client.chat_once(
        "claude-opus-5-5", [{"role": "user", "content": "Find"}], {"tools": [tool], "tool_sink": sink}
    )
    assert text == "Looking."
    assert FakeClient.last["tools"] == [{"name": "docs__search", "description": "Search", "input_schema": SCHEMA}]
    assert sink.take() == [
        {"id": "toolu_1", "type": "function", "function": {"name": "docs__search", "arguments": {"q": "vault"}}}
    ]


def test_a_tool_round_in_anthropic_turns():
    messages = [
        {"role": "system", "content": "Be brief."},
        {"role": "user", "content": "Find"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {"id": "toolu_1", "function": {"name": "a", "arguments": '{"q": 1}'}},
                {"id": "call_0.1", "function": {"name": "b", "arguments": {}}},
            ],
        },
        {"role": "tool", "content": "one", "tool_name": "a", "tool_call_id": "toolu_1"},
        {"role": "tool", "content": "", "tool_name": "b", "tool_call_id": "call_0.1"},
    ]
    assert AnthropicMessages.turns(messages) == [
        {"role": "user", "content": "Find"},
        {
            "role": "assistant",
            "content": [  # no empty text block: Anthropic refuses one
                {"type": "tool_use", "id": "toolu_1", "name": "a", "input": {"q": 1}},
                {"type": "tool_use", "id": "call_0_1", "name": "b", "input": {}},
            ],
        },
        {
            "role": "user",
            "content": [  # both results in one turn
                {"type": "tool_result", "tool_use_id": "toolu_1", "content": "one"},
                {"type": "tool_result", "tool_use_id": "call_0_1", "content": "(no output)"},
            ],
        },
    ]
