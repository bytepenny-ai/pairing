"""Which engine answers Soul's AI helper: pAIring's own chat model (the default), or an AI route in Soul's gateway
that an admin chose for it (like claude-fast). Kept as one app setting; the helper reads it on every question."""

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import SYSTEM_OWNER_ID, AppSetting

KEY = "soul_helper_route"


class SoulHelperEngine:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def route(self) -> str | None:
        """The chosen AI route, or None for pAIring's own engine."""
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, KEY))
        value = row.value if row else None
        return value.get("route") or None if isinstance(value, dict) else None

    async def choose(self, route: str | None, client, caller) -> None:
        """Sets the helper's engine; a route must exist in Soul's AI gateway (ValueError if not)."""
        if route:
            answer = await client.call("GET", "gateway/routes", caller)
            names = {r["name"] for r in answer.json()} if answer.status_code == 200 else set()
            if route not in names:
                raise ValueError(f"There's no AI route named {route!r} in Soul's AI gateway")
        await self.set_route(route)

    async def renamed(self, old: str, new: str) -> None:
        """A route got a new name in Soul: the helper's choice follows."""
        if old and new and await self.route() == old:
            await self.set_route(new)

    async def set_route(self, route: str | None) -> None:
        row = await self._db.get(AppSetting, (SYSTEM_OWNER_ID, KEY))
        value = {"route": route or None}
        if row is None:
            self._db.add(AppSetting(owner_id=SYSTEM_OWNER_ID, key=KEY, value=value))
        else:
            row.value = value
        await self._db.commit()
