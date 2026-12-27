"""Smoke: the entry sets up, serves the panel and the loader, and unloads cleanly."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re

from helpers import setup_control_room, unload
from homeassistant.components.frontend import DATA_EXTRA_MODULE_URL
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant


async def test_setup_and_unload(hass: HomeAssistant, hass_client, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config={"views": [{"title": "Overview", "path": "overview", "cards": []}]})
    panels = hass.data["frontend_panels"]
    assert "control-room-center" in panels
    assert panels["control-room-center"].require_admin is True
    # every page runs the loader from /api/ (Home Assistant's service worker never serves /api/ from its cache)
    assert "/api/control_room/loader.js" in hass.data[DATA_EXTRA_MODULE_URL].urls
    client = await hass_client()
    for url in ("/api/control_room/loader.js", "/control_room/loader.js"):  # the old address keeps working
        resp = await client.get(url)
        assert resp.status == 200
        text = await resp.text()
        assert "runtime.boot(info)" in text and resp.headers["Cache-Control"] == "no-store"
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "control_room/info"})
    msg = await ws.receive_json()
    assert msg["success"], msg
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.NOT_LOADED
    assert "control-room-center" not in hass.data.get("frontend_panels", {})
    assert "/api/control_room/loader.js" not in hass.data[DATA_EXTRA_MODULE_URL].urls


async def test_earlier_frontend_copies_stay_served(hass: HomeAssistant, hass_client_no_auth, tmp_path: Path) -> None:
    """After an update a browser's service worker may hand out the previous SDK or loader once: the files it points to
    must still be there, whole. The last two earlier copies stay served (no login, like /local/); older ones and
    leftovers of an interrupted copy go."""
    hass.config.config_dir = str(tmp_path)
    cache = Path(hass.config.cache_path("control_room"))
    for age, name in enumerate(["aaaaaaaaaa", "bbbbbbbbbb", "cccccccccc"]):
        (cache / name / "core").mkdir(parents=True)
        (cache / name / "core" / "runtime.js").write_text(f"// {name}\n")
        os.utime(cache / name, (1_000_000 + age, 1_000_000 + age))
    (cache / "dddddddddd.part").mkdir()
    entry = await setup_control_room(hass)
    digest = entry.runtime_data.server.digest
    assert sorted(p.name for p in cache.iterdir()) == sorted([digest, "bbbbbbbbbb", "cccccccccc"])

    client = await hass_client_no_auth()
    resp = await client.get("/control_room_static/v/cccccccccc/core/runtime.js")
    assert resp.status == 200 and "cccccccccc" in await resp.text()
    assert (await client.get("/control_room_static/v/aaaaaaaaaa/core/runtime.js")).status == 404
    resp = await client.get(f"/control_room_static/v/{digest}/core/runtime.js")
    assert resp.status == 200 and "max-age" in resp.headers["Cache-Control"]
    loader = await (await client.get("/api/control_room/loader.js")).text()
    assert f"/control_room_static/v/{digest}" in loader

    # a reload in the same run keeps what it already serves
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert (await client.get("/control_room_static/v/bbbbbbbbbb/core/runtime.js")).status == 200
    await unload(hass, entry)


async def test_a_page_asks_for_everything_at_once(hass: HomeAssistant, hass_client_no_auth, tmp_path: Path) -> None:
    """The loader names every file the runtime and the card libraries import, and nothing of the Center's; a browser that
    takes gzip gets it. A file found only after another one arrived costs a phone a round trip each time."""
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass)
    client = await hass_client_no_auth()
    loader = await (await client.get("/api/control_room/loader.js")).text()
    files = json.loads(re.search(r"^const files = (\[.*\]);$", loader, re.M)[1])
    root = entry.runtime_data.server.root
    services = {f"services/{p.name}" for p in (root / "services").glob("*.js")}
    editor = "libraries/dashboard/kit/editor.js"  # only wanted once someone edits a card
    pack = {p.relative_to(root).as_posix() for p in (root / "libraries/dashboard").rglob("*.js")} - {editor}
    assert files[0] == "core/runtime.js"
    assert services | pack | {"sdk/index.js", "vendor/lit.js", "core/commands.js", "libraries/core/index.js"} <= set(files)
    assert not [f for f in files if f.startswith("panel/") or f == editor]
    assert len(files) == len(set(files)) and all((root / f).is_file() for f in files)

    url = f"/control_room_static/v/{entry.runtime_data.server.digest}/vendor/lit.js"
    resp = await client.get(url, headers={"Accept-Encoding": "gzip"})
    assert resp.status == 200 and resp.headers["Content-Encoding"] == "gzip"
    assert int(resp.headers["Content-Length"]) < (root / "vendor/lit.js").stat().st_size / 2
    assert await resp.text() == (root / "vendor/lit.js").read_text()
    plain = await client.get(url, headers={"Accept-Encoding": "identity"})
    assert "Content-Encoding" not in plain.headers
