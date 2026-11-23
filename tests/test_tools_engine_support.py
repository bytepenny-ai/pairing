"""Tools only where the active engine can pass them to the model (EngineCapabilities.tools): every engine does now,
local ones and the cloud connectors; one without would hide the chat's Tools button and never start the tool loop."""

from dataclasses import replace
from types import SimpleNamespace

import pytest

from app.routers import mcp_tools
from app.services import engine_service, tool_loop_service
from app.services.engines.registry import registry


@pytest.fixture(autouse=True)
def reset_engine():
    engine_service._cached_engine = engine_service.DEFAULT_ENGINE
    yield
    engine_service._cached_engine = engine_service.DEFAULT_ENGINE


def test_every_engine_passes_tools():
    assert all(engine.capabilities.tools for engine in registry.all())


@pytest.fixture
def no_tools_engine(monkeypatch):
    """Cloudflare as if it couldn't pass tools: the case an engine without tool support stands for."""
    engine = registry.get("cloudflare")
    monkeypatch.setattr(type(engine), "capabilities", replace(engine.capabilities, tools=False))
    engine_service._cached_engine = "cloudflare"


@pytest.mark.asyncio
async def test_chat_tools_are_off_on_an_engine_without_tools(db, no_tools_engine):
    conversation = SimpleNamespace(params={})
    assert (await mcp_tools._chat_tools(db, conversation)).enabled is False
    engine_service._cached_engine = "matricxon"
    assert (await mcp_tools._chat_tools(db, conversation)).enabled is True


@pytest.mark.asyncio
async def test_the_tool_loop_does_not_start_on_an_engine_without_tools(db, no_tools_engine):
    params = {"use_tools": True, "conversation_id": "c1"}
    assert await tool_loop_service.tool_stream_or_none(db, "@cf/m", [], params) is None


@pytest.mark.asyncio
@pytest.mark.real_tool_check
async def test_a_cloud_model_is_offered_tools_though_its_list_doesnt_say(monkeypatch):
    async def listed(model):
        return ["completion"]  # what a cloud model list gives

    monkeypatch.setattr(tool_loop_service.model_capabilities, "of", listed)
    monkeypatch.setattr(registry, "active", lambda: registry.get("groq"))
    assert await tool_loop_service.model_can_use_tools("llama-4") is True
    monkeypatch.setattr(registry, "active", lambda: registry.get("matricxon"))  # a local engine's list is trusted
    assert await tool_loop_service.model_can_use_tools("gemma") is False


def test_only_the_local_engines_send_images():
    vision = {engine.name for engine in registry.all() if engine.capabilities.vision}
    assert vision == {"llamacpp", "matricxon"}
