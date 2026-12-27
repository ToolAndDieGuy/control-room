"""What the cards share across the home: quieted alarms, the operator log and timed actions."""

from __future__ import annotations

from datetime import timedelta
from pathlib import Path

from helpers import setup_control_room, unload
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.util import dt as dt_util
import pytest
from pytest_homeassistant.common import MockConfigEntry, async_fire_time_changed

CONFIG = {"views": [{"title": "Overview", "cards": []}]}
LIGHT = {"entity_id": ["light.porch"]}


async def _call(ws, msg: dict) -> dict:
    """Send, and pass over the live updates that arrive before the answer."""
    await ws.send_json_auto_id(msg)
    while (got := await ws.receive_json())["type"] == "event":
        pass
    return got


@pytest.fixture
def calls(hass: HomeAssistant) -> list[ServiceCall]:
    """light.turn_off, remembered; it fails for light.broken."""
    seen: list[ServiceCall] = []

    async def turn_off(call: ServiceCall) -> None:
        seen.append(call)
        if "light.broken" in call.data["entity_id"]:
            raise ValueError("no answer")

    hass.services.async_register("light", "turn_off", turn_off)
    return seen


def _at(**kwargs) -> str:
    return (dt_util.utcnow() + timedelta(**kwargs)).isoformat()


async def test_quiet_and_log_reach_every_card_and_survive_a_restart(
    hass: HomeAssistant, hass_ws_client, hass_read_only_access_token, hass_admin_user, tmp_path: Path
) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    watcher = await hass_ws_client(hass)
    await watcher.send_json_auto_id({"type": "control_room/home/subscribe"})
    assert (await watcher.receive_json())["success"]
    assert (await watcher.receive_json())["event"] == {"quiet": [], "journal": [], "later": []}

    ws = await hass_ws_client(hass)
    got = await _call(ws, {"type": "control_room/quiet/set", "key": "k60", "name": "Litter-Robot: Waste drawer"})
    assert got["success"] and got["result"]["until"] is None and got["result"]["by"] == hass_admin_user.name
    event = (await watcher.receive_json())["event"]
    assert [q["key"] for q in event["quiet"]] == ["k60"]

    # a person who isn't an administrator may write too, and remove their own but not someone else's
    other = await hass_ws_client(hass, hass_read_only_access_token)
    mine = (await _call(ws, {"type": "control_room/journal/add", "text": "  Moved the waterer to the ZEN14 "}))["result"]
    theirs = (await _call(other, {"type": "control_room/journal/add", "text": "Filter done", "kind": "done", "about": "counter.filter"}))["result"]
    assert mine["text"] == "Moved the waterer to the ZEN14" and theirs["about"] == "counter.filter"
    assert (await _call(other, {"type": "control_room/journal/remove", "entry_id": mine["id"]}))["error"]["code"] == "unauthorized"
    assert (await _call(ws, {"type": "control_room/journal/remove", "entry_id": "nope"}))["error"]["code"] == "not_found"
    assert (await _call(other, {"type": "control_room/journal/remove", "entry_id": theirs["id"]}))["success"]
    assert not (await _call(ws, {"type": "control_room/journal/add", "text": "   "}))["success"]

    # what's kept is there again after the integration reloads
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    home = entry.runtime_data.home
    assert list(home.quiet) == ["k60"] and [e["text"] for e in home.journal] == ["Moved the waterer to the ZEN14"]
    assert (await _call(ws, {"type": "control_room/quiet/clear", "key": "k60"}))["result"] == {"cleared": True}
    await unload(hass, entry)


async def test_quiet_until_a_time_is_forgotten_after_it(hass: HomeAssistant, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    home = entry.runtime_data.home
    home.set_quiet("a", "A", dt_util.utcnow() - timedelta(seconds=1), "Tom")
    home.set_quiet("b", "B", dt_util.utcnow() + timedelta(hours=8), "Tom")
    assert list(home.quiet) == ["b"]
    await unload(hass, entry)


async def test_a_timed_action_runs_as_the_person_who_asked(
    hass: HomeAssistant, hass_ws_client, hass_admin_user, calls: list[ServiceCall], tmp_path: Path
) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    add = {"type": "control_room/later/add", "action": "light.turn_off", "target": LIGHT, "name": "Turn off Porch"}
    first = (await _call(ws, {**add, "at": _at(minutes=30)}))["result"]
    # asking again for the same thing moves it, it doesn't add a second
    second = (await _call(ws, {**add, "at": _at(minutes=60)}))["result"]
    later = entry.runtime_data.home.snapshot()["later"]
    assert [i["id"] for i in later] == [second["id"]] and first["id"] != second["id"] and "user_id" not in later[0]

    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=31))
    await hass.async_block_till_done()
    assert calls == []
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=61))
    await hass.async_block_till_done()
    assert len(calls) == 1 and calls[0].data["entity_id"] == ["light.porch"] and calls[0].context.user_id == hass_admin_user.id
    assert entry.runtime_data.home.later == []

    # refused: the past, too far ahead, no such action
    for bad, code in (({"at": _at(minutes=-5)}, "in_the_past"), ({"at": _at(days=40)}, "too_far"), ({"at": _at(hours=1), "action": "light.nope"}, "not_found")):
        assert (await _call(ws, {**add, **bad}))["error"]["code"] == code
    # cancelled ones don't run
    item = (await _call(ws, {**add, "at": _at(minutes=5)}))["result"]
    assert (await _call(ws, {"type": "control_room/later/cancel", "later_id": item["id"]}))["result"] == {"cancelled": True}
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=6))
    await hass.async_block_till_done()
    assert len(calls) == 1
    await unload(hass, entry)


async def test_a_timed_action_already_done_by_hand_is_dropped(hass: HomeAssistant, calls: list[ServiceCall], tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    hass.states.async_set("light.porch", "on")
    entry.runtime_data.later.add(
        at=dt_util.utcnow() + timedelta(minutes=30),
        action="light.turn_off",
        target=LIGHT,
        data={},
        name="Turn off Porch",
        by="Tom",
        user_id=None,
        drop_when={"entity_id": "light.porch", "state": "off"},
    )
    hass.states.async_set("light.porch", "off")
    await hass.async_block_till_done()
    assert entry.runtime_data.home.later == []
    hass.states.async_set("light.porch", "on")
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=31))
    await hass.async_block_till_done()
    assert calls == []
    await unload(hass, entry)


async def test_one_that_fails_says_so_in_the_log(hass: HomeAssistant, calls: list[ServiceCall], tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    entry.runtime_data.later.add(
        at=dt_util.utcnow() + timedelta(minutes=1),
        action="light.turn_off",
        target={"entity_id": ["light.broken"]},
        data={},
        name="Turn off Broken",
        by="Tom",
        user_id=None,
    )
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(minutes=2))
    await hass.async_block_till_done()
    assert len(calls) == 1
    log = entry.runtime_data.home.journal
    assert [(e["kind"], e["text"]) for e in log] == [("missed", "Turn off Broken: didn't work (no answer)")]
    await unload(hass, entry)


@pytest.mark.parametrize(("late", "catch_up", "runs"), [({"hours": 2}, True, 1), ({"hours": 2}, False, 0), ({"hours": 20}, True, 0)])
async def test_times_that_passed_while_home_assistant_was_off(
    hass: HomeAssistant, hass_storage, calls: list[ServiceCall], tmp_path: Path, late: dict, catch_up: bool, runs: int
) -> None:
    hass.config.config_dir = str(tmp_path)
    item = {
        "id": "one",
        "at": (dt_util.utcnow() - timedelta(**late)).isoformat(),
        "action": "light.turn_off",
        "target": LIGHT,
        "data": {},
        "name": "Turn off Porch",
        "by": "Tom",
        "user_id": None,
        "catch_up": catch_up,
    }
    hass_storage["control_room.home"] = {
        "version": 1,
        "minor_version": 1,
        "key": "control_room.home",
        "data": {"quiet": {"bad": "not a dict"}, "journal": [{"no": "id"}], "later": [item, {"id": "broken"}]},
    }
    entry: MockConfigEntry = await setup_control_room(hass, config=CONFIG)
    async_fire_time_changed(hass, dt_util.utcnow() + timedelta(seconds=2))
    await hass.async_block_till_done()
    assert len(calls) == runs
    home = entry.runtime_data.home
    assert home.later == [] and home.quiet == {}
    assert [e["kind"] for e in home.journal] == ([] if runs else ["missed"])
    await unload(hass, entry)
