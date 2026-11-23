"""pAIring's OpenAI-compatible /v1, for a user's own scripts with a personal API key (user_api_keys.py).

A call runs as that user: only the models their chats may use, their daily limits (usage_limits.py, which counts
these calls too) and their stats. It goes through the engine pAIring uses (Matricxon, llama.cpp or a cloud
connector), so a cluster's routing and load balancing apply. Tools and images aren't supported here yet.
"""

import json
import time
from collections.abc import AsyncIterator
from typing import Any

from fastapi import HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import ApiCall, User, UserApiKey
from app.models._base import new_id
from app.services import inference_client
from app.services.inference_client import InferenceError
from app.services.model_catalog_service import ChatModelCatalogBuilder
from app.services.usage_limits import UsageLimitService

PARAMS = {
    "temperature": "temperature",
    "top_p": "top_p",
    "seed": "seed",
    "max_tokens": "num_predict",
    "max_completion_tokens": "num_predict",
    "presence_penalty": "presence_penalty",
    "frequency_penalty": "frequency_penalty",
}


class OpenAIApi:
    def __init__(self, db: AsyncSession, user: User, key: UserApiKey) -> None:
        self._db = db
        self.user = user
        self.key = key

    async def models(self) -> list[str]:
        try:
            return await ChatModelCatalogBuilder(self._db, self.user).installed_tags()
        except InferenceError as exc:
            raise HTTPException(status_code=503, detail=str(exc)) from exc

    async def prepare(self, body: dict) -> tuple[str, list[dict], dict]:
        model, messages = body.get("model"), body.get("messages")
        if not isinstance(model, str) or not isinstance(messages, list) or not messages:
            raise HTTPException(status_code=400, detail="Give model and messages")
        if body.get("tools"):
            raise HTTPException(status_code=400, detail="Tools aren't supported on this endpoint yet")
        if model not in await self.models():
            raise HTTPException(status_code=404, detail=f"You can't use the model {model!r} (see /v1/models)")
        await UsageLimitService(self._db).check(self.user)  # 429 when over the user's daily limits
        params = {target: body[source] for source, target in PARAMS.items() if body.get(source) is not None}
        params["usage_events"] = True
        return model, [self._message(m) for m in messages], params

    async def complete(self, body: dict) -> dict:
        model, messages, params = await self.prepare(body)
        text, usage = [], {}
        try:
            async for chunk in inference_client.chat_stream(model, messages, params):
                if isinstance(chunk, str):
                    text.append(chunk)
                elif "usage" in chunk:
                    usage = chunk["usage"]
        except InferenceError as exc:
            await self._record(model, {}, ok=False)
            raise HTTPException(status_code=502, detail=str(exc)) from exc
        await self._record(model, usage, ok=True)
        prompt, output = int(usage.get("prompt_tokens") or 0), int(usage.get("output_tokens") or 0)
        return {
            "id": f"chatcmpl-{new_id()}",
            "object": "chat.completion",
            "created": int(time.time()),
            "model": model,
            "choices": [
                {"index": 0, "message": {"role": "assistant", "content": "".join(text)}, "finish_reason": "stop"}
            ],
            "usage": {"prompt_tokens": prompt, "completion_tokens": output, "total_tokens": prompt + output},
        }

    async def stream(self, model: str, messages: list[dict], params: dict) -> AsyncIterator[bytes]:
        """Server-sent events in OpenAI's chunk format. Call prepare first (it raises before streaming starts)."""
        call_id, created, usage, ok = f"chatcmpl-{new_id()}", int(time.time()), {}, True

        def event(delta: dict, finish: str | None = None) -> bytes:
            chunk = {
                "id": call_id,
                "object": "chat.completion.chunk",
                "created": created,
                "model": model,
                "choices": [{"index": 0, "delta": delta, "finish_reason": finish}],
            }
            return f"data: {json.dumps(chunk, ensure_ascii=False)}\n\n".encode()

        try:
            yield event({"role": "assistant"})
            async for chunk in inference_client.chat_stream(model, messages, params):
                if isinstance(chunk, str):
                    yield event({"content": chunk})
                elif "usage" in chunk:
                    usage = chunk["usage"]
            yield event({}, "stop")
        except InferenceError as exc:
            ok = False
            yield f"data: {json.dumps({'error': {'message': str(exc)}})}\n\n".encode()
        finally:
            async with AsyncSession(self._db.bind) as db:  # a new session: the request's may be closed by now
                await self._record(model, usage, ok, db)
        yield b"data: [DONE]\n\n"

    async def _record(self, model: str, usage: dict, ok: bool, db: AsyncSession | None = None) -> None:
        db = db or self._db
        db.add(
            ApiCall(
                user_id=self.user.id,
                key_id=self.key.id,
                model=model,
                ok=ok,
                prompt_tokens=int(usage.get("prompt_tokens") or 0),
                output_tokens=int(usage.get("output_tokens") or 0),
            )
        )
        await db.commit()

    @staticmethod
    def _message(message: Any) -> dict:
        if not isinstance(message, dict) or message.get("role") not in ("system", "user", "assistant"):
            raise HTTPException(status_code=400, detail="Each message needs a role: system, user or assistant")
        content = message.get("content") or ""
        if isinstance(content, list):  # OpenAI content parts: the text ones only
            content = "".join(
                part.get("text", "") for part in content if isinstance(part, dict) and part.get("type") == "text"
            )
        return {"role": message["role"], "content": str(content)}
