"""Helpers shared by the Python tests."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.setup import async_setup_component
from pytest_homeassistant.common import MockConfigEntry

DOMAIN = "control_room"
FIXTURES = Path(__file__).parent.parent / "fixtures"


def fixture(name: str) -> Any:
    return json.loads((FIXTURES / name).read_text(encoding="utf-8"))


async def setup_control_room(hass: HomeAssistant, dashboard: str = "control-room", config: dict | None = None) -> MockConfigEntry:
    """http + lovelace up, a storage dashboard (with a config if given), then Control Room."""
    assert await async_setup_component(hass, "http", {})
    assert await async_setup_component(hass, "lovelace", {})
    await hass.async_block_till_done()
    if config is not None:
        await create_dashboard(hass, dashboard, config)
    entry = MockConfigEntry(domain=DOMAIN, title="Control Room", data={"dashboard": dashboard})
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


async def create_dashboard(hass: HomeAssistant, url_path: str, config: dict) -> None:
    """A storage dashboard as Home Assistant's own UI makes it, with a saved config."""
    from homeassistant.components.lovelace import LOVELACE_DATA
    from homeassistant.components.lovelace.dashboard import LovelaceStorage

    data = hass.data[LOVELACE_DATA]
    if url_path not in data.dashboards:
        item = {
            "id": url_path.replace("-", "_"),
            "url_path": url_path,
            "title": "Control Room",
            "mode": "storage",
            "icon": "mdi:monitor-dashboard",
            "show_in_sidebar": True,
            "require_admin": False,
        }
        data.dashboards[url_path] = LovelaceStorage(hass, item)
    await data.dashboards[url_path].async_save(config)


async def unload(hass: HomeAssistant, entry: MockConfigEntry) -> None:
    """Unload, so no timer of the engine outlives the test."""
    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
