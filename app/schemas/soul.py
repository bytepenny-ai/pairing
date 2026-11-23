"""The link to a Soul server (services/soul_link.py, routers/soul_admin.py)."""

from pydantic import BaseModel, Field


class SoulLinkState(BaseModel):
    url: str
    token_set: bool


class SoulLinkUpdate(BaseModel):
    url: str = Field(max_length=500, pattern=r"^(https?://\S+)?$")
    token: str | None = Field(None, max_length=500)  # None keeps the saved token, "" removes it


class MatricxonSyncIn(BaseModel):
    only_if_changed: bool = False


class MatricxonSyncOut(BaseModel):
    changed: bool
    nodes: int
    models: list[str]
    with_tools: list[str]  # can call tools: what an agent step needs
    removed: list[str]
    key: bool  # Matricxon asks for an API key, and Soul's vault now holds it
    short_names: dict[str, str] = {}  # model -> its short route name
    unreachable: list[str] = []  # Matricxon nodes that didn't answer
    synced_at: str = ""  # when the nodes were last asked


class UnsealAllIn(BaseModel):
    passphrase: str | None = Field(None, max_length=1000)
    recovery_key: str | None = Field(None, max_length=200)


class NodeUnsealOut(BaseModel):
    node: str
    ok: bool
    detail: str


class ProviderImportState(BaseModel):
    available: bool  # pAIring has every value Soul's provider needs
    title: str  # pAIring's connector name


class ProviderImportIn(BaseModel):
    provider: str = Field(max_length=50)
    name: str = Field("", max_length=200)
    connection_id: str | None = Field(None, pattern=r"^[0-9a-f]{32}$")  # replace this key's values
