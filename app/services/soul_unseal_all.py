"""Soul > Overview > Unseal: one passphrase unseals every Soul node. Soul lists its nodes (each reports itself with
its address); pAIring sends the passphrase to the linked address and to every other sealed node, with the same API
token, so a cluster's nodes need one shared SOUL_API_TOKEN. The passphrase only passes through, never stored."""

from dataclasses import dataclass

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.services.soul_link import SoulCaller, SoulClient, SoulLink


@dataclass
class NodeUnseal:
    node: str
    ok: bool
    detail: str


class SoulUnsealAll:
    def __init__(self, db: AsyncSession, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._db = db
        self._transport = transport

    async def run(self, admin: User, body: dict) -> list[NodeUnseal]:
        caller = await SoulCaller.for_user(self._db, admin)
        linked = await SoulLink(self._db).client(self._transport)
        results = [await self._unseal(linked, "linked address", caller, body)]
        try:
            response = await linked.call("GET", "nodes", caller)
            nodes = response.json() if response.status_code == 200 else []
        except (httpx.HTTPError, ValueError):
            nodes = []
        for node in nodes:
            if node["vault_state"] != "sealed" or not node["online"] or node["address"].rstrip("/") == linked.url:
                continue
            client = SoulClient(node["address"].rstrip("/"), linked._token, self._transport)
            results.append(await self._unseal(client, node["id"], caller, body))
        return results

    @staticmethod
    async def _unseal(client: SoulClient, name: str, caller: SoulCaller, body: dict) -> NodeUnseal:
        try:
            response = await client.call("POST", "vault/unseal", caller, body)
        except httpx.HTTPError as exc:
            return NodeUnseal(name, False, f"didn't answer: {exc}")
        if response.status_code == 200:
            return NodeUnseal(name, True, "unsealed")
        try:
            detail = response.json().get("detail", response.status_code)
        except ValueError:
            detail = response.status_code
        if response.status_code == 401:
            detail = "refused pAIring's API token: every node needs the same SOUL_API_TOKEN"
        return NodeUnseal(name, False, str(detail))
