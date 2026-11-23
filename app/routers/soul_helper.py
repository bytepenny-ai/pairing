"""Soul > Workflows and Triggers > Ask the helper: a draft automation from a description (services/soul_helper.py)."""

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.schemas.soul_helper import HelperEngineIn, HelperEngineOut, SoulHelperIn, SoulHelperOut
from app.services.auth_service import require_admin, require_soul_builder
from app.services.soul_helper import SoulHelper, SoulHelperError
from app.services.soul_helper_engine import SoulHelperEngine
from app.services.soul_link import SoulCaller, SoulLink, SoulNotLinkedError

router = APIRouter(prefix="/api/soul", tags=["soul"])


@router.post("/helper", response_model=SoulHelperOut)
async def ask_helper(
    body: SoulHelperIn, request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(require_soul_builder)
) -> SoulHelperOut:
    transport = getattr(request.app.state, "soul_transport", None)
    helper = SoulHelper(db, await SoulCaller.for_user(db, user), transport, user)
    try:
        answer = await helper.answer(body.request, body.draft, [t.model_dump() for t in body.history])
    except SoulNotLinkedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    except SoulHelperError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    return SoulHelperOut.model_validate(SoulHelper.cleaned(answer))


@router.get("/helper/engine", response_model=HelperEngineOut)
async def helper_engine(
    db: AsyncSession = Depends(get_db), _user: User = Depends(require_soul_builder)
) -> HelperEngineOut:
    """Which engine answers the helper: an AI route an admin chose, or None (pAIring's own engine)."""
    return HelperEngineOut(route=await SoulHelperEngine(db).route())


@router.put("/helper/engine", response_model=HelperEngineOut)
async def set_helper_engine(
    body: HelperEngineIn, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
) -> HelperEngineOut:
    """Admins: the helper's engine from now on. A route must exist in Soul's AI gateway."""
    client = await SoulLink(db).client(getattr(request.app.state, "soul_transport", None))
    try:
        await SoulHelperEngine(db).choose(body.route, client, await SoulCaller.for_user(db, admin))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return HelperEngineOut(route=body.route or None)
