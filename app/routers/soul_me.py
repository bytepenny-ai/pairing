"""Soul for every user (the Automations page, automations*.js): a pass-through to Soul's /api/me, always as the
signed-in user, and the page OAuth providers send the browser back to after a sign-in."""

from urllib.parse import quote

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import User
from app.services.auth_service import PageAuth, get_current_user
from app.services.soul_link import SoulCaller
from app.services.soul_relay import ID, SoulAllowList, SoulRelay

router = APIRouter(prefix="/api/soul/me", tags=["soul"])
pages_router = APIRouter(tags=["soul"])

USER_CALLS = SoulAllowList(
    [
        ("GET", r"automations"),
        ("GET", r"runs"),
        ("GET", r"runs/search"),
        ("POST", r"runs"),
        ("GET", rf"runs/{ID}"),
        ("GET", r"approvals"),
        ("POST", rf"approvals/{ID}/(approve|reject)"),
        ("GET", r"connectors"),
        ("POST", r"connectors/\w+/test"),
        ("GET", r"connections"),
        ("POST", r"connections"),
        ("POST", r"connections/oauth/start"),
        ("DELETE", rf"connections/{ID}"),
        ("PUT", rf"connections/{ID}"),
        ("POST", rf"connections/{ID}/test"),
        ("GET", r"schedules"),
        ("POST", r"schedules"),
        ("DELETE", rf"schedules/{ID}"),
    ]
)


@router.get("/health", response_class=JSONResponse)
async def soul_health(
    request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)
) -> JSONResponse:
    """Whether Soul answers (the page shows a notice when it doesn't): 409 not linked, 502 not answering."""
    response = await SoulRelay(db, request).call("GET", "health", await SoulCaller.for_user(db, user))
    return JSONResponse(status_code=response.status_code, content=response.json() if response.content else None)


@router.api_route("/{path:path}", methods=["GET", "POST", "PUT", "DELETE"], response_class=JSONResponse)
async def call_soul_as_me(
    path: str, request: Request, db: AsyncSession = Depends(get_db), user: User = Depends(get_current_user)
) -> JSONResponse:
    return await SoulRelay(db, request).forward(
        f"me/{path}", await SoulCaller.for_user(db, user), USER_CALLS.prefixed("me/")
    )


@pages_router.get("/soul/oauth/callback", response_class=RedirectResponse)
async def oauth_callback(request: Request, db: AsyncSession = Depends(get_db)) -> RedirectResponse:
    """Where an OAuth provider sends the browser after a sign-in (the redirect URI to register at the provider).
    Passes code and state to Soul as the signed-in user: a personal sign-in must be finished by its owner, a company
    one by an admin. Then back to the page it started from, with the outcome."""
    auth = await PageAuth(request, db).resolve()
    if isinstance(user := auth.require_login(), RedirectResponse):
        return user
    params = request.query_params
    back = "/automations" if user.role != "admin" else "/soul"
    if params.get("error") or not params.get("code") or not params.get("state"):
        reason = params.get("error_description") or params.get("error") or "the sign-in was cancelled"
        return RedirectResponse(f"{back}?oauth_error={quote(reason[:300])}#connections", status_code=303)
    body = {"state": params["state"][:200], "code": params["code"][:4000]}
    try:
        response = await SoulRelay(db, request).call(
            "POST", "me/connections/oauth/finish", await SoulCaller.for_user(db, user), body
        )
    except HTTPException as exc:
        return RedirectResponse(f"{back}?oauth_error={quote(str(exc.detail)[:300])}#connections", status_code=303)
    try:
        answer = response.json() if response.content else {}
    except ValueError:
        answer = {}
    if response.status_code >= 400:
        detail = answer.get("detail", response.status_code)
        return RedirectResponse(f"{back}?oauth_error={quote(str(detail)[:300])}#connections", status_code=303)
    back = "/automations" if answer.get("owner_id") else "/soul"
    return RedirectResponse(f"{back}?oauth=connected#connections", status_code=303)
