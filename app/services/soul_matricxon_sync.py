"""Soul > AI gateway > Matricxon models: pAIring gives Soul's AI gateway a route for every Matricxon chat model, so
Soul's agents (and apps with a gateway key) can use them by name, with nothing copied by hand.

pAIring already knows Matricxon's nodes, API key and models. A sync:
1. puts the API key in Soul's vault (an "AI provider key" connection; a new one when the key changes);
2. asks every node for its models at once. Only when no node answers is it an error. The models are all those
   found on any node that answered;
   makes one route per chat model holding the nodes that have it (its address first, the others as extra_urls),
   then the nodes that didn't answer (they may have it; Soul skips them while they're down). Soul's gateway picks
   among them by health, load and stickiness (soul/app/gateway/endpoint_pool.py). The listed first node is picked
   from the model's name, so models spread over the nodes even before any load is seen;
3. names each model's route by its short name when it has one (ShortNames: "hf.co/unsloth/Qwen3.5-4B-GGUF:
   Qwen3.5-4B-Q4_K_M" -> "qwen3.5-4b"), else by its full name, so workflows can say "model": "qwen3.5-4b";
4. removes the routes an earlier sync made for models or nodes that are gone.
What it made is remembered (AppSetting STATE_KEY), so routes an admin made by hand are never touched. With
only_if_changed (the AI gateway page opening) no node is asked unless pAIring's node list or key changed: with
many nodes, opening a settings page must stay cheap. New models on the nodes are picked up by the button.
"""

import asyncio
import hashlib
import json
from dataclasses import dataclass, field
from datetime import UTC, datetime
from urllib.parse import urlsplit

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SYSTEM_OWNER_ID, AppSetting, User
from app.services import settings_service
from app.services.matricxon_pool import LOCAL_MATRICXON_HOST
from app.services.soul_link import SoulCaller, SoulClient, SoulLink
from app.services.soul_matricxon_names import ShortNames

KEPT_FIELDS = ("thinking", "settings")  # an admin's choices on a synced route: a new sync keeps them
STATE_KEY = "soul_matricxon_routes"
CONNECTION_NAME = "Matricxon (from pAIring)"
ROUTES_FORMAT = 7  # raise when the routes this sync makes change shape, so the page's quiet check redoes them


class SyncError(Exception):
    pass


@dataclass
class SyncResult:
    changed: bool
    nodes: int = 0
    models: list[str] = field(default_factory=list)
    with_tools: list[str] = field(default_factory=list)
    removed: list[str] = field(default_factory=list)
    key: bool = False
    short_names: dict[str, str] = field(default_factory=dict)  # model -> short route name
    unreachable: list[str] = field(default_factory=list)  # nodes that didn't answer (kept as last choices)
    synced_at: str = ""  # when the nodes were last asked (ISO time)


class SoulMatricxonSync:
    def __init__(self, db: AsyncSession, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._db = db
        self._transport = transport

    async def run(self, admin: User, only_if_changed: bool = False) -> SyncResult:
        """only_if_changed (the page opening): no node is asked unless pAIring's node list or key changed since the
        last sync; else it gives the last sync's summary. A full sync (the button) asks every node at once."""
        config = await settings_service.get_matricxon_server_config(self._db)
        hosts = self._hosts(config)
        state = await self._state()
        key_hash = hashlib.sha256(config.api_key.encode()).hexdigest() if config.api_key else ""
        setup = hashlib.sha256(json.dumps([ROUTES_FORMAT, hosts, key_hash]).encode()).hexdigest()
        if only_if_changed and (not state or state.get("setup") == setup):
            return SyncResult(changed=False, **state.get("last", {}))
        await self._check_reachable(hosts)
        per_node = await self._node_models(hosts, config.api_key)
        unreachable = [h for h in hosts if h not in per_node]
        models = {m: any(n.get(m) for n in per_node.values()) for n in per_node.values() for m in n}  # name -> tools
        caller = await SoulCaller.for_user(self._db, admin)
        client = await SoulLink(self._db).client(self._transport)
        connection_id = await self._key_connection(client, caller, config.api_key, key_hash, state, hosts[0])
        short_names = ShortNames.for_models(sorted(models))
        routes = self._routes(sorted(models), hosts, per_node, connection_id, short_names)
        before = await self._call(client, caller, "GET", "gateway/routes", allow_missing=True) or []
        chosen = {r["name"]: {k: r[k] for k in KEPT_FIELDS if r.get(k) is not None} for r in before}
        for route in routes:
            await self._call(client, caller, "POST", "gateway/routes", {**route, **chosen.get(route["name"], {})})
        names = {r["name"] for r in routes}
        removed = sorted(set(state.get("routes", [])) - names)
        for name in removed:
            await self._call(client, caller, "DELETE", f"gateway/routes/{name}", allow_missing=True)
        last = {
            "nodes": len(hosts),
            "models": sorted(models),
            "with_tools": sorted(m for m, tools in models.items() if tools),
            "key": bool(config.api_key),
            "short_names": short_names,
            "unreachable": unreachable,
            "synced_at": datetime.now(UTC).isoformat(),
        }
        state = {"routes": sorted(names), "connection_id": connection_id, "key_hash": key_hash, "setup": setup}
        await self._save_state({**state, "last": last})
        return SyncResult(True, removed=removed, **last)

    async def _check_reachable(self, hosts: list[str]) -> None:
        """A loopback Matricxon address (localhost, 127.x) means "this machine" to whoever reads it: fine while Soul
        runs on pAIring's machine, useless to a Soul elsewhere. Then the sync stops with what to do, instead of making
        routes that can only fail."""
        soul_url = (await SoulLink(self._db).state()).url
        if self._loopback(soul_url):
            return
        local = [h for h in hosts if self._loopback(h)]
        if local:
            raise SyncError(
                f'Matricxon\'s address {local[0]} means "this machine", but Soul runs on another one ({soul_url}). '
                "Put Matricxon in remote mode with an address other machines can reach (Inference > Engine), "
                "or run Soul on this machine."
            )

    @staticmethod
    def _loopback(url: str) -> bool:
        host = (urlsplit(url if "//" in url else "//" + url).hostname or "").lower()
        return host == "localhost" or host.startswith("127.") or host in ("::1", "0.0.0.0")

    @staticmethod
    def _hosts(config) -> list[str]:
        """The nodes that serve chats, as matricxon_pool.refresh_from_config picks them."""
        hosts = config.remote_hosts if config.mode == "remote" else [LOCAL_MATRICXON_HOST]
        every = hosts + [h for h in config.cluster_hosts if h not in hosts]
        serving = [h for h in every if h not in config.voter_hosts]
        return [h.rstrip("/") for h in (serving or every)]

    async def _node_models(self, hosts: list[str], api_key: str | None) -> dict[str, dict[str, bool]]:
        """Each answering node's chat models (name -> can call tools), all nodes asked at once."""
        headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}

        async def tags(http: httpx.AsyncClient, host: str) -> dict[str, bool]:
            response = await http.get(f"{host}/api/tags", headers=headers)
            response.raise_for_status()
            listed = [m for m in response.json().get("models", []) if "completion" in m.get("capabilities", [])]
            return {m["name"]: "tools" in m["capabilities"] for m in listed}

        async with httpx.AsyncClient(timeout=30, transport=self._transport) as http:
            answers = await asyncio.gather(*(tags(http, h) for h in hosts), return_exceptions=True)
        paired = list(zip(hosts, answers, strict=True))
        found = {h: a for h, a in paired if not isinstance(a, BaseException)}
        if not found:
            raise SyncError("No Matricxon node answered: " + "; ".join(f"{h}: {a}" for h, a in paired))
        return found

    async def _key_connection(
        self, client: SoulClient, caller: SoulCaller, api_key: str | None, key_hash: str, state: dict, address: str
    ) -> str | None:
        """The provider key holding Matricxon's key: kept while the key is the same, replaced when it changed (or when
        it's from before provider types)."""
        old = state.get("connection_id")
        listed = await self._call(client, caller, "GET", "connections")
        current = next((c for c in listed if c["id"] == old), None)
        exists = current is not None
        typed = exists and (current.get("meta") or {}).get("provider") == "matricxon"
        if typed and state.get("key_hash") == key_hash and api_key:
            return old
        if exists:
            await self._call(client, caller, "DELETE", f"connections/{old}", allow_missing=True)
        if not api_key:
            return None
        body = {"provider": "matricxon", "name": CONNECTION_NAME, "fields": {"address": address, "api_key": api_key}}
        made = await self._call(client, caller, "POST", "gateway/provider-keys", body)
        return made["id"]

    @staticmethod
    def _routes(
        models: list[str],
        hosts: list[str],
        per_node: dict[str, dict[str, bool]],
        connection_id: str | None,
        short_names: dict[str, str],
    ) -> list[dict]:
        def route(name: str, host: str, model: str, fallbacks: list[str]) -> dict:
            return {
                "name": name,
                "provider": "openai_compatible",
                "base_url": f"{host}/v1",
                "model": model,
                "connection_id": connection_id,
                "fallbacks": fallbacks,
                "keeps_data_local": True,  # Matricxon runs on the company's own servers
            }

        routes = []
        for model in models:
            # The first node comes from the model's name, so models spread over the nodes and each keeps its node
            # when others are added or removed.
            holders = [h for h in hosts if model in per_node.get(h, {})]
            start = int(hashlib.sha256(model.encode()).hexdigest(), 16) % len(holders)
            order = holders[start:] + holders[:start] + [h for h in hosts if h not in per_node]  # down nodes last
            name = short_names.get(model, model)  # one route per model: its short name when it has one
            routes.append({**route(name, order[0], model, []), "extra_urls": [f"{h}/v1" for h in order[1:]]})
        return routes

    @staticmethod
    async def _call(
        client: SoulClient,
        caller: SoulCaller,
        method: str,
        path: str,
        body: dict | None = None,
        allow_missing: bool = False,
    ):
        try:
            response = await client.call(method, path, caller, body)
        except httpx.HTTPError as exc:
            raise SyncError(f"Soul didn't answer: {exc}") from exc
        if response.status_code == 423:
            raise SyncError("Soul's vault is sealed: unseal it in Soul > Overview first")
        if response.status_code == 404 and allow_missing:
            return None
        if response.status_code >= 400:
            raise SyncError(f"Soul refused {method} {path}: {response.text[:300]}")
        return response.json() if response.content else None

    async def _state(self) -> dict:
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, STATE_KEY))
        return dict(row.value) if row and isinstance(row.value, dict) else {}

    async def _save_state(self, value: dict) -> None:
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, STATE_KEY))
        if row is None:
            self._db.add(AppSetting(owner_id=SYSTEM_OWNER_ID, key=STATE_KEY, value=value))
        else:
            row.value = value
        await self._db.commit()
