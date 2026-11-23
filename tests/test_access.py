"""Personal API keys and /v1 (user_api_keys.py, openai_api.py, routers/openai_v1.py), user groups (user_groups.py) and
what Soul is told about a user (soul_link.SoulCaller). The engine is faked: no model runs."""

import json

import pytest
from starlette.requests import Request

from app.models import ApiCall, User
from app.routers import openai_v1
from app.schemas.user import UserCreate
from app.services import inference_client
from app.services.auth_service import hash_password
from app.services.model_catalog_service import ChatModelCatalogBuilder
from app.services.soul_link import SoulCaller
from app.services.usage_limits import UsageLimitService
from app.services.user_api_keys import UserApiKeys
from app.services.user_groups import UserGroups


def _post(body: dict) -> Request:
    payload = json.dumps(body).encode()

    async def receive():
        return {"type": "http.request", "body": payload, "more_body": False}

    return Request({"type": "http", "method": "POST", "path": "/v1/chat/completions", "headers": []}, receive)


@pytest.fixture
def engine(monkeypatch):
    seen: list[dict] = []

    async def chat_stream(model, messages, params):
        seen.append({"model": model, "messages": messages, "params": params})
        yield "Hel"
        yield "lo"
        yield {"usage": {"prompt_tokens": 7, "output_tokens": 2}}

    async def installed_tags(self):
        return ["qwen3:8b"]

    monkeypatch.setattr(inference_client, "chat_stream", chat_stream)
    monkeypatch.setattr(ChatModelCatalogBuilder, "installed_tags", installed_tags)
    return seen


@pytest.mark.asyncio
async def test_keys_are_hashed_shown_once_and_only_their_owner_deletes_them(db, user):
    keys = UserApiKeys(db)
    key, raw = await keys.generate(user, "laptop")
    assert raw.startswith("pk-") and raw not in key.key_hash and key.prefix == raw[:10]
    found_user, found_key = await keys.authenticate(raw)
    assert found_user.id == user.id and found_key.id == key.id and found_key.last_used_at is not None
    assert await keys.authenticate("pk-wrong") is None
    other = User(username="bob", password_hash=hash_password("bob-pw"), role="user")
    db.add(other)
    await db.commit()
    assert not await keys.revoke(other, key.id)
    assert await keys.revoke(user, key.id) and await keys.authenticate(raw) is None


@pytest.mark.asyncio
async def test_v1_answers_as_the_user_and_counts_in_their_limits(db, user, engine):
    _, raw = await UserApiKeys(db).generate(user, "script")
    auth = f"Bearer {raw}"
    models = await openai_v1.models(db=db, authorization=auth)
    assert [m["id"] for m in models["data"]] == ["qwen3:8b"]
    body = {
        "model": "qwen3:8b",
        "messages": [{"role": "user", "content": [{"type": "text", "text": "Hi"}]}],
        "max_tokens": 50,
    }
    answer = json.loads((await openai_v1.chat_completions(_post(body), db=db, authorization=auth)).body)
    assert answer["choices"][0]["message"]["content"] == "Hello" and answer["usage"]["total_tokens"] == 9
    assert engine[0]["messages"] == [{"role": "user", "content": "Hi"}] and engine[0]["params"]["num_predict"] == 50
    assert await UsageLimitService(db).used(user.id) == (1, 2)
    assert (await db.get(ApiCall, (await db.execute(ApiCall.__table__.select())).first().id)).model == "qwen3:8b"
    other_model = await openai_v1.chat_completions(_post({**body, "model": "gpt-9"}), db=db, authorization=auth)
    assert other_model.status_code == 404
    no_key = await openai_v1.chat_completions(_post(body), db=db, authorization="Bearer nope")
    assert no_key.status_code == 401 and "error" in json.loads(no_key.body)


@pytest.mark.asyncio
async def test_v1_streams_openai_chunks(db, user, engine):
    _, raw = await UserApiKeys(db).generate(user, "script")
    body = {"model": "qwen3:8b", "messages": [{"role": "user", "content": "Hi"}], "stream": True}
    response = await openai_v1.chat_completions(_post(body), db=db, authorization=f"Bearer {raw}")
    text = b"".join([chunk async for chunk in response.body_iterator]).decode()
    contents = [
        json.loads(line[6:])["choices"][0]["delta"].get("content")
        for line in text.splitlines()
        if line.startswith("data: {")
    ]
    assert "".join(c for c in contents if c) == "Hello" and text.rstrip().endswith("data: [DONE]")


@pytest.mark.asyncio
async def test_groups_and_what_soul_is_told(db, user):
    groups = UserGroups(db)
    finance = await groups.create("Finance")
    with pytest.raises(ValueError):
        await groups.create("Finance")
    await groups.update(finance.id, "Finance", "Money people", [user.id, "not-a-user"])
    assert [(g.name, members) for g, members in await groups.all()] == [("Finance", [user.id])]
    caller = await SoulCaller.for_user(db, user)
    assert (caller.role, caller.groups) == ("user", (finance.id,))
    user.role = "builder"
    assert (await SoulCaller.for_user(db, user)).role == "builder"
    assert UserCreate(username="ben", password="password-123", role="builder").role == "builder"
    assert await groups.delete(finance.id) and await groups.ids_of(user.id) == []


def test_key_routes_dont_hide_behind_the_public_profile_route():
    """GET /api/account/{user_id} (routers/account.py) would catch /api/account/api-keys: the keys live elsewhere."""
    from app.routers import access_admin

    paths = {route.path for route in access_admin.router.routes}
    assert "/api/api-keys" in paths and not any(p.startswith("/api/account/") for p in paths)
