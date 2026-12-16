"""Smoke: the entry sets up, serves the panel and the loader, and unloads cleanly."""

from __future__ import annotations

from pathlib import Path

from helpers import setup_control_room
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant


async def test_setup_and_unload(hass: HomeAssistant, hass_client, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config={"views": [{"title": "Overview", "path": "overview", "cards": []}]})
    panels = hass.data["frontend_panels"]
    assert "control-room-center" in panels
    assert panels["control-room-center"].require_admin is True
    client = await hass_client()
    resp = await client.get("/control_room/loader.js")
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
