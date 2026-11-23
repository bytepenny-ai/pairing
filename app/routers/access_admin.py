"""Settings > Account > API keys (every user, their own), and Admin settings > Users > Groups (admins)."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.schemas.access import ApiKeyCreated, ApiKeyIn, ApiKeyOut, GroupIn, GroupOut
from app.services.auth_service import get_current_user, require_admin
from app.services.user_api_keys import UserApiKeys
from app.services.user_groups import UserGroups

router = APIRouter(tags=["access"])


@router.get("/api/api-keys", response_model=list[ApiKeyOut])
async def my_keys(db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    return [ApiKeyOut.model_validate(k, from_attributes=True) for k in await UserApiKeys(db).of(user)]


@router.post("/api/api-keys", response_model=ApiKeyCreated, status_code=201)
async def make_key(body: ApiKeyIn, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    try:
        key, raw = await UserApiKeys(db).generate(user, body.name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return ApiKeyCreated(key=ApiKeyOut.model_validate(key, from_attributes=True), secret=raw)


@router.delete("/api/api-keys/{key_id}", status_code=204)
async def delete_key(key_id: str, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)):
    if not await UserApiKeys(db).revoke(user, key_id):
        raise HTTPException(status_code=404, detail="No such key")


@router.get("/api/groups", response_model=list[GroupOut])
async def list_groups(db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)):
    return [
        GroupOut(id=g.id, name=g.name, description=g.description, member_ids=m) for g, m in await UserGroups(db).all()
    ]


@router.post("/api/groups", response_model=GroupOut, status_code=201)
async def create_group(body: GroupIn, db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)):
    try:
        group = await UserGroups(db).create(body.name, body.description)
        if body.member_ids:
            group = await UserGroups(db).update(group.id, body.name, body.description, body.member_ids)
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    members = dict((g.id, m) for g, m in await UserGroups(db).all())
    return GroupOut(id=group.id, name=group.name, description=group.description, member_ids=members.get(group.id, []))


@router.put("/api/groups/{group_id}", response_model=GroupOut)
async def update_group(
    group_id: str, body: GroupIn, db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)
):
    try:
        group = await UserGroups(db).update(group_id, body.name, body.description, body.member_ids)
    except LookupError as exc:
        raise HTTPException(status_code=404, detail="No such group") from exc
    except ValueError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    members = dict((g.id, m) for g, m in await UserGroups(db).all())
    return GroupOut(id=group.id, name=group.name, description=group.description, member_ids=members.get(group.id, []))


@router.delete("/api/groups/{group_id}", status_code=204)
async def delete_group(group_id: str, db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)):
    if not await UserGroups(db).delete(group_id):
        raise HTTPException(status_code=404, detail="No such group")
