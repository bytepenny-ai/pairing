"""Personal API keys (Settings > Account > API keys): a user calls pAIring's OpenAI-compatible /v1 from their own
scripts as themselves. Only a hash of each key is kept; the key itself is shown once, when made."""

import hashlib
import secrets

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User, UserApiKey
from app.models._base import utcnow

PREFIX = "pk-"
MAX_KEYS_PER_USER = 10


class UserApiKeys:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    @staticmethod
    def hash(raw: str) -> str:
        return hashlib.sha256(raw.encode()).hexdigest()

    async def generate(self, user: User, name: str) -> tuple[UserApiKey, str]:
        if len(await self.of(user)) >= MAX_KEYS_PER_USER:
            raise ValueError(f"At most {MAX_KEYS_PER_USER} keys: delete one first")
        raw = PREFIX + secrets.token_urlsafe(32)
        key = UserApiKey(user_id=user.id, name=name.strip() or "API key", key_hash=self.hash(raw), prefix=raw[:10])
        self._db.add(key)
        await self._db.commit()
        await self._db.refresh(key)
        return key, raw

    async def of(self, user: User) -> list[UserApiKey]:
        rows = await self._db.execute(
            select(UserApiKey).where(UserApiKey.user_id == user.id).order_by(UserApiKey.created_at)
        )
        return list(rows.scalars())

    async def revoke(self, user: User, key_id: str) -> bool:
        key = await self._db.get(UserApiKey, key_id)
        if key is None or key.user_id != user.id:
            return False
        await self._db.delete(key)
        await self._db.commit()
        return True

    async def authenticate(self, raw: str) -> tuple[User, UserApiKey] | None:
        """The key's owner, if the key exists and the account is active."""
        if not raw.startswith(PREFIX):
            return None
        key = (await self._db.execute(select(UserApiKey).where(UserApiKey.key_hash == self.hash(raw)))).scalar()
        user = await self._db.get(User, key.user_id) if key else None
        if key is None or user is None or user.status != "active":
            return None
        key.last_used_at = utcnow()
        await self._db.commit()
        return user, key
