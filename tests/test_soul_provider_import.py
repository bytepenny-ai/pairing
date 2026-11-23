"""services/soul_provider_import.py: a key pAIring has for an AI service goes to Soul's vault server to server."""

import json
from types import SimpleNamespace

import httpx
import pytest

from app.services import connector_config_cache, connector_config_service
from app.services.soul_link import SoulLink
from app.services.soul_provider_import import ProviderImportError, SoulProviderImport

ADMIN = SimpleNamespace(id="u-admin", username="dana", role="admin")


@pytest.fixture(autouse=True)
def fresh_cache():
    connector_config_cache._cache = {}
    yield
    connector_config_cache._cache = {}


@pytest.mark.asyncio
async def test_a_configured_connector_is_offered_and_sent_to_soul(db):
    await SoulLink(db).save("http://soul:8430", "tok")
    importer = SoulProviderImport(db)
    assert not (await importer.available("openrouter"))["available"]
    await connector_config_service.set_config(db, "openrouter", {"api_key": "or-secret", "models": ""})
    assert await importer.available("openrouter") == {"available": True, "title": "OpenRouter"}
    assert not (await importer.available("mistral"))["available"]  # pAIring has no Mistral connector

    sent: list[httpx.Request] = []

    def soul(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(201, json={"id": "c" * 32})

    importer = SoulProviderImport(db, httpx.MockTransport(soul))
    await importer.run(ADMIN, "openrouter", "OR", None)
    await importer.run(ADMIN, "openrouter", "OR", "c" * 32)
    assert (sent[0].method, sent[0].url.path) == ("POST", "/api/gateway/provider-keys")
    assert json.loads(sent[0].content) == {"provider": "openrouter", "name": "OR", "fields": {"api_key": "or-secret"}}
    assert (sent[1].method, sent[1].url.path) == ("PUT", "/api/gateway/provider-keys/" + "c" * 32)


@pytest.mark.asyncio
async def test_azure_maps_its_endpoint_and_a_half_set_connector_is_refused(db):
    await SoulLink(db).save("http://soul:8430", "tok")
    await connector_config_service.set_config(
        db, "azure", {"endpoint": "https://acme.openai.azure.com", "deployments": "gpt"}
    )
    with pytest.raises(ProviderImportError, match="isn't fully set up"):
        await SoulProviderImport(db).run(ADMIN, "azure_openai", "", None)  # no API key yet
    await connector_config_service.set_config(
        db, "azure", {"api_key": "az", "endpoint": "https://acme.openai.azure.com", "deployments": "gpt"}
    )
    sent: list[dict] = []

    def soul(request: httpx.Request) -> httpx.Response:
        sent.append(json.loads(request.content))
        return httpx.Response(201, json={"id": "d" * 32})

    await SoulProviderImport(db, httpx.MockTransport(soul)).run(ADMIN, "azure_openai", "Azure", None)
    assert sent[0]["fields"] == {"endpoint": "https://acme.openai.azure.com", "api_key": "az"}
