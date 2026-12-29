"""Passes a browser's call on to Soul, for one pAIring user, when the call is on an allow-list. Used by the admin
pass-through (routers/soul_admin.py) and the users' one (routers/soul_me.py). Soul's own answer (status and JSON)
comes back unchanged, so Soul's API stays the single definition of those shapes."""

import re

import httpx
from fastapi import HTTPException, Request
from fastapi.responses import JSONResponse, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.services.soul_helper_engine import SoulHelperEngine
from app.services.soul_link import SoulCaller, SoulLink, SoulNotLinkedError

ID = r"[0-9a-f]{32}"
OFFLINE = "The Soul engine isn't answering right now. Please ask an admin."


class SoulAllowList:
    def __init__(self, entries: list[tuple[str, str]]) -> None:
        self.entries = [(method, re.compile(pattern)) for method, pattern in entries]

    def prefixed(self, prefix: str) -> "SoulAllowList":
        """The same list for paths under prefix (e.g. "me/")."""
        prefixed = SoulAllowList([])
        prefixed.entries = [(m, re.compile(prefix + p.pattern)) for m, p in self.entries]
        return prefixed

    def allows(self, method: str, path: str) -> bool:
        if ".." in path.split("/"):
            return False
        return any(m == method and p.fullmatch(path) for m, p in self.entries)


class SoulRelay:
    def __init__(self, db: AsyncSession, request: Request) -> None:
        self.db = db
        self.request = request

    async def forward(self, path: str, caller: SoulCaller, allowed: SoulAllowList) -> Response:
        method = self.request.method
        if not allowed.allows(method, path):
            raise HTTPException(status_code=404, detail="Not a Soul call pAIring passes on")
        body = await self.request.json() if method in ("POST", "PUT") and await self.request.body() else None
        response = await self.call(method, path, caller, body, dict(self.request.query_params))
        if response.status_code == 401:  # Soul's token, not the user's session: don't send the browser to log in
            raise HTTPException(
                status_code=409, detail="Soul refused pAIring's API token: an admin checks Soul > Connect."
            )
        renamed = (method, path) == ("POST", "gateway/route-rename") and response.status_code == 200
        if renamed and isinstance(body, dict):
            await SoulHelperEngine(self.db).renamed(str(body.get("from_name") or ""), str(body.get("to_name") or ""))
        if response.status_code == 204:  # no body at all: a JSON "null" breaks a 204 (its length doesn't match)
            return Response(status_code=204)
        if not response.content:
            return JSONResponse(status_code=response.status_code, content=None)
        try:
            content = response.json()
        except ValueError:
            content = {"detail": response.text[:500]}
        return JSONResponse(status_code=response.status_code, content=content)

    async def call(
        self, method: str, path: str, caller: SoulCaller, body: dict | None = None, query: dict | None = None
    ) -> httpx.Response:
        """409 when Soul isn't linked, 502 when it doesn't answer."""
        try:
            client = await SoulLink(self.db).client(getattr(self.request.app.state, "soul_transport", None))
            return await client.call(method, path, caller, body, query)
        except SoulNotLinkedError as exc:
            raise HTTPException(status_code=409, detail=str(exc)) from exc
        except httpx.HTTPError as exc:
            raise HTTPException(status_code=502, detail=OFFLINE) from exc
