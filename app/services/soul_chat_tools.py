"""Soul's published workflows as chat tools, for the user who sent the message (Soul > Workflows > Publish, "chats
can use it"). They join a chat's tools when it uses tools and Soul is linked. Calls run in Soul as that user, so
their personal connections and approvals apply.

A reply knows its user through its message: the reply answers a message, whose sender is the user. When Soul is
linked but not answering, the chat goes on without these tools (and the log says why).
"""

import logging
import time
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message, User
from app.services.mcp_client import McpToolResult
from app.services.mcp_tool_catalog import ExposedTool
from app.services.soul_link import SoulCaller, SoulClient, SoulLink, SoulNotLinkedError

logger = logging.getLogger("llama_chat")
CACHE_SECONDS = 60
CALL_TIMEOUT = 90.0  # Soul waits up to a minute for the workflow to finish
_cache: dict[str, tuple[float, list[dict[str, Any]]]] = {}


class SoulToolConnection:
    """Runs a Soul tool for one user; ExposedTool calls it like an MCP server connection."""

    def __init__(self, client: SoulClient, caller: SoulCaller) -> None:
        self.client = client
        self.caller = caller

    async def call_tool(self, name: str, arguments: dict[str, Any]) -> McpToolResult:
        try:
            response = await self.client.call(
                "POST", "me/tools/call", self.caller, {"name": name, "arguments": arguments}, timeout=CALL_TIMEOUT
            )
            answer = response.json()
        except (httpx.HTTPError, ValueError) as exc:
            return McpToolResult(f"Soul didn't answer ({exc}). Tell the user to try later or ask an admin.", True)
        if response.status_code >= 400:
            return McpToolResult(f"Soul refused: {answer.get('detail', response.status_code)}", True)
        return McpToolResult(answer.get("text", ""), bool(answer.get("is_error")))


class SoulChatTools:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def for_reply(self, params: dict[str, Any]) -> list[ExposedTool]:
        if not params.get("use_tools") or not await SoulLink(self._db).linked():
            return []
        user = await self._user(params.get("request_id"))
        if user is None:
            return []
        caller = await SoulCaller.for_user(self._db, user)
        try:
            client = await SoulLink(self._db).client()
            listed = await self._listed(client, caller)
        except (SoulNotLinkedError, httpx.HTTPError, ValueError) as exc:
            logger.warning("Soul's chat tools are left out of this reply: %s", exc)
            return []
        connection = SoulToolConnection(client, caller)
        return [
            ExposedTool(t["name"], "soul", t["name"], t.get("description", ""), t.get("input_schema") or {}, connection)
            for t in listed
        ]

    async def _listed(self, client: SoulClient, caller: SoulCaller) -> list[dict[str, Any]]:
        cached = _cache.get(caller.user_id)
        if cached and time.monotonic() - cached[0] < CACHE_SECONDS:
            return cached[1]
        response = await client.call("GET", "me/tools", caller)
        response.raise_for_status()
        tools = response.json()
        _cache[caller.user_id] = (time.monotonic(), tools)
        return tools

    async def _user(self, reply_id: str | None) -> User | None:
        """The sender of the message this reply answers."""
        reply = await self._db.get(Message, reply_id) if reply_id else None
        asked = await self._db.get(Message, reply.reply_to_message_id) if reply and reply.reply_to_message_id else None
        return await self._db.get(User, asked.sender_id) if asked and asked.sender_id else None
