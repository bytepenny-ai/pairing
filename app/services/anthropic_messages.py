"""pAIring's chat turns and tools in Anthropic's shapes, and Claude's tool calls back (anthropic_client.py).

pAIring keeps turns OpenAI-style (tool_loop_service.py): an assistant turn may carry `tool_calls`, and each result
is a `tool` turn. Anthropic wants `tool_use` blocks in the assistant turn and `tool_result` blocks in the next user
turn, and tools as {name, description, input_schema}."""

import json
import re
from typing import Any

_ID = re.compile(r"[^A-Za-z0-9_-]")


class AnthropicMessages:
    @staticmethod
    def system(messages: list[dict]) -> str:
        return "\n\n".join(m.get("content") or "" for m in messages if m["role"] == "system")

    @classmethod
    def turns(cls, messages: list[dict]) -> list[dict]:
        turns: list[dict] = []
        for message in messages:
            role = message["role"]
            if role == "assistant" and message.get("tool_calls"):
                turns.append({"role": "assistant", "content": cls._with_calls(message)})
            elif role == "tool":
                result = {
                    "type": "tool_result",
                    "tool_use_id": cls._id(message.get("tool_call_id")),
                    "content": message.get("content") or "(no output)",
                }
                last = turns[-1] if turns else None
                if last and last["role"] == "user" and isinstance(last["content"], list):
                    last["content"].append(result)  # one user turn holds every result of a round
                else:
                    turns.append({"role": "user", "content": [result]})
            elif role in ("user", "assistant"):
                turns.append({"role": role, "content": message.get("content") or ""})
        return turns

    @staticmethod
    def tools(definitions: list[dict]) -> list[dict]:
        tools = []
        for definition in definitions:
            function = definition.get("function") or definition
            tools.append(
                {
                    "name": function["name"],
                    "description": function.get("description") or "",
                    "input_schema": function.get("parameters") or {"type": "object", "properties": {}},
                }
            )
        return tools

    @staticmethod
    def calls(content: list[Any]) -> list[dict]:
        """Claude's tool_use blocks as pAIring's tool calls (arguments as a dict, as Matricxon sends them)."""
        return [
            {"id": block.id, "type": "function", "function": {"name": block.name, "arguments": block.input or {}}}
            for block in content
            if getattr(block, "type", "") == "tool_use"
        ]

    @classmethod
    def _with_calls(cls, message: dict) -> list[dict]:
        blocks: list[dict] = []
        if (message.get("content") or "").strip():
            blocks.append({"type": "text", "text": message["content"]})  # Anthropic refuses empty text blocks
        for call in message["tool_calls"]:
            function = call.get("function") or {}
            blocks.append(
                {
                    "type": "tool_use",
                    "id": cls._id(call.get("id")),
                    "name": function.get("name", ""),
                    "input": cls._arguments(function.get("arguments")),
                }
            )
        return blocks

    @staticmethod
    def _id(raw: Any) -> str:
        """Anthropic's ids allow letters, digits, _ and -; ids made elsewhere (call_0_1) already fit."""
        return _ID.sub("_", str(raw or "call")) or "call"

    @staticmethod
    def _arguments(raw: Any) -> dict:
        if isinstance(raw, dict):
            return raw
        try:
            parsed = json.loads(raw) if isinstance(raw, str) and raw else {}
        except ValueError:
            return {}
        return parsed if isinstance(parsed, dict) else {}
