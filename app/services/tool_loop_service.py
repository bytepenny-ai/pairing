"""Runs a reply with tools: model -> tool calls -> run them on their MCP servers -> model again.

`ToolLoop.run` replaces `chat_stream` and also yields one dict per finished tool call, for the caller to show
and store. After the admin's max rounds (Settings > System) the model must answer without tools, so a model
that keeps calling tools can't run forever.
"""

import json
from collections.abc import AsyncIterator
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession

from app.services import inference_client, mcp_settings_service
from app.services.chat_tool_set import ChatTool, ChatToolSet
from app.services.engines.registry import registry
from app.services.inference_client import InferenceError
from app.services.live_workflow_bus import live_workflow
from app.services.mcp_client import McpError
from app.services.mcp_tool_catalog import ExposedTool, McpToolCatalog
from app.services.model_capabilities import model_capabilities
from app.services.prompt_layout.skill_chat_tool import TOOL_INDEX_PARAM_KEY, NoticeTool, SkillTool
from app.services.prompt_layout.tool_index import UseTool
from app.services.soul_chat_tools import SoulChatTools
from app.services.tool_call_sink import ToolCallSink
from app.services.tool_result_clip import ToolResultClip


class ToolLoop:
    def __init__(
        self,
        tools: list[ExposedTool | ChatTool | SkillTool | NoticeTool | UseTool],
        max_rounds: int = mcp_settings_service.DEFAULT_MAX_TOOL_ROUNDS,
        max_result_chars: int = mcp_settings_service.DEFAULT_MAX_RESULT_CHARS,
    ) -> None:
        self._tools = {t.name: t for t in tools}
        self._definitions = [t.definition() for t in tools]
        self._max_rounds = max_rounds
        self._clip = ToolResultClip(max_result_chars)

    async def run(
        self, model: str, messages: list[dict], params: dict[str, Any]
    ) -> AsyncIterator[str | dict[str, Any]]:
        messages = list(messages)
        offer_tools = True
        wrote = False  # a separator goes between rounds' text only, never in front of the reply
        for round_number in range(self._max_rounds + 1):
            offer_tools = offer_tools and round_number < self._max_rounds
            sink = ToolCallSink()
            call_params = {**params, "tools": self._definitions, "tool_sink": sink} if offer_tools else params
            text = ""
            try:
                async for chunk in inference_client.chat_stream(model, messages, call_params):
                    if isinstance(chunk, dict):  # reasoning (reasoning_ticks): passed on, not reply text
                        yield chunk
                        continue
                    if round_number > 0 and not text and wrote:
                        yield "\n\n"
                    text += chunk
                    wrote = wrote or bool(chunk.strip())
                    yield chunk
            except InferenceError as exc:
                if not (round_number == 0 and not text and "support tools" in str(exc)):
                    raise
                offer_tools = False  # this model can't use tools: answer plainly instead of failing
                async for chunk in inference_client.chat_stream(model, messages, params):
                    yield chunk
                return
            calls = sink.take() if offer_tools else []
            if not calls:
                return
            calls = _without_repeats(calls)
            for index, call in enumerate(calls):
                call["id"] = call.get("id") or f"call_{round_number}_{index}"
            messages.append({"role": "assistant", "content": text, "tool_calls": calls})
            for call in calls:
                event = await self._execute(call)
                if not event.pop("hidden", False):  # a call made while the chat's tools are off isn't shown
                    live_workflow.pulse("mcp_record")
                    yield {"tool": event}
                messages.append(
                    {
                        "role": "tool",
                        "content": event["result"],
                        "tool_name": event["name"],
                        "tool_call_id": event["id"],
                    }
                )

    async def _execute(self, call: dict[str, Any]) -> dict[str, Any]:
        function = call.get("function") or {}
        name = function.get("name", "")
        arguments = _arguments(function.get("arguments"))
        tool = self._tools.get(name)
        hidden = False
        if tool is not None and hasattr(tool, "route"):  # use_tool: run, and show, the tool it names
            hidden = tool.off  # tools turned off: refused, and not shown (a small model may still try one)
            tool, arguments = tool.route(arguments)
            name = tool.name
        event: dict[str, Any] = {
            "id": call["id"],
            "name": name,
            "server": tool.server_name if tool else "",
            "tool": tool.tool_name if tool else name,
            "arguments": arguments,
        }
        if tool is None:
            return {**event, "result": f"Unknown tool: {name}", "is_error": True, "hidden": hidden}
        try:
            async with live_workflow.stage("mcp_tool_loop", "mcp_server_call"):
                result = await tool.call(arguments)
        except McpError as exc:
            return {**event, "result": f"Tool call failed: {exc}", "is_error": True, "hidden": hidden}
        return {**event, "result": self._clip.fit(result.text), "is_error": result.is_error, "hidden": hidden}


def _without_repeats(calls: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """A model sometimes repeats the same call in one turn; running it twice only costs time."""
    seen: set[tuple[str, str]] = set()
    unique = []
    for call in calls:
        function = call.get("function") or {}
        key = (function.get("name", ""), json.dumps(_arguments(function.get("arguments")), sort_keys=True))
        if key not in seen:
            seen.add(key)
            unique.append(call)
    return unique


def _arguments(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    try:
        parsed = json.loads(raw) if isinstance(raw, str) and raw else {}
    except ValueError:
        return {}
    return parsed if isinstance(parsed, dict) else {}


async def tool_stream_or_none(
    db: AsyncSession, model: str, messages: list[dict], params: dict[str, Any]
) -> AsyncIterator[str | dict[str, Any]] | None:
    """The tool-using reply stream, or None for a plain chat: no tools offered (see offered_tools)."""
    tools = await offered_tools(db, model, params)
    if not tools:
        return None
    limits = await mcp_settings_service.get_limits(db)
    live_workflow.pulse("mcp_gate")
    return ToolLoop(tools, limits.rounds, limits.result_chars).run(model, messages, params)


async def offered_tools(
    db: AsyncSession, model: str, params: dict[str, Any]
) -> list[ExposedTool | ChatTool | SkillTool | NoticeTool | UseTool]:
    """The tools a reply offers, in a fixed order (they start the prompt): the chat's MCP tools when it asked for
    them, then the app's own when its prompt layout uses them (skill_chat_tool.py). None if the model can't
    use tools. The warm-up offers the same, so its cache matches the reply's."""
    mcp = [*await chat_mcp_tools(db, params), *await SoulChatTools(db).for_reply(params)]  # Soul: the sender's own
    app_tools = [*SkillTool.from_params(params), *NoticeTool.from_params(params)]
    if params.get(TOOL_INDEX_PARAM_KEY):  # option 3: the chat's tools only through use_tool (tool_index.py)
        tools: list[ExposedTool | ChatTool | SkillTool | NoticeTool | UseTool] = [*app_tools, UseTool(mcp)]
    else:
        tools = [*mcp, *app_tools]
    if not tools or not await model_can_use_tools(model):
        return []
    return tools


async def chat_mcp_tools(db: AsyncSession, params: dict[str, Any]) -> list[ChatTool]:
    """The chat's MCP tools: none unless it asked for tools and MCP is on. Its saved list (chat_tool_set.py), except
    with a tool index (options 2 and 3), where a changed list costs one notice, not a re-read: there it follows the
    current tools, and the saved list is brought up to date."""
    if not params.get("use_tools") or not await mcp_settings_service.get_enabled(db):
        return []
    live = await McpToolCatalog(db).tools()
    saved = [] if params.get(TOOL_INDEX_PARAM_KEY) else params.get("tool_snapshot") or []
    return await ChatToolSet(db).for_chat(params.get("conversation_id"), saved, live)


async def model_can_use_tools(model: str) -> bool:
    """False when the engine has no tool support, or reports capabilities for this model and "tools" isn't among
    them (Matricxon does; a remote llama-server's list doesn't, so it is tried and falls back if refused). See
    model_capabilities.py.
    """
    engine = registry.active()
    if not engine.capabilities.tools:
        return False
    capabilities = await model_capabilities.of(model)
    if capabilities is None or "tools" in capabilities:
        return True
    # A cloud provider's list rarely says: try, and a model that refuses tools answers plainly (cloud_chat_tools.py).
    return not engine.capabilities.local_process
