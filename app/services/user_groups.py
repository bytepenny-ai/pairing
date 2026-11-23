"""User groups (Admin settings > Users > Groups). pAIring is where users live; Soul gets each user's groups with
every call (soul_link.py), e.g. to show an automation only to some groups."""

from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Group, GroupMember, User


class UserGroups:
    def __init__(self, db: AsyncSession) -> None:
        self._db = db

    async def all(self) -> list[tuple[Group, list[str]]]:
        """Every group with its members' user ids, by name."""
        groups = list((await self._db.execute(select(Group).order_by(Group.name))).scalars())
        members = (await self._db.execute(select(GroupMember.group_id, GroupMember.user_id))).all()
        by_group: dict[str, list[str]] = {}
        for group_id, user_id in members:
            by_group.setdefault(group_id, []).append(user_id)
        return [(g, sorted(by_group.get(g.id, []))) for g in groups]

    async def _name_taken(self, name: str, other_than: str | None = None) -> bool:
        """Checked first, so a duplicate needs no rollback (which would expire every object in the session)."""
        query = select(Group.id).where(Group.name == name.strip())
        if other_than:
            query = query.where(Group.id != other_than)
        return (await self._db.execute(query)).first() is not None

    async def create(self, name: str, description: str = "") -> Group:
        if await self._name_taken(name):
            raise ValueError(f"A group named {name!r} already exists")
        group = Group(name=name.strip(), description=description.strip())
        self._db.add(group)
        try:
            await self._db.commit()
        except IntegrityError as exc:
            await self._db.rollback()
            raise ValueError(f"A group named {name!r} already exists") from exc
        await self._db.refresh(group)
        return group

    async def update(self, group_id: str, name: str, description: str, member_ids: list[str]) -> Group:
        group = await self._db.get(Group, group_id)
        if group is None:
            raise LookupError(group_id)
        if await self._name_taken(name, other_than=group_id):
            raise ValueError(f"A group named {name!r} already exists")
        known = set((await self._db.execute(select(User.id).where(User.id.in_(member_ids)))).scalars())
        group.name, group.description = name.strip(), description.strip()
        await self._db.execute(delete(GroupMember).where(GroupMember.group_id == group_id))
        self._db.add_all(GroupMember(group_id=group_id, user_id=uid) for uid in sorted(known))
        try:
            await self._db.commit()
        except IntegrityError as exc:
            await self._db.rollback()
            raise ValueError(f"A group named {name!r} already exists") from exc
        return group

    async def delete(self, group_id: str) -> bool:
        group = await self._db.get(Group, group_id)
        if group is None:
            return False
        await self._db.execute(delete(GroupMember).where(GroupMember.group_id == group_id))
        await self._db.delete(group)
        await self._db.commit()
        return True

    async def ids_of(self, user_id: str) -> list[str]:
        rows = await self._db.execute(select(GroupMember.group_id).where(GroupMember.user_id == user_id))
        return sorted(rows.scalars())

    async def names_of(self, user_id: str) -> list[str]:
        rows = await self._db.execute(
            select(Group.name).join(GroupMember, GroupMember.group_id == Group.id).where(GroupMember.user_id == user_id)
        )
        return sorted(rows.scalars())
