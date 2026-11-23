"""Soul in pAIring (routers/soul_admin.py, soul_me.py, services/soul_link.py, soul_relay.py), called directly like
tests/test_connectors_router.py, with Soul faked by an httpx MockTransport."""

import json
from types import SimpleNamespace

import httpx
import pytest
from fastapi import HTTPException
from starlette.requests import Request

from app.models import SYSTEM_OWNER_ID, AppSetting
from app.routers import soul_admin, soul_me
from app.schemas.soul import SoulLinkUpdate
from app.services.soul_link import KEY, SoulLink

ID = "a" * 32


class FakeSoul:
    def __init__(self, status: int = 200, answer: dict | None = None, down: bool = False) -> None:
        self.status, self.answer, self.down = status, answer, down
        self.calls: list[httpx.Request] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("refused")
        self.calls.append(request)
        if request.method == "DELETE":
            return httpx.Response(204)
        body = self.answer or {"path": request.url.path, "query": str(request.url.query, "ascii")}
        return httpx.Response(self.status, json=body)


def _request(method: str, path: str, soul: FakeSoul, body: dict | None = None, query: str = "") -> Request:
    payload = json.dumps(body).encode() if body is not None else b""

    async def receive():
        return {"type": "http.request", "body": payload, "more_body": False}

    app = SimpleNamespace(state=SimpleNamespace(soul_transport=httpx.MockTransport(soul.handle)))
    scope = {
        "type": "http",
        "method": method,
        "path": f"/api/soul/{path}",
        "query_string": query.encode(),
        "headers": [(b"content-type", b"application/json")],
        "app": app,
    }
    return Request(scope, receive)


ADMIN = SimpleNamespace(id="u-admin", username="dana", role="admin")
ALICE = SimpleNamespace(id="u-alice", username="alice", role="user")


@pytest.mark.asyncio
async def test_the_token_is_stored_encrypted_and_linked_only_with_both(db):
    assert not await SoulLink(db).linked()
    state = await soul_admin.set_link(SoulLinkUpdate(url="http://soul:8430/", token="tok-123"), db=db, _admin=ADMIN)
    assert (state.url, state.token_set) == ("http://soul:8430", True) and await SoulLink(db).linked()
    row = await db.get(AppSetting, (SYSTEM_OWNER_ID, KEY))
    assert "tok-123" not in json.dumps(row.value)
    await soul_admin.set_link(SoulLinkUpdate(url="http://soul:8430", token=None), db=db, _admin=ADMIN)
    assert (await SoulLink(db).client())._token == "tok-123"


@pytest.mark.asyncio
async def test_admin_calls_carry_the_admin_and_the_list_holds(db):
    await SoulLink(db).save("http://soul:8430", "tok-123")
    soul = FakeSoul()
    answer = await soul_admin.call_soul("runs", _request("GET", "call/runs", soul, query="limit=5"), db=db, user=ADMIN)
    assert answer.status_code == 200 and json.loads(answer.body)["query"] == "limit=5"
    sent = soul.calls[0].headers
    assert (sent["authorization"], sent["x-soul-user"], sent["x-soul-role"]) == ("Bearer tok-123", "u-admin", "admin")
    request = _request("PUT", "call/published/notify", soul, {"title": "N"})
    put = await soul_admin.call_soul("published/notify", request, db=db, user=ADMIN)
    assert put.status_code == 200 and json.loads(soul.calls[1].content) == {"title": "N"}
    refused = [("DELETE", "runs"), ("GET", "workflows/../vault"), ("POST", "vault/destroy"), ("GET", "me/runs")]
    for method, path in refused:
        with pytest.raises(HTTPException) as caught:
            await soul_admin.call_soul(path, _request(method, f"call/{path}", soul), db=db, user=ADMIN)
        assert caught.value.status_code == 404
    assert len(soul.calls) == 2


@pytest.mark.asyncio
async def test_users_only_reach_their_own_me_calls_as_themselves(db):
    await SoulLink(db).save("http://soul:8430", "tok-123")
    soul = FakeSoul()
    answer = await soul_me.call_soul_as_me("automations", _request("GET", "me/automations", soul), db=db, user=ALICE)
    assert answer.status_code == 200 and soul.calls[0].url.path == "/api/me/automations"
    assert (soul.calls[0].headers["x-soul-user"], soul.calls[0].headers["x-soul-role"]) == ("u-alice", "user")
    request = _request("DELETE", f"me/connections/{ID}", soul)
    deleted = await soul_me.call_soul_as_me(f"connections/{ID}", request, db=db, user=ALICE)
    assert deleted.status_code == 204 and deleted.body == b""  # no "null": a 204 has no body
    request = _request("POST", f"me/connections/{ID}/test", soul)
    await soul_me.call_soul_as_me(f"connections/{ID}/test", request, db=db, user=ALICE)
    assert soul.calls[-1].url.path == f"/api/me/connections/{ID}/test"
    request = _request("POST", "me/connectors/slack/test", soul)
    await soul_me.call_soul_as_me("connectors/slack/test", request, db=db, user=ALICE)
    assert soul.calls[-1].url.path == "/api/me/connectors/slack/test"
    refused = [("GET", "../connections"), ("POST", "connections/oauth/finish"), ("GET", "vault"), ("PUT", "runs")]
    for method, path in refused:
        with pytest.raises(HTTPException) as caught:
            await soul_me.call_soul_as_me(path, _request(method, f"me/{path}", soul), db=db, user=ALICE)
        assert caught.value.status_code == 404
    assert len(soul.calls) == 4


@pytest.mark.asyncio
async def test_not_linked_offline_and_a_refused_token_are_clear(db):
    with pytest.raises(HTTPException) as caught:
        await soul_me.soul_health(_request("GET", "me/health", FakeSoul()), db=db, user=ALICE)
    assert caught.value.status_code == 409
    await SoulLink(db).save("http://soul:8430", "tok")
    with pytest.raises(HTTPException) as caught:
        await soul_me.soul_health(_request("GET", "me/health", FakeSoul(down=True)), db=db, user=ALICE)
    assert caught.value.status_code == 502 and "ask an admin" in caught.value.detail
    with pytest.raises(HTTPException) as caught:
        await soul_admin.call_soul("vault", _request("GET", "call/vault", FakeSoul(status=401)), db=db, user=ADMIN)
    assert caught.value.status_code == 409 and "refused" in caught.value.detail  # not 401: no login redirect


@pytest.mark.asyncio
async def test_the_oauth_callback_finishes_as_the_user_and_returns_to_their_page(db, monkeypatch):
    await SoulLink(db).save("http://soul:8430", "tok-123")

    class FakeAuth:
        def __init__(self, *_):
            pass

        async def resolve(self):
            return self

        def require_login(self):
            return ALICE

    monkeypatch.setattr(soul_me, "PageAuth", FakeAuth)
    soul = FakeSoul(answer={"id": ID, "owner_id": "u-alice"})
    done = await soul_me.oauth_callback(_request("GET", "", soul, query="code=c1&state=abc.def"), db=db)
    assert done.headers["location"] == "/automations?oauth=connected#connections"
    sent = soul.calls[0]
    assert sent.url.path == "/api/me/connections/oauth/finish" and sent.headers["x-soul-user"] == "u-alice"
    cancelled = await soul_me.oauth_callback(_request("GET", "", soul, query="error=access_denied"), db=db)
    assert "oauth_error=access_denied" in cancelled.headers["location"] and len(soul.calls) == 1


@pytest.mark.asyncio
async def test_unseal_all_reaches_every_sealed_node(db):
    from app.services.soul_unseal_all import SoulUnsealAll

    await SoulLink(db).save("http://soul-a:8430", "tok-123")
    nodes = [
        {"id": "a", "address": "http://soul-a:8430", "vault_state": "sealed", "online": True},
        {"id": "b", "address": "http://soul-b:8430", "vault_state": "sealed", "online": True},
        {"id": "c", "address": "http://soul-c:8430", "vault_state": "unsealed", "online": True},
        {"id": "d", "address": "http://soul-d:8430", "vault_state": "sealed", "online": False},
    ]
    unsealed: list[str] = []

    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/api/nodes":
            return httpx.Response(200, json=nodes)
        assert request.headers["authorization"] == "Bearer tok-123"
        unsealed.append(request.url.host)
        return httpx.Response(200, json={"state": "unsealed"})

    results = await SoulUnsealAll(db, httpx.MockTransport(handle)).run(ADMIN, {"passphrase": "p"})
    assert unsealed == ["soul-a", "soul-b"] and all(r.ok for r in results)
