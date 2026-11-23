"""services/soul_matricxon_sync.py with several nodes: every node is asked, a model's route holds only the nodes that
have it (down nodes last), and only "no node answered" is an error."""

import httpx
import pytest

from app.services.soul_matricxon_sync import SoulMatricxonSync, SyncError
from tests.test_soul_matricxon_sync import ADMIN, world  # noqa: F401 (the fixture)

QWEN = {"name": "qwen3-8b", "capabilities": ["completion", "tools"]}
GEMMA = {"name": "gemma-4b", "capabilities": ["completion"]}


def nodes_of(route: dict) -> list[str]:
    return [route["base_url"], *route["extra_urls"]]


@pytest.mark.asyncio
async def test_a_model_routes_only_to_the_nodes_that_have_it(db, world):  # noqa: F811
    world.per_host = {"http://mx1:8420": [QWEN, GEMMA], "http://mx2:8420": [QWEN]}
    result = await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
    assert result.models == ["gemma-4b", "qwen3-8b"] and result.unreachable == []
    assert nodes_of(world.routes["gemma-4b"]) == ["http://mx1:8420/v1"]
    assert sorted(nodes_of(world.routes["qwen3-8b"])) == ["http://mx1:8420/v1", "http://mx2:8420/v1"]


@pytest.mark.asyncio
async def test_models_only_on_the_second_node_get_a_route_too(db, world):  # noqa: F811
    world.per_host = {"http://mx1:8420": [QWEN], "http://mx2:8420": [GEMMA]}
    await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
    assert nodes_of(world.routes["gemma-4b"]) == ["http://mx2:8420/v1"]


@pytest.mark.asyncio
async def test_a_down_node_is_kept_last_and_reported(db, world):  # noqa: F811
    world.down = {"http://mx2:8420"}
    sync = SoulMatricxonSync(db, httpx.MockTransport(world.handle))
    result = await sync.run(ADMIN)
    assert result.unreachable == ["http://mx2:8420"]
    for route in world.routes.values():
        assert nodes_of(route) == ["http://mx1:8420/v1", "http://mx2:8420/v1"]  # the down node only as a last choice
    world.down = set()
    assert (await sync.run(ADMIN)).unreachable == []  # back up: the button makes the routes again


@pytest.mark.asyncio
async def test_no_node_answering_is_an_error(db, world):  # noqa: F811
    world.down = {"http://mx1:8420", "http://mx2:8420"}
    with pytest.raises(SyncError, match="No Matricxon node answered"):
        await SoulMatricxonSync(db, httpx.MockTransport(world.handle)).run(ADMIN)
