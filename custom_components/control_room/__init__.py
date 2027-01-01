"""Control Room: the control, organization and configuration center for a Home Assistant dashboard.

It manages an existing dashboard in place (the one chosen at setup; changeable on the Settings page). It adds:
- the Control Room Center, a sidebar page for administrators: the Board (the dashboard drawn with its own cards, and
  the to-do list), the cards you can add, and settings. Its code is ES modules: services that each own one kind of action, talking only
  through one coordinator;
- a small loader on every frontend page, so the coordinator and the card libraries also work on dashboards;
- what the cards share across the home: quieted alarms, the operator log and timed actions (home/);
- the maintenance utility: `sensor.control_room_maintenance` kept current by the maintenance engine;
- the actions `control_room.scan` and `control_room.backup_dashboard`.

What the Center changes in the dashboard goes through Home Assistant's own dashboard API, after a backup.
"""

from __future__ import annotations

import json
import logging
from pathlib import Path
from typing import Any

from homeassistant.components import frontend, panel_custom
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.typing import ConfigType

from . import services, talk, websocket_api, websocket_home
from .backups import Backups
from .const import DOMAIN, LOADER_URL, PANEL_FILE, PANEL_URL, SIGNAL_SETTINGS, WEBCOMPONENT
from .data import DATA_KEY, ControlRoomData
from .frontend_server import FrontendServer
from .home import HomeMemory, Later
from .libraries import LibraryRegistry
from .maintenance import MaintenanceEngine
from .store import ControlRoomStore

_LOGGER = logging.getLogger(__name__)

CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)
PLATFORMS: list[Platform] = [Platform.SENSOR]

type ControlRoomConfigEntry = ConfigEntry[ControlRoomData]

RESCAN_SETTINGS = (
    "dashboard",
    "parked_label",
    "ignore_device_integrations",
    "unavailable_ignore_integrations",
    "unavailable_ignore_domains",
    "unavailable_ignore_labels",
    "unavailable_ignore_entities",
    "exclude_paths",
    "slow_template_ms",
)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Register the websocket commands and the actions."""
    websocket_api.async_register(hass)
    websocket_home.async_register(hass)
    talk.async_register(hass)
    services.async_register(hass)
    return True


def _version_here() -> str:
    """The version of the files on disk: an update of the cards alone is in use after a reload, without a restart."""
    return str(json.loads((Path(__file__).parent / "manifest.json").read_text(encoding="utf-8"))["version"])


async def async_setup_entry(hass: HomeAssistant, entry: ControlRoomConfigEntry) -> bool:
    """Serve the Center and the loader, scan the card libraries and start the maintenance engine."""
    version = await hass.async_add_executor_job(_version_here)
    store = ControlRoomStore(hass)
    await store.async_load(entry)
    server = FrontendServer(hass)
    await server.async_prepare()
    libraries = LibraryRegistry(hass, server, store)
    await libraries.async_scan()
    home = HomeMemory(hass)
    await home.async_load()
    data = ControlRoomData(
        entry_id=entry.entry_id,
        version=version,
        store=store,
        server=server,
        libraries=libraries,
        backups=Backups(hass, store),
        engine=MaintenanceEngine(hass, store),
        home=home,
        later=Later(hass, home),
    )
    hass.data[DATA_KEY] = data
    entry.runtime_data = data
    await _async_register_panel(hass, data)
    frontend.add_extra_js_url(hass, LOADER_URL)
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    await data.engine.async_start()
    data.later.async_start()

    @callback
    def _settings_changed(before: dict[str, Any], after: dict[str, Any]) -> None:
        if any(before.get(key) != after.get(key) for key in RESCAN_SETTINGS):
            hass.async_create_background_task(
                data.engine.async_scan(templates=before.get("dashboard") != after.get("dashboard")),
                "control_room settings rescan",
            )
        if before.get("panel_title") != after.get("panel_title") or before.get("panel_icon") != after.get("panel_icon"):
            hass.async_create_task(_async_register_panel(hass, data))

    entry.async_on_unload(async_dispatcher_connect(hass, SIGNAL_SETTINGS, _settings_changed))
    return True


async def _async_register_panel(hass: HomeAssistant, data: ControlRoomData) -> None:
    """Put the Center in the sidebar (administrators only), replacing any earlier registration."""
    frontend.async_remove_panel(hass, PANEL_URL, warn_if_unknown=False)
    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL,
        webcomponent_name=WEBCOMPONENT,
        sidebar_title=data.store.settings.get("panel_title"),
        sidebar_icon=data.store.settings.get("panel_icon"),
        module_url=f"{data.server.base}/{PANEL_FILE}",
        require_admin=True,
        config={"version": data.version, "digest": data.server.digest, "base": data.server.base},
    )


async def async_unload_entry(hass: HomeAssistant, entry: ControlRoomConfigEntry) -> bool:
    """Take the Center and the loader away and stop the engine."""
    unloaded = await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
    if unloaded:
        await entry.runtime_data.engine.async_stop()
        entry.runtime_data.later.async_stop()
        await entry.runtime_data.home.async_flush()
        frontend.async_remove_panel(hass, PANEL_URL, warn_if_unknown=False)
        frontend.remove_extra_js_url(hass, LOADER_URL)
        hass.data.pop(DATA_KEY, None)
    return unloaded
