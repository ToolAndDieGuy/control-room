"""Websocket commands the Center's services use (`control_room/...`).

Everything but `control_room/info` is for administrators only. The commands read and keep Control Room's own data;
the dashboard itself is only read here (maintenance) and is written by the Center through Home Assistant's own
`lovelace/config/save`.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.const import __version__ as HA_VERSION
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.dispatcher import async_dispatcher_connect, async_dispatcher_send
import voluptuous as vol

from . import lovelace_source
from .const import LOADER_URL, PANEL_URL, SDK_URL, SIGNAL_REPORT, SIGNAL_SETTINGS
from .data import DATA_KEY, ControlRoomData

REASON = vol.All(str, vol.Length(min=1, max=200))
URL_PATH = vol.All(str, vol.Length(min=1, max=100))


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register every command (once, from async_setup)."""
    for command in (
        ws_info,
        ws_settings_get,
        ws_settings_update,
        ws_dashboards_list,
        ws_libraries_list,
        ws_libraries_set_enabled,
        ws_libraries_rescan,
        ws_maintenance_report,
        ws_maintenance_subscribe,
        ws_maintenance_baseline,
        ws_backups_list,
        ws_backups_create,
        ws_backups_get,
        ws_backups_delete,
    ):
        websocket_api.async_register_command(hass, command)


def _data(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> ControlRoomData | None:
    data = hass.data.get(DATA_KEY)
    if data is None:
        connection.send_error(msg["id"], "not_loaded", "Control Room is not loaded")
    return data


@websocket_api.websocket_command({vol.Required("type"): "control_room/info"})
@callback
def ws_info(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Versions and addresses (any logged-in person: the dashboard cards ask)."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(
        msg["id"],
        {
            "version": data.version,
            "digest": data.server.digest,
            "static_base": data.server.base,
            "panel_url": f"/{PANEL_URL}",
            "loader_url": LOADER_URL,
            "sdk_url": SDK_URL,
            "dashboard": data.store.settings.get("dashboard"),
            "ha_version": HA_VERSION,
            "libraries_path": str(data.libraries.user_root),
            "backups_path": str(data.backups.dir),
        },
    )


@websocket_api.websocket_command({vol.Required("type"): "control_room/settings/get"})
@websocket_api.require_admin
@callback
def ws_settings_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The settings."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], data.store.settings)


@websocket_api.websocket_command({vol.Required("type"): "control_room/settings/update", vol.Required("changes"): dict})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_settings_update(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Change settings (validated as a whole; nothing is kept if they don't validate)."""
    if (data := _data(hass, connection, msg)) is None:
        return
    before = dict(data.store.settings)
    try:
        settings = data.store.update_settings(msg["changes"])
    except vol.Invalid as err:
        connection.send_error(msg["id"], "invalid_format", str(err))
        return
    async_dispatcher_send(hass, SIGNAL_SETTINGS, before, settings)
    connection.send_result(msg["id"], settings)


@websocket_api.websocket_command({vol.Required("type"): "control_room/dashboards/list"})
@websocket_api.require_admin
@callback
def ws_dashboards_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Every dashboard (to choose the managed one)."""
    connection.send_result(msg["id"], lovelace_source.list_dashboards(hass))


@websocket_api.websocket_command({vol.Required("type"): "control_room/libraries/list"})
@websocket_api.require_admin
@callback
def ws_libraries_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The card libraries found, with their state."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], [data.libraries.as_dict(lib) for lib in data.libraries.libraries.values()])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/libraries/set_enabled",
        vol.Required("library_id"): vol.All(str, vol.Length(min=1, max=40)),
        vol.Required("enabled"): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_libraries_set_enabled(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Switch a library on or off (pages pick it up on their next load)."""
    if (data := _data(hass, connection, msg)) is None:
        return
    if msg["library_id"] not in data.libraries.libraries:
        connection.send_error(msg["id"], "not_found", f"No card library {msg['library_id']}")
        return
    data.store.update_settings({"libraries": {msg["library_id"]: msg["enabled"]}})
    connection.send_result(msg["id"], [data.libraries.as_dict(lib) for lib in data.libraries.libraries.values()])


@websocket_api.websocket_command({vol.Required("type"): "control_room/libraries/rescan"})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_libraries_rescan(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Read the library folders again."""
    if (data := _data(hass, connection, msg)) is None:
        return
    await data.libraries.async_scan()
    connection.send_result(msg["id"], [data.libraries.as_dict(lib) for lib in data.libraries.libraries.values()])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/maintenance/report",
        vol.Optional("refresh", default=False): bool,
        vol.Optional("templates", default=False): bool,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_maintenance_report(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The latest report; with refresh, scan first (with templates, render them again too)."""
    if (data := _data(hass, connection, msg)) is None:
        return
    report = data.engine.report
    if msg["refresh"] or msg["templates"] or report is None:
        report = await data.engine.async_scan(templates=msg["templates"])
    connection.send_result(msg["id"], report)


@websocket_api.websocket_command({vol.Required("type"): "control_room/maintenance/subscribe"})
@websocket_api.require_admin
@callback
def ws_maintenance_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Every new report as it's made (the latest one first, if there is one)."""
    if (data := _data(hass, connection, msg)) is None:
        return

    @callback
    def forward(report: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg["id"], report))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_REPORT, forward)
    connection.send_result(msg["id"])
    if data.engine.report is not None:
        forward(data.engine.report)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/maintenance/baseline",
        vol.Required("action"): vol.In(["accept", "clear", "import_legacy", "add_devices", "remove_devices", "get"]),
        vol.Optional("device_ids"): [vol.All(str, vol.Length(min=1, max=64))],
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_maintenance_baseline(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Accept the current state as the baseline, clear it, import the legacy one, or mark devices known/new."""
    if (data := _data(hass, connection, msg)) is None:
        return
    if msg["action"] == "get":
        connection.send_result(msg["id"], data.engine.baseline_export())
        return
    try:
        report = await data.engine.async_baseline(msg["action"], msg.get("device_ids"))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "baseline_failed", str(err))
        return
    connection.send_result(msg["id"], report)


@websocket_api.websocket_command({vol.Required("type"): "control_room/backups/list", vol.Optional("url_path"): URL_PATH})
@websocket_api.require_admin
@websocket_api.async_response
async def ws_backups_list(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Dashboard backups, newest first."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], await data.backups.async_list(msg.get("url_path")))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/backups/create",
        vol.Required("url_path"): URL_PATH,
        vol.Required("reason"): REASON,
        vol.Optional("config"): dict,
    }
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_backups_create(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Back up a dashboard: the config given (what the Center is about to replace) or the one stored now."""
    if (data := _data(hass, connection, msg)) is None:
        return
    config = msg.get("config")
    if config is None:
        config = await lovelace_source.async_get_config(hass, msg["url_path"])
        if config is None:
            connection.send_error(msg["id"], "not_found", f"Dashboard {msg['url_path']} has no config to back up")
            return
    connection.send_result(msg["id"], await data.backups.async_create(msg["url_path"], config, msg["reason"]))


@websocket_api.websocket_command(
    {vol.Required("type"): "control_room/backups/get", vol.Required("backup_id"): vol.All(str, vol.Length(max=200))}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_backups_get(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """One backup with its config."""
    if (data := _data(hass, connection, msg)) is None:
        return
    try:
        connection.send_result(msg["id"], await data.backups.async_get(msg["backup_id"]))
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))


@websocket_api.websocket_command(
    {vol.Required("type"): "control_room/backups/delete", vol.Required("backup_id"): vol.All(str, vol.Length(max=200))}
)
@websocket_api.require_admin
@websocket_api.async_response
async def ws_backups_delete(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Delete one backup."""
    if (data := _data(hass, connection, msg)) is None:
        return
    try:
        await data.backups.async_delete(msg["backup_id"])
    except HomeAssistantError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    connection.send_result(msg["id"])
