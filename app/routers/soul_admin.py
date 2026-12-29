"""Admin > Soul: the link settings, and the admins' pass-through to Soul's admin API for the Soul page (soul*.js).
Users' calls go through routers/soul_me.py instead."""

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.schemas.soul import (
    MatricxonSyncIn,
    MatricxonSyncOut,
    NodeUnsealOut,
    ProviderImportIn,
    ProviderImportState,
    SoulLinkState,
    SoulLinkUpdate,
    UnsealAllIn,
)
from app.services.auth_service import require_admin, require_soul_builder
from app.services.soul_link import SoulCaller, SoulLink, SoulNotLinkedError
from app.services.soul_matricxon_sync import SoulMatricxonSync, SyncError
from app.services.soul_provider_import import ProviderImportError, SoulProviderImport
from app.services.soul_relay import ID, SoulAllowList, SoulRelay
from app.services.soul_unseal_all import SoulUnsealAll

router = APIRouter(prefix="/api/soul", tags=["soul"])

ADMIN_CALLS = SoulAllowList(
    [
        ("GET", r"health"),
        ("GET", r"vault"),
        ("GET", r"vault/auto"),
        ("PUT", r"vault/auto"),
        ("DELETE", r"vault/auto"),
        ("GET", r"nodes"),
        ("POST", r"vault/(initialize|unseal|seal|passphrase)"),
        ("GET", r"connectors"),
        ("POST", r"connectors/\w+/test"),
        ("GET", r"connections"),
        ("POST", r"connections"),
        ("POST", r"connections/oauth/start"),
        ("DELETE", rf"connections/{ID}"),
        ("PUT", rf"connections/{ID}"),
        ("POST", rf"connections/{ID}/test"),
        ("GET", r"workflows"),
        ("GET", r"workflows/[\w .\-]+"),
        ("POST", r"workflows"),
        ("DELETE", r"workflows/[\w .\-]+"),
        ("GET", r"published"),
        ("PUT", r"published/[\w .\-]+"),
        ("DELETE", r"published/[\w .\-]+"),
        ("GET", r"runs"),
        ("POST", r"runs"),
        ("GET", r"runs/search"),
        ("GET", rf"runs/{ID}"),
        ("POST", rf"runs/{ID}/replay"),
        ("DELETE", rf"runs/{ID}"),
        ("POST", r"runs/clear"),
        ("GET", r"audit"),
        ("GET", r"audit/(actions|retention|trail)"),
        ("PUT", r"audit/retention"),
        ("POST", r"audit/(verify|archive-now)"),
        ("GET", r"gateway/(routes|keys|usage|provider-types)"),
        ("POST", r"gateway/provider-keys(/test)?"),
        ("PUT", rf"gateway/provider-keys/{ID}"),
        ("GET", rf"gateway/provider-keys/{ID}/models"),
        ("POST", r"gateway/(routes|keys)"),
        ("POST", r"gateway/route-rename"),  # what named the route follows
        ("DELETE", r"gateway/routes/[\w.:/@\-]+"),
        ("DELETE", rf"gateway/keys/{ID}"),
        ("PUT", rf"gateway/keys/{ID}"),
        ("POST", rf"gateway/keys/{ID}/new-value"),
        ("GET", r"gateway/budgets"),
        ("GET", r"approvals"),
        ("POST", rf"approvals/{ID}/(approve|reject)"),
        ("GET", r"mcp-servers"),
        ("POST", r"mcp-servers(/test)?"),
        ("PUT", rf"mcp-servers/{ID}"),
        ("POST", rf"mcp-servers/{ID}/(approve|check|disable)"),
        ("DELETE", rf"mcp-servers/{ID}"),
        ("PUT", r"gateway/budgets/workflows/[\w .\-]+"),
        ("GET", r"triggers"),
        ("POST", r"triggers"),
        ("POST", rf"triggers/{ID}/(enable|disable)"),
        ("DELETE", rf"triggers/{ID}"),
        ("PUT", rf"triggers/{ID}"),
    ]
)


@router.get("/link", response_model=SoulLinkState)
async def get_link(db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)) -> SoulLinkState:
    return await SoulLink(db).state()


@router.put("/link", response_model=SoulLinkState)
async def set_link(
    body: SoulLinkUpdate, db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)
) -> SoulLinkState:
    return await SoulLink(db).save(body.url, body.token)


@router.post("/unseal-all", response_model=list[NodeUnsealOut])
async def unseal_all(
    body: UnsealAllIn, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
) -> list[NodeUnsealOut]:
    """Unseals every sealed Soul node with one passphrase (services/soul_unseal_all.py)."""
    payload = {"passphrase": body.passphrase, "recovery_key": body.recovery_key}
    try:
        results = await SoulUnsealAll(db, getattr(request.app.state, "soul_transport", None)).run(admin, payload)
    except SoulNotLinkedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return [NodeUnsealOut.model_validate(vars(r)) for r in results]


@router.get("/provider-import/{provider}", response_model=ProviderImportState)
async def provider_import_state(
    provider: str, db: AsyncSession = Depends(get_db), _admin: User = Depends(require_admin)
) -> ProviderImportState:
    """Whether pAIring has a key for this Soul provider (services/soul_provider_import.py)."""
    return ProviderImportState(**await SoulProviderImport(db).available(provider))


@router.post("/provider-import", response_class=JSONResponse)
async def provider_import(
    body: ProviderImportIn, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
) -> JSONResponse:
    """Sends pAIring's key for this provider to Soul's vault (new key, or replacing connection_id's values)."""
    importer = SoulProviderImport(db, getattr(request.app.state, "soul_transport", None))
    try:
        response = await importer.run(admin, body.provider, body.name, body.connection_id)
    except ProviderImportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except SoulNotLinkedError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    if response.status_code == 401:  # Soul refused pAIring's token: not the user's session (no login redirect)
        raise HTTPException(status_code=409, detail="Soul refused pAIring's API token: check Soul > Connect.")
    return JSONResponse(status_code=response.status_code, content=response.json() if response.content else None)


@router.post("/matricxon-sync", response_model=MatricxonSyncOut)
async def matricxon_sync(
    body: MatricxonSyncIn, request: Request, db: AsyncSession = Depends(get_db), admin: User = Depends(require_admin)
) -> MatricxonSyncOut:
    """Soul > AI gateway: a route for every Matricxon chat model (services/soul_matricxon_sync.py)."""
    try:
        result = await SoulMatricxonSync(db, getattr(request.app.state, "soul_transport", None)).run(
            admin, body.only_if_changed
        )
    except SyncError as exc:
        raise HTTPException(status_code=409, detail=str(exc)) from exc
    return MatricxonSyncOut.model_validate(vars(result))


@router.api_route("/call/{path:path}", methods=["GET", "POST", "PUT", "DELETE"], response_class=JSONResponse)
async def call_soul(
    path: str, request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(require_soul_builder)
) -> JSONResponse:
    """Admins and builders; Soul refuses a builder the admin-only parts (vault, gateway, publishing, audit)."""
    return await SoulRelay(db, request).forward(path, await SoulCaller.for_user(db, user), ADMIN_CALLS)
