"""Websocket commands for what the cards share across the home (`control_room/home/...`, quiet, journal, later).

Open to everyone who is logged in, as the dashboard is: anyone may quiet an alarm on it, write in the log or set a
timer. A timed action runs with that person's own Home Assistant rights, so nobody gains any.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.dispatcher import async_dispatcher_connect
import voluptuous as vol

from .const import SIGNAL_HOME
from .data import DATA_KEY, ControlRoomData
from .home import LaterError

KEY = vol.All(str, vol.Length(min=1, max=160))
NAME = vol.All(str, vol.Length(min=1, max=200))
TEXT = vol.All(str, vol.Strip, vol.Length(min=1, max=1000))
ACTION = vol.All(str, vol.Match(r"^[a-z0-9_]+\.[a-z0-9_]+$"))
TARGET = vol.Schema({vol.Required("entity_id"): vol.All(cv.ensure_list, [cv.entity_id], vol.Length(min=1, max=50))})


@callback
def async_register(hass: HomeAssistant) -> None:
    """Register every command (once, from async_setup)."""
    for command in (ws_subscribe, ws_quiet_set, ws_quiet_clear, ws_journal_add, ws_journal_remove, ws_later_add, ws_later_cancel):
        websocket_api.async_register_command(hass, command)


def _data(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> ControlRoomData | None:
    data = hass.data.get(DATA_KEY)
    if data is None:
        connection.send_error(msg["id"], "not_loaded", "Control Room is not loaded")
    return data


@websocket_api.websocket_command({vol.Required("type"): "control_room/home/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """The quiet list, the newest log entries and the timed actions: now, and whole again on every change."""
    if (data := _data(hass, connection, msg)) is None:
        return

    @callback
    def forward() -> None:
        if (now := hass.data.get(DATA_KEY)) is not None:
            connection.send_message(websocket_api.event_message(msg["id"], now.home.snapshot()))

    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_HOME, forward)
    connection.send_result(msg["id"])
    connection.send_message(websocket_api.event_message(msg["id"], data.home.snapshot()))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/quiet/set",
        vol.Required("key"): KEY,
        vol.Required("name"): NAME,
        vol.Optional("until"): vol.Any(None, cv.datetime),
    }
)
@callback
def ws_quiet_set(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Quiet an alarm on the dashboard, until a time or until it clears."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], data.home.set_quiet(msg["key"], msg["name"], msg.get("until"), connection.user.name or ""))


@websocket_api.websocket_command({vol.Required("type"): "control_room/quiet/clear", vol.Required("key"): KEY})
@callback
def ws_quiet_clear(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Show it again."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], {"cleared": data.home.clear_quiet(msg["key"])})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/journal/add",
        vol.Required("text"): TEXT,
        vol.Optional("kind", default="note"): vol.In(["note", "done"]),
        vol.Optional("about"): vol.Any(None, KEY),
    }
)
@callback
def ws_journal_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Write in the operator log."""
    if (data := _data(hass, connection, msg)) is None:
        return
    user = connection.user
    entry = data.home.log(msg["text"], kind=msg["kind"], about=msg.get("about"), by=user.name or "", user_id=user.id)
    connection.send_result(msg["id"], entry)


@websocket_api.websocket_command({vol.Required("type"): "control_room/journal/remove", vol.Required("entry_id"): KEY})
@callback
def ws_journal_remove(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Take an entry off the log: one's own, or any for an administrator."""
    if (data := _data(hass, connection, msg)) is None:
        return
    user = connection.user
    done = data.home.remove_entry(msg["entry_id"], lambda entry: user.is_admin or entry.get("user_id") == user.id)
    if done is None:
        connection.send_error(msg["id"], "not_found", "That entry isn't in the log any more")
    elif not done:
        connection.send_error(msg["id"], "unauthorized", "Only the person who wrote it, or an administrator, can remove it")
    else:
        connection.send_result(msg["id"])


@websocket_api.websocket_command(
    {
        vol.Required("type"): "control_room/later/add",
        vol.Required("at"): cv.datetime,
        vol.Required("action"): ACTION,
        vol.Required("name"): NAME,
        vol.Optional("target"): TARGET,
        vol.Optional("data"): dict,
        vol.Optional("drop_when"): vol.Any(
            None, vol.Schema({vol.Required("entity_id"): cv.entity_id, vol.Required("state"): vol.All(str, vol.Length(min=1, max=255))})
        ),
        vol.Optional("catch_up", default=False): bool,
    }
)
@callback
def ws_later_add(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Do something at a set time."""
    if (data := _data(hass, connection, msg)) is None:
        return
    user = connection.user
    try:
        item = data.later.add(
            at=msg["at"],
            action=msg["action"],
            target=msg.get("target") or {},
            data=msg.get("data") or {},
            name=msg["name"],
            by=user.name or "",
            user_id=user.id,
            drop_when=msg.get("drop_when"),
            catch_up=msg["catch_up"],
        )
    except LaterError as err:
        connection.send_error(msg["id"], err.code, str(err))
        return
    connection.send_result(msg["id"], item)


@websocket_api.websocket_command({vol.Required("type"): "control_room/later/cancel", vol.Required("later_id"): KEY})
@callback
def ws_later_cancel(hass: HomeAssistant, connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    """Take a timed action off the list."""
    if (data := _data(hass, connection, msg)) is None:
        return
    connection.send_result(msg["id"], {"cancelled": data.later.cancel(msg["later_id"])})
