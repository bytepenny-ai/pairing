"""services/soul_matricxon_sync.py: Matricxon's chat models become Soul gateway routes, spread over the nodes with the
others as fallbacks; the key goes to Soul's vault; later syncs replace only what they made."""

import json
from types import SimpleNamespace

import httpx
import pytest

from app.schemas.matricxon_server_config import MatricxonServerConfig
from app.services import settings_service
from app.services.soul_link import SoulLink
from app.services.soul_matricxon_sync import SoulMatricxonSync, SyncError

ADMIN = SimpleNamespace(id="u-admin", username="dana", role="admin")


class World:
    """Two Matricxon nodes and a Soul, all faked."""

    def __init__(self) -> None:
        self.models = [
            {"name": "qwen3-8b", "capabilities": ["completion", "tools"]},
            {"name": "gemma-4b", "capabilities": ["completion"]},
            {"name": "bge-m3", "capabilities": ["embedding"]},
        ]
        self.routes: dict[str, dict] = {}
        self.connections: dict[str, dict] = {}
        self.sealed = False
        self.tag_calls: list[httpx.Request] = []
        self.per_host: dict[str, list[dict]] = {}  # a node's own models (default: self.models)
        self.down: set[str] = set()

    def handle(self, request: httpx.Request) -> httpx.Response:
        path, method = request.url.path, request.method
        if path == "/api/tags":
            self.tag_calls.append(request)
            host = f"http://{request.url.host}:{request.url.port}"
            if host in self.down:
                raise httpx.ConnectError("down", request=request)
            return httpx.Response(200, json={"models": self.per_host.get(host, self.models)})
        if path == "/api/connections" and method == "GET":
            return httpx.Response(200, json=list(self.connections.values()))
        if path == "/api/gateway/provider-keys" and method == "POST":
            if self.sealed:
                return httpx.Response(423, json={"detail": "sealed"})
            body = json.loads(request.content)
            made = {
                "id": f"c{len(self.connections) + 1:031d}",
                "name": body["name"],
                "fields": body["fields"],
                "meta": {"provider": body["provider"], "address": body["fields"]["address"]},
            }
            self.connections[made["id"]] = made
            return httpx.Response(201, json=made)
        if path == "/api/connections" and method == "POST":
            if self.sealed:
                return httpx.Response(423, json={"detail": "sealed"})
            made = {"id": f"c{len(self.connections) + 1:031d}", **json.loads(request.content)}
            self.connections[made["id"]] = made
            return httpx.Response(201, json=made)
        if path.startswith("/api/connections/") and method == "DELETE":
            self.connections.pop(path.rsplit("/", 1)[1], None)
            return httpx.Response(204)
        if path == "/api/gateway/routes" and method == "GET":
            return httpx.Response(200, json=list(self.routes.values()))
        if path == "/api/gateway/routes" and method == "POST":
            route = json.loads(request.content)
            self.routes[route["name"]] = route
            return httpx.Response(200, json=route)
        if path.startswith("/api/gateway/routes/") and method == "DELETE":
            name = path.removeprefix("/api/gateway/routes/")  # names may hold slashes
            return httpx.Response(204 if self.routes.pop(name, None) else 404)
        return httpx.Response(404)


@pytest.fixture
async def world(db):
    world = World()
    await SoulLink(db).save("http://soul:8430", "tok")
    config = MatricxonServerConfig(mode="remote", remote_hosts=["http://mx1:8420", "http://mx2:8420"], api_key="mx-key")
    await settings_service.set_matricxon_server_config(db, config)
    return world


@pytest.mark.asyncio
async def test_models_become_spread_routes_with_fallbacks_and_the_key_goes_to_the_vault(db, world):
    sync = SoulMatricxonSync(db, httpx.MockTransport(world.handle))
    result = await sync.run(ADMIN)
    assert (result.nodes, result.models, result.with_tools, result.key) == (
        2,
        ["gemma-4b", "qwen3-8b"],
        ["qwen3-8b"],
        True,
    )
    assert world.tag_calls[0].headers["authorization"] == "Bearer mx-key"
    assert set(world.routes) == {"gemma-4b", "qwen3-8b"}  # one route per model
    for model in ("gemma-4b", "qwen3-8b"):
        main = world.routes[model]
        hosts = {main["base_url"], *main["extra_urls"]}
        assert hosts == {"http://mx1:8420/v1", "http://mx2:8420/v1"} and main["fallbacks"] == []
    gemma = world.routes["gemma-4b"]
    assert "bge-m3" not in world.routes  # not a chat model
    [connection] = world.connections.values()
    assert connection["fields"]["api_key"] == "mx-key" and connection["meta"]["provider"] == "matricxon"
    assert gemma["connection_id"] == connection["id"]


@pytest.mark.asyncio
async def test_a_later_sync_changes_only_what_changed(db, world):
    sync = SoulMatricxonSync(db, httpx.MockTransport(world.handle))
    await sync.run(ADMIN)
    world.routes["mine"] = {"name": "mine"}  # an admin's own route
    world.routes["qwen3-8b"] |= {"thinking": True, "settings": {"temperature": 0.2}}  # chosen by an admin: kept
    asked = len(world.tag_calls)
    quiet = await sync.run(ADMIN, only_if_changed=True)
    assert not quiet.changed and len(world.tag_calls) == asked  # the page opening asks no node
    assert quiet.models == ["gemma-4b", "qwen3-8b"] and quiet.synced_at  # the last sync's summary
    qwen_before = {name: dict(route) for name, route in world.routes.items() if name.startswith("qwen3-8b")}
    world.models = world.models[:1]  # gemma removed from Matricxon
    assert not (await sync.run(ADMIN, only_if_changed=True)).changed  # models: picked up by the button
    result = await sync.run(ADMIN)
    assert result.changed and result.removed == ["gemma-4b"]
    assert set(world.routes) == set(qwen_before) | {"mine"} and len(qwen_before) == 1
    assert all(world.routes[name] == route for name, route in qwen_before.items())  # qwen's nodes didn't move
    assert len(world.connections) == 1  # same key: the same connection


@pytest.mark.asyncio
async def test_a_sealed_vault_is_a_clear_error(db, world):
    world.sealed = True
    with pytest.raises(SyncError, match="unseal"):
        await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
    first_time = await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN, only_if_changed=True)
    assert not first_time.changed  # never synced yet: the page's quiet check does nothing


def test_the_admin_relay_lets_slashed_model_routes_be_deleted():
    from app.routers.soul_admin import ADMIN_CALLS

    assert ADMIN_CALLS.allows("DELETE", "gateway/routes/hf.co/unsloth/Qwen3.5-4B-GGUF:Qwen3.5-4B-Q4_K_M@mx1:8420")
    assert not ADMIN_CALLS.allows("DELETE", "gateway/routes/../vault")


def test_short_names_drop_the_path_and_quantization_and_never_clash():
    from app.services.soul_matricxon_sync import ShortNames

    models = [
        "hf.co/unsloth/Qwen3.5-4B-GGUF:Qwen3.5-4B-Q4_K_M",
        "hf.co/ggml-org/SmolVLM2-2.2B-Instruct-GGUF:SmolVLM2-2.2B-Instruct-Q8_0",
        "qwen3:8b",
        "a/x/Model-7B-Q4_0",
        "b/y/Model-7B-Q8_0",
    ]
    assert ShortNames.for_models(models) == {
        "hf.co/unsloth/Qwen3.5-4B-GGUF:Qwen3.5-4B-Q4_K_M": "qwen3.5-4b",
        "hf.co/ggml-org/SmolVLM2-2.2B-Instruct-GGUF:SmolVLM2-2.2B-Instruct-Q8_0": "smolvlm2-2.2b-instruct",
    }  # qwen3:8b is short already; the two Model-7B would clash, so they keep their full names


@pytest.mark.asyncio
async def test_a_model_with_a_short_name_gets_only_the_short_route(db, world):
    full = "hf.co/unsloth/Qwen3.5-4B-GGUF:Qwen3.5-4B-Q4_K_M"
    world.models = [{"name": full, "capabilities": ["completion", "tools"]}]
    sync = SoulMatricxonSync(db, httpx.MockTransport(world.handle))
    result = await sync.run(ADMIN)
    assert result.short_names == {full: "qwen3.5-4b"}
    assert set(world.routes) == {"qwen3.5-4b"}
    assert world.routes["qwen3.5-4b"]["model"] == full and full not in world.routes
    world.models = []
    removed = (await sync.run(ADMIN)).removed
    assert "qwen3.5-4b" in removed and not world.routes


@pytest.mark.asyncio
async def test_a_local_matricxon_is_refused_when_soul_is_on_another_machine(db, world):
    config = MatricxonServerConfig(mode="local", api_key="mx-key")
    await settings_service.set_matricxon_server_config(db, config)
    with pytest.raises(SyncError, match="remote mode"):
        await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
    assert world.tag_calls == [] and world.routes == {}
    await SoulLink(db).save("http://127.0.0.1:8430", "tok")  # Soul on pAIring's machine: localhost is fine
    result = await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
    assert result.changed and world.routes["gemma-4b"]["base_url"] == "http://localhost:8420/v1"


@pytest.mark.asyncio
async def test_a_changed_node_list_syncs_when_the_page_opens(db, world):
    sync = SoulMatricxonSync(db, httpx.MockTransport(world.handle))
    await sync.run(ADMIN)
    three = ["http://mx1:8420", "http://mx2:8420", "http://mx3:8420"]
    await settings_service.set_matricxon_server_config(
        db, MatricxonServerConfig(mode="remote", remote_hosts=three, api_key="mx-key")
    )
    result = await sync.run(ADMIN, only_if_changed=True)
    assert result.changed and result.nodes == 3
