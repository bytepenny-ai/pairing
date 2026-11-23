"""MCP tools on the cloud connectors that speak the OpenAI chat API (OpenRouter, Groq, xAI, Gemini, Azure and the rest;
Claude has its own: anthropic_messages.py). The turns go out in OpenAI's shape (assistant `tool_calls`, `tool`
results; llamacpp_messages.OpenAIMessages), text only, and the offered tools as `tools`. Tool calls come back through
openai_compat.OpenAIChatStream. A model that refuses tools gets an error the tool loop recognizes, so it answers
plainly instead (tool_loop_service.ToolLoop.run)."""

import re
from typing import Any

from app.services.llamacpp_messages import OpenAIMessages

NO_TOOLS = "this model doesn't support tools"  # tool_loop_service looks for "support tools"
_REFUSAL_STATUSES = (400, 404, 422)
# "does not support tools", "doesn't support tool calling", "tools are not supported", OpenRouter's "No endpoints
# found that support tool use"; not any error that merely mentions tools.
_REFUSAL = re.compile(
    r"(not|n't|endpoints found that) supports? (tool|function)|(tools?|function calling) (is|are) not supported"
)


class CloudChatTools:
    @staticmethod
    def messages(messages: list[dict[str, Any]]) -> list[dict[str, Any]]:
        """Connectors send text only: attached images are left out."""
        return OpenAIMessages.convert([{k: v for k, v in m.items() if k != "images"} for m in messages])

    @staticmethod
    def add_tools(payload: dict[str, Any], params: dict[str, Any]) -> None:
        if params.get("tools"):
            payload["tools"] = params["tools"]

    @staticmethod
    def refused_tools(payload: dict[str, Any], status: int, detail: str) -> bool:
        """A refusal of the request's tools, not some other bad request: tools were sent and the error names them."""
        return bool(payload.get("tools")) and status in _REFUSAL_STATUSES and bool(_REFUSAL.search(detail.lower()))
