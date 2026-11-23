"""The Soul helper: a person describes what they want automated, and pAIring's own model (whatever engine pAIring
runs, through inference_client) answers with the steps to take and a draft workflow and trigger. Plain text calls
only, so it works with every engine:

1. pick the connectors the request needs, from a one-line index;
2. write the plan and the draft, with those connectors' real fields, the company's accounts, Soul's guide and the
   closest recipes (soul_helper_context.py);
3. Soul checks the draft (POST /api/helper/check); the model fixes what it found, up to REPAIRS times.

Nothing is saved: the person opens the draft in the editor and saves it there."""

import json
import re

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.default_model_settings import DefaultModelSettings
from app.services.inference_client import InferenceError, chat_once, list_models
from app.services.settings_service import get_default_model
from app.services.soul_helper_context import SoulHelperContext
from app.services.soul_helper_engine import SoulHelperEngine
from app.services.soul_link import SoulCaller, SoulLink

REPAIRS = 2
# Every engine's full option set (matricxon_client needs them all). The context holds the guide, the chosen
# connectors' fields and three recipes: about 6k tokens.
PARAMS = {
    "temperature": 0.2,
    "top_p": 0.9,
    "top_k": 40,
    "repeat_penalty": 1.05,
    "num_ctx": 16384,
    "num_predict": 3072,
    "seed": -1,
}
PLACEHOLDER = re.compile(r"id '<[^']*>'|choose an account|replace the placeholder")  # the person fills these in

PICK = """You choose which Soul connectors an automation request needs.
Connectors:
{index}

Reply with JSON only, like {{"connectors": ["slack", "zendesk"]}}. Pick only from the list; at most 5."""

PLAN = """You are Soul's setup helper. A person describes an automation; you answer with what to do, step by step,
and a draft workflow (and trigger) that Soul can run. Be exact: use only the actions and fields listed under
"Actions you may use". Write every text for the person (summary, plan, prerequisites, questions) in the language
of their request; JSON keys, action names, field names and ids stay exactly as given.

{guide}

Reply with one JSON object only, no other text:
{{"summary": "what the automation does, in one or two sentences",
  "plan": ["each thing the person does, in order, and where in pAIring > Soul"],
  "prerequisites": ["accounts to connect, AI routes to add, ids to look up"],
  "workflow": {{"name": "short-name", "definition": {{"steps": [...], "output": ...}}}},
  "trigger": {{"kind": "schedule|webhook|poll", "config": {{...}}}} or null,
  "questions": ["what the person still has to decide, if anything"]}}
Use a company account's id from the list for "connection" when there is one; otherwise write "<connect a NAME
account>" and add connecting it to prerequisites. For agent.run's model use a listed route, or "<route>".
Never guess a value the request doesn't give (a repository's owner, a channel, an id): write it as <what it is>,
like "<owner>/pairing", and ask for it in questions."""

CONTEXT = """Actions you may use:
{details}

Company accounts (id: name (connector)):
{accounts}

AI routes for agent.run: {routes}

Similar recipes:
{recipes}
{draft}
Request: {request}"""


class SoulHelperError(Exception):
    pass


class SoulHelper:
    def __init__(self, db: AsyncSession, caller: SoulCaller, transport=None, user=None) -> None:
        self.db = db
        self.caller = caller
        self.transport = transport
        self.user = user  # whose default model answers (their own chat default on this engine)

    async def answer(self, request: str, draft: dict | None = None, history: list[dict] | None = None) -> dict:
        try:
            return await self._answer(request, draft, history)
        except httpx.HTTPError as exc:
            raise SoulHelperError("The Soul engine isn't answering right now. Please ask an admin.") from exc

    async def _answer(self, request: str, draft: dict | None, history: list[dict] | None) -> dict:
        client = await SoulLink(self.db).client(self.transport)
        context = SoulHelperContext(self.db, client, self.caller)
        await context.load()
        self._client = client
        self._route = await SoulHelperEngine(self.db).route()  # an AI route an admin chose, else pAIring's engine
        model = f"{self._route} (AI gateway)" if self._route else await self._model()
        chosen = await self._pick(model, context, request)
        recipes = await context.recipes_for(request)
        messages = [
            {"role": "system", "content": PLAN.format(guide=context.guide)},
            *(history or [])[-6:],
            {
                "role": "user",
                "content": CONTEXT.format(
                    details=context.details(chosen),
                    accounts=context.accounts_text(),
                    routes=context.routes_text(),
                    recipes="\n\n".join(f"### {r['title']}\n{r['text']}" for r in recipes) or "None.",
                    draft=f"\nThe current draft, to change:\n{json.dumps(draft, ensure_ascii=False)}\n"
                    if draft
                    else "",
                    request=request,
                ),
            },
        ]
        result, problems = await self._draft(model, messages, client)
        for _ in range(REPAIRS):
            fixable = [p for p in problems if not PLACEHOLDER.search(p)]
            if not fixable:
                break
            messages += [
                {"role": "assistant", "content": json.dumps(result, ensure_ascii=False)},
                {
                    "role": "user",
                    "content": "Soul checked the draft and found:\n- "
                    + "\n- ".join(fixable)
                    + "\nFix them and reply with the whole JSON object again.",
                },
            ]
            result, problems = await self._draft(model, messages, client)
        return {
            **result,
            "problems": problems,
            "model": model,
            "connectors": chosen,
            "recipes": [r["title"] for r in recipes],
        }

    async def _model(self) -> str:
        """pAIring's default chat model, on whatever engine pAIring runs."""
        try:
            installed = await list_models()
        except InferenceError as exc:
            raise SoulHelperError(f"pAIring's model engine isn't answering: {exc}") from exc
        chat = [m["name"] for m in installed if "completion" in m.get("capabilities", [])]
        mine = await get_default_model(self.db, self.user) if self.user is not None else None
        model = mine if mine in chat else await DefaultModelSettings(self.db).for_new_users(chat)
        if not model:
            raise SoulHelperError("pAIring has no chat model installed")
        return model

    async def _complete(self, model: str, messages: list[dict]) -> str:
        """One answer: from the chosen AI route through Soul's gateway (POST helper/chat), else pAIring's engine."""
        if not self._route:
            return await chat_once(model, messages, PARAMS)
        body = {"route": self._route, "messages": messages, "max_tokens": PARAMS["num_predict"]}  # its own sampling
        response = await self._client.call("POST", "helper/chat", self.caller, body, timeout=180)  # a long draft
        if response.status_code != 200:
            raise InferenceError(
                response.json().get("detail") if response.content else f"Soul answered {response.status_code}"
            )
        return response.json()["text"]

    async def _pick(self, model: str, context: SoulHelperContext, request: str) -> list[str]:
        known = {c["connector"] for c in context.connectors} | {"agent"}
        messages = [
            {"role": "system", "content": PICK.format(index=context.index())},
            {"role": "user", "content": request},
        ]
        try:
            picked = self.json_in(await self._complete(model, messages)).get("connectors", [])
        except (InferenceError, ValueError):
            picked = []
        chosen = [c for c in picked if isinstance(c, str) and c in known][:5]
        return chosen or context.guess(request)

    async def _draft(self, model: str, messages: list[dict], client) -> tuple[dict, list[str]]:
        try:
            text = await self._complete(model, messages)
        except InferenceError as exc:
            raise SoulHelperError(f"The model call failed: {exc}") from exc
        try:
            result = self.json_in(text)
        except ValueError:
            return {"summary": text.strip()[:2000], "plan": [], "workflow": None, "trigger": None}, [
                "The model's answer wasn't the expected JSON; ask again, or more simply"
            ]
        workflow = result.get("workflow") if isinstance(result.get("workflow"), dict) else None
        if not workflow or not isinstance(workflow.get("definition"), dict):
            return result, []
        trigger = result.get("trigger") if isinstance(result.get("trigger"), dict) else None
        body = {"definition": workflow["definition"], "trigger": trigger}
        response = await client.call("POST", "helper/check", self.caller, body)
        problems = (
            response.json().get("problems", [])
            if response.status_code == 200
            else [f"Soul couldn't check it ({response.status_code})"]
        )
        return result, problems

    @staticmethod
    def cleaned(answer: dict) -> dict:
        """The answer in the shapes SoulHelperOut expects, whatever the model wrote (a plan as one string, etc.)."""

        def texts(value) -> list[str]:
            if isinstance(value, str):
                return [value] if value.strip() else []
            return [v if isinstance(v, str) else json.dumps(v, ensure_ascii=False) for v in value or []]

        workflow, trigger = answer.get("workflow"), answer.get("trigger")
        return {
            "summary": answer.get("summary") if isinstance(answer.get("summary"), str) else "",
            "plan": texts(answer.get("plan")),
            "prerequisites": texts(answer.get("prerequisites")),
            "questions": texts(answer.get("questions")),
            "workflow": workflow
            if isinstance(workflow, dict) and isinstance(workflow.get("definition"), dict)
            else None,
            "trigger": trigger if isinstance(trigger, dict) and trigger.get("kind") else None,
            **{k: answer.get(k, []) for k in ("problems", "connectors", "recipes")},
            "model": answer.get("model", ""),
        }

    @staticmethod
    def json_in(text: str) -> dict:
        """The JSON object in a model's answer, without code fences or words around it. ValueError if none."""
        cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.S)
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start < 0 or end <= start:
            raise ValueError("no JSON object")
        value = json.loads(cleaned[start : end + 1])
        if not isinstance(value, dict):
            raise ValueError("not an object")
        return value
