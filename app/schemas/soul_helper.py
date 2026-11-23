"""The Soul helper's request and answer (services/soul_helper.py)."""

from typing import Any, Literal

from pydantic import BaseModel, Field

REQUEST_MAX = 12000  # soul_helper.js says so before sending


class HelperTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(max_length=20000)


class SoulHelperIn(BaseModel):
    request: str = Field(min_length=3, max_length=REQUEST_MAX)  # a detailed request (steps, accounts) fits
    draft: dict[str, Any] | None = None  # the draft being changed, for follow-ups ("also post to #ops")
    history: list[HelperTurn] = Field(default_factory=list, max_length=10)


class SoulHelperOut(BaseModel):
    summary: str = ""
    plan: list[str] = []
    prerequisites: list[str] = []
    workflow: dict[str, Any] | None = None  # {"name", "definition"}
    trigger: dict[str, Any] | None = None  # {"kind", "config"}
    questions: list[str] = []
    problems: list[str] = []  # what Soul's check still found; placeholders for accounts to connect are expected
    model: str = ""
    connectors: list[str] = []
    recipes: list[str] = []


class HelperEngineIn(BaseModel):
    route: str | None = Field(None, max_length=200)  # an AI route in Soul's gateway; None: pAIring's own engine


class HelperEngineOut(BaseModel):
    route: str | None = None
