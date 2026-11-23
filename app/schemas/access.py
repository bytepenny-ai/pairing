"""Personal API keys and user groups (routers/access_admin.py). A key's value appears once, in ApiKeyCreated."""

from datetime import datetime

from pydantic import BaseModel, Field


class ApiKeyIn(BaseModel):
    name: str = Field("API key", max_length=100)


class ApiKeyOut(BaseModel):
    id: str
    name: str
    prefix: str
    created_at: datetime | None
    last_used_at: datetime | None


class ApiKeyCreated(BaseModel):
    key: ApiKeyOut
    secret: str
    note: str = "Shown once: pAIring keeps only a hash. Use it as Authorization: Bearer <key> on /v1."


class GroupIn(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    description: str = Field("", max_length=500)
    member_ids: list[str] = Field(default_factory=list)


class GroupOut(BaseModel):
    id: str
    name: str
    description: str
    member_ids: list[str]
