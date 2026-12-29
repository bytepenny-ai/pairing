"""The helper's engine (services/soul_helper_engine.py): with an AI route chosen, its model calls go through Soul's
AI gateway (POST helper/chat), not pAIring's own engine; an unknown route can't be chosen."""

import json

import httpx
import pytest

from app.services import soul_helper
from app.services.soul_helper import SoulHelper
from app.services.soul_helper_engine import SoulHelperEngine
from app.services.soul_link import SoulLink
from tests.test_soul_helper import CALLER, DRAFT, FakeSoul, linked  # noqa: F401 (the fixture)


class GatewaySoul(FakeSoul):
    def __init__(self) -> None:
        super().__init__()
        self.chats: list[dict] = []
        self.answers = [
            '{"connectors": ["slack"]}',
            json.dumps({"summary": "Alerts", "workflow": {"name": "a", "definition": DRAFT}}),
        ]

    def handle(self, request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("helper/chat"):
            self.chats.append(json.loads(request.content))
            return httpx.Response(200, json={"text": self.answers.pop(0), "route": "fast"})
        if request.url.path.endswith("helper/check"):
            return httpx.Response(200, json={"problems": []})
        return super().handle(request)


async def _no_engine(*args, **kwargs):
    raise AssertionError("pAIring's engine must not be asked")


@pytest.mark.asyncio
async def test_a_chosen_route_answers_through_souls_gateway(linked, monkeypatch):  # noqa: F811
    soul = GatewaySoul()
    monkeypatch.setattr(soul_helper, "chat_once", _no_engine)
    await SoulHelperEngine(linked).set_route("fast")
    answer = await SoulHelper(linked, CALLER, httpx.MockTransport(soul.handle)).answer("read slack and alert")
    assert answer["model"] == "fast (AI gateway)" and answer["workflow"]["definition"] == DRAFT
    assert [c["route"] for c in soul.chats] == ["fast", "fast"]  # picking connectors, then the draft


@pytest.mark.asyncio
async def test_only_a_real_route_can_be_chosen_and_none_goes_back_to_pairing(linked):  # noqa: F811
    engine = SoulHelperEngine(linked)
    client = await SoulLink(linked).client(httpx.MockTransport(FakeSoul().handle))
    with pytest.raises(ValueError, match="no AI route named 'nope'"):
        await engine.choose("nope", client, CALLER)
    await engine.choose("fast", client, CALLER)
    assert await engine.route() == "fast"
    await engine.choose(None, client, CALLER)
    assert await engine.route() is None


@pytest.mark.asyncio
async def test_a_route_renamed_in_soul_keeps_answering_the_helper(linked):  # noqa: F811
    engine = SoulHelperEngine(linked)
    await engine.set_route("fast")
    await engine.renamed("other", "x")
    assert await engine.route() == "fast"
    await engine.renamed("fast", "quick")
    assert await engine.route() == "quick"
