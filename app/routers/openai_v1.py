"""pAIring's OpenAI-compatible /v1 (services/openai_api.py), for scripts with a personal API key
(Authorization: Bearer pk-...). Errors come back in OpenAI's shape, so OpenAI SDKs show them as usual."""

from fastapi import APIRouter, Depends, Header, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.services.openai_api import OpenAIApi
from app.services.user_api_keys import UserApiKeys

router = APIRouter(prefix="/v1", tags=["openai"])


def _error(status: int, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"message": message, "type": "pairing", "code": status}})


async def _api(db: AsyncSession, authorization: str) -> OpenAIApi:
    found = await UserApiKeys(db).authenticate(authorization.removeprefix("Bearer ").strip())
    if found is None:
        raise HTTPException(status_code=401, detail="A valid personal API key is needed (Settings > Account)")
    return OpenAIApi(db, *found)


@router.get("/models", response_class=JSONResponse)
async def models(db: AsyncSession = Depends(get_db), authorization: str = Header("")):
    try:
        names = await (await _api(db, authorization)).models()
    except HTTPException as exc:
        return _error(exc.status_code, str(exc.detail))
    return {"object": "list", "data": [{"id": n, "object": "model", "owned_by": "pairing"} for n in names]}


@router.post("/chat/completions", response_class=JSONResponse)
async def chat_completions(request: Request, db: AsyncSession = Depends(get_db), authorization: str = Header("")):
    try:
        api = await _api(db, authorization)
        body = await request.json()
        if body.get("stream"):
            model, messages, params = await api.prepare(body)
            return StreamingResponse(api.stream(model, messages, params), media_type="text/event-stream")
        return JSONResponse(await api.complete(body))
    except HTTPException as exc:
        return _error(exc.status_code, str(exc.detail))
    except ValueError:
        return _error(400, "The body must be JSON")
