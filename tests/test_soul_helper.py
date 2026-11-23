"""The Soul helper (services/soul_helper.py): picks connectors, writes a draft with Soul's live catalog, accounts and
the closest recipes, and fixes what Soul's check finds. Soul and the model are faked."""

import json

import httpx
import pytest

from app.services import soul_helper
from app.services.soul_helper import SoulHelper
from app.services.soul_helper_context import SoulHelperContext
from app.services.soul_link import SoulCaller, SoulLink

SLACK = {
    "connector": "slack",
    "title": "Slack",
    "description": "Messages.",
    "auth": "bearer",
    "actions": [
        {
            "key": "slack.read_messages",
            "title": "Read",
            "returns": "list",
            "item_fields": {"text": "the message", "user": "sender", "from": "object: name"},
            "params": {"channel": {"type": "string", "required": True}},
        },
        {
            "key": "slack.post_message",
            "title": "Send",
            "params": {"channel": {"required": True}, "text": {"required": True}},
        },
    ],
}
RECIPES = [
    {"title": "Read a Slack channel and alert", "text": "slack read_messages for_each when contains"},
    {"title": "Issue an invoice in Morning", "text": "morning create_document"},
]
DRAFT = {"steps": [{"id": "read", "use": "slack.read_messages", "connection": "c-slack", "with": {"channel": "C1"}}]}


class FakeSoul:
    def __init__(self) -> None:
        self.checks: list[dict] = []

    def handle(self, request: httpx.Request) -> httpx.Response:
        path = request.url.path.removeprefix("/api/")
        if path == "helper/check":
            self.checks.append(json.loads(request.content))
            first = len(self.checks) == 1
            return httpx.Response(
                200, json={"problems": ["Step 1 (read): slack.read_messages has no field colour"] if first else []}
            )
        answers = {
            "connectors": [SLACK],
            "connections": [{"id": "c-slack", "name": "Team", "connector": "slack"}],
            "gateway/routes": [{"name": "fast"}],
            "helper/knowledge": {"guide": "GUIDE TEXT", "recipes": RECIPES},
        }
        return httpx.Response(200, json=answers[path])


class FakeModel:
    def __init__(self, answers: list[str]) -> None:
        self.answers, self.prompts = answers, []

    async def __call__(self, model, messages, params=None):
        self.prompts.append(list(messages))
        return self.answers.pop(0)


@pytest.fixture
async def linked(db, monkeypatch):
    await SoulLink(db).save("http://soul:8430", "tok")
    monkeypatch.setattr(soul_helper, "list_models", _models)
    monkeypatch.setattr(SoulHelperContext, "_by_meaning", _no_embeddings)
    return db


async def _models():
    return [{"name": "qwen", "capabilities": ["completion"]}, {"name": "embed", "capabilities": ["embedding"]}]


async def _no_embeddings(self, request):
    return None


CALLER = SoulCaller("u-admin", "dana", "admin")


@pytest.mark.asyncio
async def test_a_draft_is_checked_by_soul_and_fixed(linked, monkeypatch):
    soul = FakeSoul()
    bad = {
        "summary": "Alerts",
        "plan": ["Connect Slack"],
        "workflow": {"name": "alerts", "definition": {"steps": [{**DRAFT["steps"][0], "with": {"colour": 1}}]}},
    }
    good = {
        "summary": "Alerts",
        "plan": ["Connect Slack", "Save"],
        "workflow": {"name": "alerts", "definition": DRAFT},
        "trigger": {"kind": "schedule", "config": {"cron": "*/15 * * * *"}},
    }
    model = FakeModel(
        ['{"connectors": ["slack", "nope"]}', "Here it is:\n```json\n" + json.dumps(bad) + "\n```", json.dumps(good)]
    )
    monkeypatch.setattr(soul_helper, "chat_once", model)
    answer = await SoulHelper(linked, CALLER, httpx.MockTransport(soul.handle)).answer("read slack and alert if urgent")
    assert answer["problems"] == [] and answer["workflow"]["definition"] == DRAFT and answer["model"] == "qwen"
    assert answer["connectors"] == ["slack"] and answer["recipes"][0] == "Read a Slack channel and alert"
    assert len(soul.checks) == 2 and soul.checks[1]["trigger"]["kind"] == "schedule"
    plan_prompt = model.prompts[1]
    assert "GUIDE TEXT" in plan_prompt[0]["content"]
    context = plan_prompt[-1]["content"]
    assert "slack.read_messages (Read) [returns a list]: channel* (string)" in context
    assert "c-slack: Team (slack)" in context
    assert "each item has only: text, user, from (object: name)" in context
    assert "fast" in context and "### Read a Slack channel and alert" in context
    assert "has no field colour" in model.prompts[2][-1]["content"]  # the repair round saw Soul's problem


@pytest.mark.asyncio
async def test_accounts_still_to_connect_are_not_sent_back_to_the_model(linked, monkeypatch):
    def handle(request: httpx.Request) -> httpx.Response:
        if request.url.path.endswith("helper/check"):
            return httpx.Response(
                200, json={"problems": ["Step 1 (read): no company account with id '<connect a slack account>'"]}
            )
        return FakeSoul().handle(request)

    reply = {"summary": "x", "workflow": {"name": "a", "definition": DRAFT}}
    model = FakeModel(["not json at all", json.dumps(reply)])
    monkeypatch.setattr(soul_helper, "chat_once", model)
    answer = await SoulHelper(linked, CALLER, httpx.MockTransport(handle)).answer("post to slack")
    assert len(model.prompts) == 2 and answer["connectors"] == ["slack"]  # the pick fell back to the words
    assert answer["problems"] and "<connect a slack account>" in answer["problems"][0]


def test_answers_are_read_and_cleaned():
    assert SoulHelper.json_in('<think>{"no": 1}</think> ok {"a": {"b": [1]}} done') == {"a": {"b": [1]}}
    with pytest.raises(ValueError):
        SoulHelper.json_in("no json here")
    cleaned = SoulHelper.cleaned(
        {"plan": "one step", "workflow": {"name": "x"}, "trigger": {"config": {}}, "questions": [{"q": 1}]}
    )
    assert cleaned["plan"] == ["one step"] and cleaned["workflow"] is None and cleaned["trigger"] is None
    assert cleaned["questions"] == ['{"q": 1}']


def test_recipes_rank_by_shared_words():
    context = SoulHelperContext(None, None, CALLER)
    context.recipes = RECIPES
    assert context._by_words("issue an invoice in morning")[1] > context._by_words("issue an invoice in morning")[0]
    context.connectors = [SLACK]
    assert context.guess("Read the Slack channel") == ["slack"]


def test_the_helper_hears_what_an_account_cant_do():
    context = SoulHelperContext(None, None, CALLER)
    access = {
        "results": [{"title": "Workers", "status": "yes"}, {"title": "DNS records", "status": "no", "on": "acme.test"}]
    }
    context.accounts = [{"id": "c1", "name": "CF", "connector": "cloudflare", "meta": {"access": access}}]
    assert context.accounts_text() == "- c1: CF (cloudflare); no permission for: DNS records on acme.test"
