"""services/soul_chat_tools.py and the Automations page: Soul's tools join a reply for the user who asked, only when
Soul is linked, and a Soul that's down leaves the chat working."""

import json

import httpx
import pytest

from app.models import Conversation, Message
from app.routers import pages
from app.services import soul_chat_tools
from app.services.soul_chat_tools import SoulChatTools
from app.services.soul_link import SoulClient, SoulLink
from tests.test_settings_pages import _request

TOOL = {"name": "soul_notify", "description": "Notify. Says something", "input_schema": {"type": "object"}}


class FakeSoul:
    def __init__(self, down: bool = False) -> None:
        self.down = down
        self.calls: list[httpx.Request] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        if self.down:
            raise httpx.ConnectError("refused")
        self.calls.append(request)
        if request.url.path == "/api/me/tools":
            return httpx.Response(200, json=[TOOL])
        return httpx.Response(200, json={"text": '{"ts": "1.1"}', "is_error": False})


async def _reply_for(db, user) -> str:
    chat = Conversation(owner_id=user.id, title="t")
    db.add(chat)
    await db.flush()
    asked = Message(conversation_id=chat.id, role="user", content="notify ops", sender_id=user.id)
    db.add(asked)
    await db.flush()
    reply = Message(conversation_id=chat.id, role="assistant", content="", reply_to_message_id=asked.id)
    db.add(reply)
    await db.commit()
    return reply.id


@pytest.fixture(autouse=True)
def _fresh_cache():
    soul_chat_tools._cache.clear()


def _fake(monkeypatch, soul: FakeSoul) -> None:
    async def client(self, transport=None):
        return SoulClient("http://soul:8430", "tok", httpx.MockTransport(soul.handle))

    monkeypatch.setattr(SoulLink, "client", client)


@pytest.mark.asyncio
async def test_tools_come_only_with_tools_on_and_soul_linked(db, user, monkeypatch):
    soul = FakeSoul()
    _fake(monkeypatch, soul)
    reply_id = await _reply_for(db, user)
    assert await SoulChatTools(db).for_reply({"use_tools": True, "request_id": reply_id}) == []  # not linked
    await SoulLink(db).save("http://soul:8430", "tok")
    assert await SoulChatTools(db).for_reply({"use_tools": False, "request_id": reply_id}) == []
    tools = await SoulChatTools(db).for_reply({"use_tools": True, "request_id": reply_id})
    assert [t.name for t in tools] == ["soul_notify"] and soul.calls[0].headers["x-soul-user"] == user.id
    result = await tools[0].call({"text": "hi"})
    assert not result.is_error and json.loads(soul.calls[-1].content) == {
        "name": "soul_notify",
        "arguments": {"text": "hi"},
    }
    assert soul.calls[-1].headers["x-soul-user"] == user.id


@pytest.mark.asyncio
async def test_a_soul_that_is_down_leaves_the_chat_without_its_tools(db, user, monkeypatch):
    _fake(monkeypatch, FakeSoul(down=True))
    await SoulLink(db).save("http://soul:8430", "tok")
    reply_id = await _reply_for(db, user)
    assert await SoulChatTools(db).for_reply({"use_tools": True, "request_id": reply_id}) == []


@pytest.mark.asyncio
async def test_automations_show_only_once_soul_is_linked(db, user):
    chat = (await pages.chat_page(_request(user.id), db=db)).body.decode()
    assert 'href="/automations"' not in chat
    assert (await pages.automations_page(_request(user.id), db=db)).status_code == 303
    await SoulLink(db).save("http://soul:8430", "tok")
    chat = (await pages.chat_page(_request(user.id), db=db)).body.decode()
    assert 'href="/automations"' in chat
    page = (await pages.automations_page(_request(user.id), db=db)).body.decode()
    assert "The Soul engine isn't working right now" in page  # the notice, shown by the page when Soul is down
