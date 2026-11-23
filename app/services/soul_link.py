"""The link from pAIring to a Soul server: its address and API token (Admin > Soul > Connect).

Soul is a separate server (agents, AI gateway, integrations). pAIring is its client for everyone: the browser talks
only to pAIring, and pAIring calls Soul with the token, saying on whose behalf (SoulCaller), so the token never
reaches a browser. The token is stored encrypted (secret_crypto.py). The link lives in the shared database, so every
pAIring server of a ring uses the same Soul.

Soul's options appear in pAIring only once it's linked (linked() reads the setting, no call to Soul); when the link
is set but Soul doesn't answer, the pages still show and say so.
"""

from dataclasses import dataclass

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SYSTEM_OWNER_ID, AppSetting, User
from app.schemas.soul import SoulLinkState
from app.services import secret_crypto

KEY = "soul_link"


class SoulNotLinkedError(Exception):
    pass


@dataclass(frozen=True)
class SoulCaller:
    """Who pAIring calls Soul for: Soul runs things as this user, and an admin role opens its admin APIs."""

    user_id: str
    name: str
    role: str  # "admin", "builder" or "user"
    groups: tuple[str, ...] = ()  # group ids (user_groups.py): which published automations they see

    @classmethod
    def of(cls, user: User, groups: list[str] | None = None) -> "SoulCaller":
        role = user.role if user.role in ("admin", "builder") else "user"
        return cls(user.id, user.username, role, tuple(groups or ()))

    @classmethod
    async def for_user(cls, db: AsyncSession, user: User) -> "SoulCaller":
        from app.services.user_groups import UserGroups

        return cls.of(user, await UserGroups(db).ids_of(user.id))


class SoulLink:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def state(self) -> SoulLinkState:
        value = await self._read()
        return SoulLinkState(url=value.get("url", ""), token_set=bool(value.get("token")))

    async def linked(self) -> bool:
        state = await self.state()
        return bool(state.url and state.token_set)

    async def save(self, url: str, token: str | None) -> SoulLinkState:
        """token None keeps the saved one; "" removes it."""
        value = await self._read()
        value["url"] = url.strip().rstrip("/")
        if token is not None:
            value["token"] = secret_crypto.encrypt(token.strip()) if token.strip() else ""
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, KEY))
        if row is None:
            self._db.add(AppSetting(owner_id=SYSTEM_OWNER_ID, key=KEY, value=value))
        else:
            row.value = value
        await self._db.commit()
        return await self.state()

    async def client(self, transport: httpx.AsyncBaseTransport | None = None) -> "SoulClient":
        value = await self._read()
        token = secret_crypto.decrypt(value["token"]) if value.get("token") else None
        if not value.get("url") or not token:
            raise SoulNotLinkedError("Soul isn't connected to pAIring yet: an admin connects it under Soul > Connect.")
        return SoulClient(value["url"], token, transport)

    async def _read(self) -> dict:
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, KEY))
        return dict(row.value) if row and isinstance(row.value, dict) else {}


class SoulClient:
    """One call to Soul's API on behalf of a pAIring user."""

    TIMEOUT = 20.0

    def __init__(self, url: str, token: str, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self.url = url
        self._token = token
        self._transport = transport

    async def call(
        self,
        method: str,
        path: str,
        caller: SoulCaller,
        body: dict | None = None,
        query: dict | None = None,
        timeout: float | None = None,
    ) -> httpx.Response:
        headers = {
            "Authorization": f"Bearer {self._token}",
            "X-Soul-User": caller.user_id,
            "X-Soul-Actor": caller.name,
            "X-Soul-Role": caller.role,
            "X-Soul-Groups": ",".join(caller.groups),
        }
        async with httpx.AsyncClient(
            base_url=self.url, timeout=timeout or self.TIMEOUT, transport=self._transport
        ) as client:
            return await client.request(method, f"/api/{path}", json=body, params=query, headers=headers)
