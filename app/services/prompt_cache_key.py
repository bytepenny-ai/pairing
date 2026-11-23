"""A chat's key for a cloud provider's prompt cache. Providers that cache on their own still keep a prefix on one
server only, so the same key on every request of a chat sends them back to it (xAI's x-grok-conv-id, Cloudflare's
x-session-affinity, Azure OpenAI's prompt_cache_key). A hash: pAIring's own ids never leave the server."""

import hashlib


class PromptCacheKey:
    PREFIX = "pairing-"

    @classmethod
    def of(cls, params: dict | None) -> str | None:
        """None for calls outside a chat (titles, tests): nothing to group them by."""
        chat = (params or {}).get("conversation_id")
        if not chat:
            return None
        return cls.PREFIX + hashlib.sha256(str(chat).encode()).hexdigest()[:32]
