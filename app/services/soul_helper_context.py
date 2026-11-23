"""What the Soul helper (services/soul_helper.py) tells the model: Soul's live catalog (connectors, actions and their
fields), the company's accounts and AI routes, Soul's guide, and the recipes closest to the request (its RAG part:
ranked by embeddings when an embedding model is installed, else by shared words)."""

import hashlib
import json
import math
import re

import httpx

from app.services.default_model_settings import DefaultModelSettings
from app.services.inference_client import InferenceError, embed
from app.services.soul_link import SoulCaller

WORD = re.compile(r"\w{3,}", re.UNICODE)
ALWAYS = ("http", "agent")  # need no account; useful in most workflows
GATEWAY_ONLY = {"ai_provider"}  # provider keys for the AI gateway, not for steps
AGENT_LINE = (
    "agent.run (AI agent: work on a task with tools): model* (a route name), task* (text), tools (list of action "
    "names), connections (object: connector -> account id), approval (writes|none)"
)


class SoulHelperContext:
    _vectors: dict[str, list[float]] = {}  # recipe text hash -> embedding, kept for the process

    def __init__(self, db, client, caller: SoulCaller) -> None:
        self.db = db
        self.client = client
        self.caller = caller

    async def load(self) -> None:
        # The gateway's AI provider keys aren't something a workflow step uses (agent.run names a route instead)
        self.connectors = [c for c in await self._get("connectors") or [] if c.get("connector") not in GATEWAY_ONLY]
        accounts = await self._get("connections") or []
        self.accounts = [c for c in accounts if not c.get("owner_id") and c.get("connector") not in GATEWAY_ONLY]
        self.routes = [r.get("name") for r in await self._get("gateway/routes") or [] if r.get("name")]
        knowledge = await self._get("helper/knowledge") or {}
        self.guide = knowledge.get("guide", "")
        self.recipes = knowledge.get("recipes", [])

    async def _get(self, path: str):
        try:
            response = await self.client.call("GET", path, self.caller)
        except httpx.HTTPError:
            return None
        return response.json() if response.status_code == 200 else None  # e.g. builders don't see gateway routes

    def index(self) -> str:
        """One line per connector: what the first call picks from."""
        lines = []
        for c in self.connectors:
            actions = ", ".join(a["key"].split(".", 1)[1] for a in c.get("actions", []))
            lines.append(f"- {c['connector']}: {c['title']}. {c.get('description', '')} Actions: {actions}")
        lines.append("- agent: an AI agent step that reads, decides, summarises or uses tools")
        return "\n".join(lines)

    def details(self, chosen: list[str]) -> str:
        """The chosen connectors' actions with every field: the only ones the draft may use."""
        names = set(chosen) | set(ALWAYS)
        lines = []
        for c in self.connectors:
            if c["connector"] not in names:
                continue
            login = "no account needed" if c.get("auth") == "none" else "needs an account"
            lines.append(f"{c['title']} ({c['connector']}, {login}):")
            for action in c.get("actions", []):
                fields = ", ".join(self._field(name, spec) for name, spec in action.get("params", {}).items())
                listed = " [returns a list]" if action.get("returns") == "list" else ""
                lines.append(f"  {action['key']} ({action['title']}){listed}: {fields or 'no fields'}")
                if action.get("item_fields"):
                    lines.append(f"    each item has only: {self._items(action['item_fields'])}")
        lines.append(AGENT_LINE)
        return "\n".join(lines)

    @staticmethod
    def _items(fields: dict) -> str:
        """Names, with what nested ones hold ("from (object: emailAddress.address…)")."""
        nested = ("object", "list", "a row")
        return ", ".join(f"{k} ({v})" if v.startswith(nested) else k for k, v in fields.items())

    @staticmethod
    def _field(name: str, spec: dict) -> str:
        text = name + ("*" if spec.get("required") else "") + f" ({spec.get('type', 'string')}"
        if spec.get("default") not in (None, "", {}, []):
            text += f", default {json.dumps(spec['default'])}"
        if spec.get("description"):
            text += f": {spec['description'][:120]}"
        return text + ")"

    def accounts_text(self) -> str:
        if not self.accounts:
            return "None yet."
        return "\n".join(f"- {a['id']}: {a['name']} ({a['connector']}){self._cannot(a)}" for a in self.accounts)

    @staticmethod
    def _cannot(account: dict) -> str:
        """What the account's last Test found it has no permission for: steps shouldn't use those with it."""
        results = (((account.get("meta") or {}).get("access") or {}).get("results")) or []
        refused = [r["title"] + (f" on {r['on']}" if r.get("on") else "") for r in results if r.get("status") == "no"]
        return f"; no permission for: {', '.join(refused)}" if refused else ""

    def routes_text(self) -> str:
        return ", ".join(self.routes) if self.routes else "unknown (write <route> and say to add one in AI gateway)"

    def guess(self, request: str) -> list[str]:
        """Connectors named in the request: the fallback when the model's pick can't be read."""
        words = {w.lower() for w in WORD.findall(request)}
        hits = []
        for c in self.connectors:
            names = {c["connector"], *c["title"].lower().split()}
            if names & words:
                hits.append(c["connector"])
        return hits

    async def recipes_for(self, request: str, count: int = 3) -> list[dict]:
        if not self.recipes:
            return []
        scores = await self._by_meaning(request) or self._by_words(request)
        ranked = sorted(zip(scores, range(len(self.recipes)), strict=True), reverse=True)
        return [self.recipes[i] for _, i in ranked[:count]]

    async def _by_meaning(self, request: str) -> list[float] | None:
        model = await DefaultModelSettings(self.db).embedding()
        if not model:
            return None
        try:
            query = await embed(request, model)
            vectors = [await self._vector(f"{r['title']}\n{r['text']}", model) for r in self.recipes]
        except InferenceError:
            return None
        return [self._cosine(query, v) for v in vectors]

    async def _vector(self, text: str, model: str) -> list[float]:
        key = hashlib.sha256(f"{model}\n{text}".encode()).hexdigest()
        if key not in self._vectors:
            self._vectors[key] = await embed(text, model)
        return self._vectors[key]

    @staticmethod
    def _cosine(a: list[float], b: list[float]) -> float:
        dot = sum(x * y for x, y in zip(a, b, strict=False))
        size = math.sqrt(sum(x * x for x in a)) * math.sqrt(sum(y * y for y in b))
        return dot / size if size else 0.0

    def _by_words(self, request: str) -> list[float]:
        words = {w.lower() for w in WORD.findall(request)}
        return [
            float(len(words & {w.lower() for w in WORD.findall(r["title"] + " " + r["text"])})) for r in self.recipes
        ]
