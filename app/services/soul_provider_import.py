"""Soul > AI gateway > Provider keys: reuse a key pAIring already has for the same AI service (Admin settings >
Connectors). The browser only asks "is there one?" and "import it"; pAIring reads its own key and sends it to Soul's
vault itself, so the key never passes through a browser. Importing again (when editing) replaces Soul's copy with
pAIring's current values."""

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.services import connector_config_service
from app.services.connectors.registry import get_connector
from app.services.soul_link import SoulCaller, SoulLink

# Soul provider -> (pAIring connector, {Soul field: pAIring field}).
IMPORTABLE: dict[str, tuple[str, dict[str, str]]] = {
    "openrouter": ("openrouter", {"api_key": "api_key"}),
    "groq": ("groq", {"api_key": "api_key"}),
    "gemini": ("gemini", {"api_key": "api_key"}),
    "xai": ("xai", {"api_key": "api_key"}),
    "anthropic": ("anthropic", {"api_key": "api_key"}),
    "nvidia": ("nvidia", {"api_key": "api_key"}),
    "digitalocean": ("digitalocean", {"api_key": "api_key"}),
    "cohere": ("cohere", {"api_key": "api_key"}),
    "cloudflare": ("cloudflare", {"account_id": "account_id", "api_key": "api_token"}),
    "azure_openai": ("azure", {"endpoint": "endpoint", "api_key": "api_key"}),
}


class ProviderImportError(Exception):
    pass


class SoulProviderImport:
    def __init__(self, db: AsyncSession, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._db = db
        self._transport = transport

    async def available(self, provider: str) -> dict:
        """Whether pAIring has every value Soul's provider needs; never the values themselves."""
        if provider not in IMPORTABLE:
            return {"available": False, "title": ""}
        connector_id, mapping = IMPORTABLE[provider]
        values = await connector_config_service.get_config(self._db, connector_id)
        title = get_connector(connector_id).display_name
        return {"available": all(values.get(field) for field in mapping.values()), "title": title}

    async def run(self, admin: User, provider: str, name: str, connection_id: str | None) -> httpx.Response:
        """Creates a Soul provider key from pAIring's values, or (connection_id) replaces that key's values."""
        if provider not in IMPORTABLE:
            raise ProviderImportError(f"pAIring has no connector for {provider!r}")
        connector_id, mapping = IMPORTABLE[provider]
        values = await connector_config_service.get_config(self._db, connector_id)
        fields = {soul_field: values.get(field, "") for soul_field, field in mapping.items()}
        if not all(fields.values()):
            raise ProviderImportError(
                f"pAIring's {get_connector(connector_id).display_name} connector isn't fully set up"
            )
        caller = await SoulCaller.for_user(self._db, admin)
        client = await SoulLink(self._db).client(self._transport)
        body = {"provider": provider, "name": name, "fields": fields}
        if connection_id:
            return await client.call("PUT", f"gateway/provider-keys/{connection_id}", caller, body)
        return await client.call("POST", "gateway/provider-keys", caller, body)
