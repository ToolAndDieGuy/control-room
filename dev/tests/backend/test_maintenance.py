"""The maintenance engine on a real Home Assistant core: registries, labels, renames, templates and the baseline."""

from __future__ import annotations

import asyncio
from pathlib import Path
from unittest.mock import patch

from helpers import setup_control_room, unload
from homeassistant.core import HomeAssistant
from homeassistant.helpers import area_registry as ar, device_registry as dr, entity_registry as er, label_registry as lr
from pytest_homeassistant.common import MockConfigEntry

ENGINE = "custom_components.control_room.maintenance.engine"

DASHBOARD = {
    "views": [
        {
            "title": "Overview",
            "path": "overview",
            "type": "sections",
            "sections": [
                {
                    "type": "grid",
                    "cards": [
                        {"type": "tile", "entity": "sensor.power_main"},
                        {"type": "tile", "entity": "switch.christmas_tree"},
                        {"type": "tile", "entity": "sensor.temp_old"},
                        {"type": "markdown", "content": "{{ states('sensor.' ~ 'guest' ~ '_status') }} {{ config.entity }}"},
                        {"type": "markdown", "content": "{{ states('sensor.power_main') | float + 'x' }}"},
                        {"type": "markdown", "content": "{{ states | selectattr('state', 'eq', 'unavailable') | list | count }}"},
                    ],
                }
            ],
        }
    ]
}


def _entity(hass: HomeAssistant, domain: str, object_id: str, state: str, platform: str = "test") -> str:
    entry = er.async_get(hass).async_get_or_create(domain, platform, f"{domain}-{object_id}", suggested_object_id=object_id)
    hass.states.async_set(entry.entity_id, state)
    return entry.entity_id


async def _report(ws, refresh: bool = True, templates: bool = False) -> dict:
    await ws.send_json_auto_id({"type": "control_room/maintenance/report", "refresh": refresh, "templates": templates})
    msg = await ws.receive_json()
    assert msg["success"], msg
    return msg["result"]


async def test_scan_finds_templates_parked_tiles_and_dynamic_references(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    _entity(hass, "sensor", "power_main", "230")
    tree = _entity(hass, "switch", "christmas_tree", "unavailable")
    _entity(hass, "sensor", "temp_old", "21")
    _entity(hass, "sensor", "guest_status", "running")
    label = lr.async_get(hass).async_create("Parked")
    assert label.label_id == "parked"
    er.async_get(hass).async_update_entity(tree, labels={"parked"})
    entry = await setup_control_room(hass, config=DASHBOARD)
    ws = await hass_ws_client(hass)

    report = await _report(ws, templates=True)
    counts = report["counts"]
    assert report["status"] == "attention"
    # the entity a template builds at render time is a reference too
    assert counts["refs"] == 4
    assert counts["parked_to_hide"] == 1 and report["parked"]["to_hide"][0]["entity"] == "switch.christmas_tree"
    templates = report["templates"]
    assert templates["total"] == 3 and templates["rendered"] == 3
    assert len(templates["errors"]) == 1 and templates["errors"][0]["path"] == "views.0.sections.0.cards.4.content"
    assert [b["path"] for b in templates["broad"]] == ["views.0.sections.0.cards.5.content"]
    # the sensor mirrors the drift
    state = hass.states.get("sensor.control_room_maintenance")
    assert state is not None and state.state == str(counts["drift"])
    assert state.attributes["parked_to_hide"] == 1 and state.attributes["template_errors"] == 1
    await unload(hass, entry)


async def test_renames_are_caught_from_registry_events(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    _entity(hass, "sensor", "power_main", "230")
    _entity(hass, "switch", "christmas_tree", "on")
    old = _entity(hass, "sensor", "temp_old", "21")
    _entity(hass, "sensor", "guest_status", "running")
    entry = await setup_control_room(hass, config=DASHBOARD)
    ws = await hass_ws_client(hass)
    assert (await _report(ws))["counts"]["renamed"] == 0
    er.async_get(hass).async_update_entity(old, new_entity_id="sensor.temp_new")
    hass.states.async_remove(old)
    hass.states.async_set("sensor.temp_new", "21")
    await hass.async_block_till_done()
    report = await _report(ws)
    assert [(r["from"], r["to"]) for r in report["renamed"]] == [("sensor.temp_old", "sensor.temp_new")]
    assert report["counts"]["missing"] == 0
    await unload(hass, entry)


async def test_baseline_accept_then_new_devices_and_legacy_import(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    _entity(hass, "sensor", "power_main", "230")
    legacy = {
        "views": [
            {
                "cards": [
                    {"type": "tile", "entity": "sensor.power_main"},
                    {
                        "type": "markdown",
                        "content": "{% set refs = ['sensor.power_main'] %}{% set known = ['old-device'] %}{% set synced = [] %}Dashboard self-check",
                    },
                ]
            }
        ]
    }
    entry = await setup_control_room(hass, config=legacy)
    ws = await hass_ws_client(hass)
    report = await _report(ws)
    assert report["baseline"] is None and report["legacy"]["can_import"] is True
    assert report["legacy"]["self_check_cards"] == ["views.0.cards.1"]

    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "import_legacy"})
    msg = await ws.receive_json()
    assert msg["success"], msg
    assert msg["result"]["baseline"]["source"] == "legacy self-check card" and msg["result"]["baseline"]["devices"] == 1

    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "accept"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["counts"]["new_devices"] == 0

    other = MockConfigEntry(domain="zwave_js", title="Z-Wave")
    other.add_to_hass(hass)
    device = dr.async_get(hass).async_get_or_create(
        config_entry_id=other.entry_id, identifiers={("zwave_js", "node-9")}, name="Garage plug", model="ZEN04"
    )
    report = await _report(ws)
    assert [d["id"] for d in report["new_devices"]] == [device.id]
    assert report["new_devices"][0]["name"] == "Garage plug"
    assert report["new_devices"][0]["service"] is False

    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "add_devices", "device_ids": [device.id]})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["counts"]["new_devices"] == 0
    await unload(hass, entry)


async def test_child_devices_are_devices_too(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    """Since 2026.12 the parts of a device (the endpoints of a multi-channel relay) are child devices, kept apart from
    registry.devices; they are found, named after their parent, and in its area unless they have their own."""
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=DASHBOARD)
    ws = await hass_ws_client(hass)
    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "accept"})
    assert (await ws.receive_json())["success"]

    other = MockConfigEntry(domain="zwave_js", title="Z-Wave")
    other.add_to_hass(hass)
    registry = dr.async_get(hass)
    garage = ar.async_get(hass).async_get_or_create("Garage")
    parent = registry.async_get_or_create(
        config_entry_id=other.entry_id, identifiers={("zwave_js", "node-12")}, name="Driveway alarm relay", model="ZEN16"
    )
    registry.async_update_device(parent.id, area_id=garage.id)
    child = registry.async_get_or_create_child(
        config_entry_id=other.entry_id, identifiers={("zwave_js", "node-12-ep1")}, name="Relay 1", parent_device_id=parent.id
    )
    report = await _report(ws)
    new = {d["id"]: d for d in report["new_devices"]}
    assert set(new) == {parent.id, child.id}
    assert new[child.id]["name"] == "Driveway alarm relay Relay 1"
    assert (new[child.id]["area"], new[child.id]["model"], new[child.id]["integrations"]) == ("Garage", "ZEN16", ["zwave_js"])

    # accepting takes child devices into the baseline too
    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "accept"})
    msg = await ws.receive_json()
    assert msg["success"] and msg["result"]["counts"]["new_devices"] == 0
    await unload(hass, entry)


async def test_missing_dashboard_is_reported_not_raised(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, dashboard="nope")
    ws = await hass_ws_client(hass)
    report = await _report(ws)
    assert report["status"] == "no_dashboard" and report["counts"] is None
    assert hass.states.get("sensor.control_room_maintenance").state == "unknown"
    await unload(hass, entry)


async def test_services_are_told_apart_from_hardware(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config={"views": [{"cards": []}]})
    ws = await hass_ws_client(hass)
    await ws.send_json_auto_id({"type": "control_room/maintenance/baseline", "action": "accept"})
    assert (await ws.receive_json())["success"]
    other = MockConfigEntry(domain="unifi", title="Network")
    other.add_to_hass(hass)
    devices = dr.async_get(hass)
    devices.async_get_or_create(config_entry_id=other.entry_id, identifiers={("unifi", "ap")}, name="Access point")
    devices.async_get_or_create(
        config_entry_id=other.entry_id, identifiers={("unifi", "wlan")}, name="Guest WLAN", entry_type=dr.DeviceEntryType.SERVICE
    )
    report = await _report(ws)
    assert {d["name"]: d["service"] for d in report["new_devices"]} == {"Access point": False, "Guest WLAN": True}
    await unload(hass, entry)


async def test_history_has_no_row_for_a_device_dropping_off(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    power = _entity(hass, "sensor", "power_main", "230")
    entry = await setup_control_room(hass, config={"views": [{"cards": [{"type": "tile", "entity": power}]}]})
    engine = entry.runtime_data.engine
    ws = await hass_ws_client(hass)
    await _report(ws)
    rows = len(engine.store.maintenance["history"])
    hass.states.async_set(power, "unavailable")
    assert (await _report(ws))["counts"]["unavailable"] == 1
    assert len(engine.store.maintenance["history"]) == rows
    hass.states.async_remove(power)
    er.async_get(hass).async_remove(power)
    assert (await _report(ws))["counts"]["missing"] == 1
    assert len(engine.store.maintenance["history"]) == rows + 1
    await unload(hass, entry)


async def test_a_template_that_could_freeze_home_assistant_is_reported(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    fast = _entity(hass, "sensor", "traffic", "0")
    calm = _entity(hass, "sensor", "calm", "0")
    named = "{{ states | count }}{{ states('" + fast + "') }}"
    cards = [{"type": "markdown", "content": named}, {"type": "markdown", "content": "{{ states('" + calm + "') }}"}]
    with patch(f"{ENGINE}.LOAD_SAMPLE", 0.3), patch(f"{ENGINE}.LOAD_LIMIT", 0.0000001):
        entry = await setup_control_room(hass, config={"views": [{"cards": cards}]})
        engine = entry.runtime_data.engine
        ws = await hass_ws_client(hass)
        await _report(ws, templates=True)
        for n in range(30):
            hass.states.async_set(fast, str(n + 1))
            await asyncio.sleep(0.005)
        for _ in range(100):
            if engine.report["counts"]["heavy_templates"]:
                break
            await asyncio.sleep(0.02)
        report = engine.report
        assert [h["card"] for h in report["templates"]["heavy"]] == ["views.0.cards.0"]
        assert report["templates"]["heavy"][0]["per_second"] > 1
        assert report["status"] == "attention"
        # kept while it's measured again, gone once it's calm
        report = await _report(ws, templates=True)
        assert report["counts"]["heavy_templates"] == 1
        for _ in range(100):
            if not engine.report["counts"]["heavy_templates"]:
                break
            await asyncio.sleep(0.02)
        assert engine.report["counts"]["heavy_templates"] == 0
    await unload(hass, entry)
