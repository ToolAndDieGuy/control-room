"""The test home's contents: writes test_home.json (for cr_test_home) and the helpers for configuration.yaml.

A made-up house with the kinds of things a dashboard has to deal with. Nothing here is anyone's real home.
Run: python3 house.py <config dir>
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import sys
from typing import Any

ENTITIES: list[dict[str, Any]] = []


def add(entity_id: str, name: str, area: str | None = None, state: Any = None, **extra: Any) -> str:
    ENTITIES.append({"id": entity_id, "name": name, "area": area, "state": state, **extra})
    return entity_id


def sensor(slug: str, name: str, area: str | None, state: Any, unit: str | None = None, kind: str | None = None, **extra: Any) -> str:
    return add(f"sensor.{slug}", name, area, state, unit=unit, device_class=kind, **extra)


def wave(low: float, high: float, hours: float = 24, days: int = 10, **extra: Any) -> dict[str, Any]:
    return {"kind": "wave", "low": low, "high": high, "hours": hours, "days": days, "vary": 0.4, **extra}


# rooms ---------------------------------------------------------------------------------------------------------------
add("light.living_room_main", "Living room Main light", "Living room", "on", level=60)
add("light.living_room_lamp", "Living room Lamp", "Living room", "off")
add("light.living_room_bookshelf", "Living room Bookshelf", "Living room", "on", level=30, quirk="deaf")
add("media_player.living_room_tv", "Living room TV", "Living room", "playing", attrs={"title": "The Great British Bake Off"})
add("media_player.living_room_speaker", "Living room Speaker", "Living room", "idle")
add("switch.living_room_tree", "Christmas tree", "Living room", "on", icon="mdi:pine-tree")
add("light.kitchen_island", "Kitchen Island", "Kitchen", "on", level=100)
add("light.kitchen_sink", "Kitchen Sink light", "Kitchen", "off")
add("switch.kitchen_under_cabinet", "Kitchen Under-cabinet lights", "Kitchen", "off")
add("light.bedroom_lamp", "Bedroom Lamp", "Bedroom", "off")
add("light.bedroom_closet", "Bedroom Closet", "Bedroom", "off", onoff=True)
add("fan.bedroom", "Bedroom Ceiling fan", "Bedroom", "on", level=33)
add("switch.bath_heater", "Bedroom Bath heater", "Bedroom", "off", icon="mdi:radiator")
add("media_player.bedroom_speaker", "Bedroom Speaker", "Bedroom", "playing", attrs={"title": "Thunderstorm", "content_id": "rain/Thunderstorm.mp3"})
add("light.porch", "Porch", "Outside", "on", level=100)
add("light.driveway", "Driveway", "Outside", "off")
add("switch.string_lights", "String lights", "Outside", "off", icon="mdi:string-lights")
add("switch.window_candles", "Window candles", "Living room", "off", labels=["Parked"], icon="mdi:candle", history={"kind": "steps", "values": [[200, "unavailable"], [5, "off"]]})
add("switch.mantel_garland", "Mantel garland", "Living room", "on", labels=["Parked"], icon="mdi:string-lights", history={"kind": "steps", "values": [[230, "off"], [80, "on"]]})
add("switch.living_room_tree_2", "Porch garland", "Outside", "unavailable", labels=["Parked"], icon="mdi:string-lights")

# comfort -------------------------------------------------------------------------------------------------------------
add("climate.house", "House thermostat", "Living room", "heat", attrs={"current": 66, "target": 68, "humidity": 43, "action": "heating"})
add("climate.kids_room", "Kids' room AC", "Kids' room", "heat", attrs={"current": 69, "target": 69, "humidity": 31, "action": "idle"})
sensor("living_room_temperature", "Living room Temperature", "Living room", 66.2, "°F", "temperature", decimals=1, history=wave(64, 69))
sensor("living_room_humidity", "Living room Humidity", "Living room", 44, "%", "humidity", history=wave(38, 47))
sensor("living_room_co2", "Living room CO2", "Living room", 1120, "ppm", "carbon_dioxide", history={"kind": "wave", "low": 480, "high": 1150, "hours": 24, "days": 10, "vary": 0.3, "decimals": 0})
sensor("living_room_pm25", "Living room PM2.5", "Living room", 3.2, "µg/m³", "pm25", history=wave(1, 6, 8))
sensor("bedroom_temperature", "Bedroom Temperature", "Bedroom", 66.5, "°F", "temperature", decimals=1, history=wave(64, 67))
sensor("bedroom_humidity", "Bedroom Humidity", "Bedroom", 52, "%", "humidity", history=wave(45, 58, 12))
sensor("vent_airflow", "Vent airflow", "Kitchen", 1180, "ft³/min", "volume_flow_rate", history=wave(1100, 1240))
sensor("last_run", "Last run", "Basement", 34.56, "min", "duration", history=wave(25.4, 37.5, 6))
sensor("washer_watts", "Washer", "Basement", 412, "W", "power", history=wave(380, 430, 6))
sensor("nothing_yet", "Nothing yet", "Basement", 0, "W", "power", history=wave(0, 0))
sensor("kitchen_temperature", "Kitchen Temperature", "Kitchen", 68.1, "°F", "temperature", decimals=1, history=wave(65, 71, 12))
sensor("outside_temperature", "Outside Temperature", "Outside", 31.6, "°F", "temperature", decimals=1, history={**wave(21, 43), "falling": True})
sensor("outside_humidity", "Outside Humidity", "Outside", 84, "%", "humidity", history=wave(66, 86))
add("weather.home", "Home", None, "cloudy", attrs={"temperature": 35, "humidity": 86, "wind": 5, "forecast": [
    ["cloudy", 38, 31, 20, 0, 6], ["snowy", 34, 19, 80, 3.2, 14], ["partlycloudy", 27, 11, 10, 0, 9],
    ["sunny", 31, 14, 0, 0, 5], ["rainy", 42, 29, 70, 0.4, 28], ["cloudy", 39, 26, 30, 0, 12]]})

# doors ---------------------------------------------------------------------------------------------------------------
add("lock.front_door", "Front door", "Entry", "unlocked", history={"kind": "times", "at": ["07:40", "17:50"], "minutes": 12, "to": "unlocked", "from": "locked", "days": 3})
add("lock.garage_entry", "Garage entry door", "Garage", "locked")
add("lock.back_door", "Back door", "Entry", "unlocked", quirk="jams")
add("cover.garage_door", "Garage door", "Garage", "open", device_class="garage", history={"kind": "times", "at": ["07:45", "17:45"], "minutes": 9, "to": "open", "from": "closed", "days": 3})
add("binary_sensor.kitchen_slider", "Kitchen slider", "Kitchen", "off", device_class="door", history={"kind": "times", "at": ["09:10", "12:20", "16:40"], "minutes": 6, "days": 3})
add("binary_sensor.garage_eye", "Garage safety eye", "Garage", "off", device_class="problem", history={"kind": "blips", "n": 34, "seconds": 1, "days": 3})
sensor("front_door_battery", "Front door Battery", "Entry", 36, "%", "battery", device="Front door", category="diagnostic", history={"kind": "drain", "start": 64, "end": 36, "days": 60, "decimals": 0})

# power ---------------------------------------------------------------------------------------------------------------
sensor("utility_voltage", "Utility voltage", "Utility", 248, "V", "voltage", decimals=0, history=wave(243, 251, 9))
sensor("house_power", "House power", "Utility", 2370, "W", "power", decimals=0, history={**wave(900, 4200, 11), "noise": 300, "decimals": 0})
sensor("house_energy_today", "House energy today", "Utility", 32.3, "kWh", "energy", state_class="total_increasing", decimals=1, history={"kind": "saw", "low": 0, "high": 36, "hours": 24, "days": 62, "vary": 0.4})
sensor("electricity_price", "Electricity price", None, 0.21, "USD/kWh", state_class="measurement", decimals=3)
for slug, name, watts, kwh in (
    ("rack", "Server rack", 238, 5.4), ("furnace", "Furnace", 612, 6.1), ("fridge", "Fridge", 76, 2.0), ("freezers", "Freezers", 154, 2.6),
    ("washer", "Washer & dryer", 0, 0), ("dishwasher", "Dishwasher", 0, 1.4), ("heater", "Under-sink heater", 1220, 0.5), ("rest", "Everything else", 154, 4.8),
):
    sensor(f"{slug}_power", f"{name} power", "Utility", watts, "W", "power", decimals=0, history={**wave(max(0, watts * 0.7), watts * 1.3 + 20, 7), "decimals": 0})
    sensor(f"{slug}_energy_today", f"{name} energy today", "Utility", kwh, "kWh", "energy", state_class="total_increasing", decimals=2, history={"kind": "saw", "low": 0, "high": kwh, "hours": 24, "days": 30, "vary": 0.4})
add("sensor.generator_status", "Generator", "Utility", "Ready", device_class="enum", options=["Ready", "Running", "Fault"])
add("sensor.power_source", "Power source", "Utility", "Utility", device_class="enum", options=["Utility", "Generator"])
sensor("generator_next_exercise", "Generator next exercise", "Utility", {"in_hours": 63}, None, "timestamp")
sensor("ups_charge", "UPS charge", "Rack", 100, "%", None, decimals=0, state_class="measurement")

# machines ------------------------------------------------------------------------------------------------------------
add("binary_sensor.vertical_freezer_running", "Vertical freezer running", "Basement", "on", device_class="running", history={"kind": "cycle", "on": 60, "off": 45, "days": 9, "now": "on"})
add("binary_sensor.chest_freezer_running", "Chest freezer running", "Basement", "off", device_class="running", history={"kind": "cycle", "on": 400, "off": 22, "days": 9, "now": "off"})
sensor("vertical_freezer_temperature", "Vertical freezer temperature", "Basement", -4.2, "°F", "temperature", decimals=1, history=wave(-12, -1, 1.8, 3))
sensor("chest_freezer_temperature", "Chest freezer temperature", "Basement", -15.2, "°F", "temperature", decimals=1, history=wave(-18, -11, 7, 3))
add("switch.vertical_freezer_plug", "Vertical freezer plug", "Basement", "on")
add("switch.chest_freezer_plug", "Chest freezer plug", "Basement", "on")
add("binary_sensor.sump_pump_running", "Sump pump running", "Basement", "off", device_class="running", history={"kind": "cycle", "on": 2, "off": 190, "days": 9, "now": "off"})
add("switch.dehumidifier", "Dehumidifier", "Basement", "off", icon="mdi:air-humidifier")

# hot water -----------------------------------------------------------------------------------------------------------
sensor("heater_inlet", "Heater inlet", "Utility", 107, "°F", "temperature", decimals=0, history=wave(58, 118, 3))
sensor("heater_outlet", "Heater outlet", "Utility", 111, "°F", "temperature", decimals=0, history=wave(62, 126, 3))
sensor("heater_burner", "Heater burner", "Utility", 0, "BTU/h", None, state_class="measurement", decimals=0, history=wave(0, 60000, 3))
sensor("heater_flow", "Heater flow", "Utility", 0, "gal/min", "volume_flow_rate", decimals=1)
sensor("loop_estimate", "Loop estimate", "Utility", 107, "°F", "temperature", decimals=0, history=wave(80, 118, 3))
add("binary_sensor.recirc_pump", "Recirculation pump", "Utility", "off", device_class="running", history={"kind": "cycle", "on": 6, "off": 55, "days": 9, "now": "off"})

# network and servers -------------------------------------------------------------------------------------------------
sensor("fiber_latency", "Fiber latency", "Rack", 6.5, "ms", "duration", decimals=1, history=wave(5.8, 7.4, 5))
sensor("starlink_latency", "Starlink latency", "Rack", 39, "ms", "duration", decimals=0, history={**wave(24, 58, 13), "noise": 9})
add("sensor.fiber_status", "Fiber status", "Rack", "online", device_class="enum", options=["online", "offline"])
for guest, cpu, mem in (("router", 13.8, 101), ("home_assistant", 8.3, 93), ("dns", 1.5, 12), ("backup", 0.5, 54), ("media", 0, 0)):
    state = "stopped" if guest == "media" else "running"
    add(f"sensor.{guest}_status", f"{guest.replace('_', ' ').capitalize()} status", "Rack", state, device_class="enum", options=["running", "stopped"], labels=["Guests"])
    sensor(f"{guest}_cpu", f"{guest} CPU", "Rack", cpu if state == "running" else "unknown", "%", None, state_class="measurement", decimals=1)
    sensor(f"{guest}_memory", f"{guest} memory", "Rack", mem if state == "running" else "unknown", "%", None, state_class="measurement", decimals=0)

# batteries -----------------------------------------------------------------------------------------------------------
for slug, name, area, now, start in (
    ("mailbox", "Mailbox lid", "Outside", 14, 41), ("nursery_button", "Nursery button", "Bedroom", 67, 72), ("slider_sensor", "Kitchen slider sensor", "Kitchen", 98, 100),
    ("motion_hall", "Hall motion", "Entry", 88, 93), ("leak_basement", "Basement leak sensor", "Basement", 100, 100), ("coop_door", "Coop door", "Outside", 98, 99),
):
    sensor(f"{slug}_battery", f"{name} battery", area, now, "%", "battery", category="diagnostic", history={"kind": "drain", "start": start, "end": now, "days": 60, "decimals": 0})
add("sensor.old_remote_battery", "Old remote battery", "Bedroom", "unavailable", unit="%", device_class="battery", category="diagnostic", device="Old remote")
add("event.old_remote_button", "Old remote button", "Bedroom", "unavailable", device="Old remote")
add("switch.basement_plug", "Basement plug", "Basement", "unavailable", device="Basement plug", labels=["Watched"])
add("sensor.basement_plug_power", "Basement plug power", "Basement", "unavailable", unit="W", device_class="power", device="Basement plug")

# animals and yard ----------------------------------------------------------------------------------------------------
sensor("litter_drawer", "Litter drawer", "Bedroom", 84, "%", None, state_class="measurement", decimals=0, history={"kind": "saw", "low": 4, "high": 100, "hours": 96, "days": 10, "decimals": 0})
for cat, lb in (("cat_a", 11.6), ("cat_b", 5.4), ("cat_c", 5.9)):
    sensor(f"{cat}_weight", f"{cat.replace('_', ' ').title()} weight", None, lb, "lb", "weight", decimals=2, history={"kind": "drain", "start": lb * (1.09 if cat == "cat_b" else 1), "end": lb, "days": 60, "decimals": 2})
    sensor(f"{cat}_visits", f"{cat.replace('_', ' ').title()} visits today", None, 3, None, None, state_class="measurement")
add("sensor.snoo_state", "Bassinet", "Bedroom", "baseline", device_class="enum", options=["off", "baseline", "level1", "timeout"])
add("button.bassinet_start", "Bassinet start", "Bedroom", None)

# updates -------------------------------------------------------------------------------------------------------------
add("update.router_firmware", "Router firmware", "Rack", None, attrs={"installed": "26.7.11", "latest": "26.7.12"})
add("update.home_assistant_core", "Home Assistant Core", None, None, attrs={"installed": "2026.12.2", "latest": "2026.12.3"})
add("update.switch_firmware", "Switch firmware", "Rack", None, attrs={"installed": "7.6.11", "latest": "7.6.11"})

# functions (stand-ins for the Functions Board's devices) --------------------------------------------------------------
FUNCTIONS = [
    ("sleep", "Sleep & morning", "partly_on", 9, 12, 4, 0, "Winter"),
    ("hot_water", "Hot water (Node-RED hybrid)", "all_on", 2, 2, 0, 0, "Baseline"),
    ("freezers", "Freezer alarms", "all_on", 4, 4, 3, 1, None),
    ("coop", "Chicken coop", "paused", 0, 2, 0, 0, "Basic lights"),
]
for slug, name, status, on, total, runs, failed, version in FUNCTIONS:
    dev = {"device": name, "maker": "Functions Board", "model": "Function", "identifier": ["functions_board", f"fn_{slug}"], "url": f"homeassistant://functions/{slug}", "service": True}
    add(f"sensor.{slug}_status", "Status", None, status, device_class="enum", options=["all_on", "paused", "as_saved", "partly_on", "all_off", "some_unavailable", "no_automations"], attrs={"automations": total, "on": on, "off": total - on, "unavailable": 0}, **dev)
    sensor(f"{slug}_last_run", "Last run", None, {"in_hours": -0.8 if runs else -70}, None, "timestamp", **dev)
    sensor(f"{slug}_runs_today", "Runs today", None, runs, None, None, state_class="total_increasing", **dev)
    sensor(f"{slug}_failed_today", "Failed today", None, failed, None, None, state_class="total_increasing", **dev)
    add(f"binary_sensor.{slug}_problem", "Missing references", None, "off", device_class="problem", attrs={"missing": [], "count": 0}, **dev)
    add(f"binary_sensor.{slug}_unusual", "Not as usual", None, "on" if slug == "sleep" else "off", device_class="problem", attrs={"automations": [{"entity_id": "automation.wake_up", "what": "quiet"}] if slug == "sleep" else [], "count": 1 if slug == "sleep" else 0}, **dev)
    add(f"binary_sensor.{slug}_changed", "Changed since saved", None, "on" if slug == "coop" else "off", attrs={"version": version}, **dev)
    add(f"switch.{slug}_pause", "Pause", None, "on" if status == "paused" else "off", attrs={"held_by": []}, **dev)
    add(f"select.{slug}_version", "Version", None, version, options=[version, "Holidays"] if version else ["Holidays"], **dev)
    add(f"button.{slug}_go_back", "Go back", None, None, **dev)
    add(f"event.{slug}_changes", "Changes", None, None, options=["edited", "paused", "resumed"], **dev)


def ago(hours: float) -> str:
    return (datetime.now(UTC) - timedelta(hours=hours)).isoformat()


def alarm(key: str, p: int, system: str, message: str, entity: str, view: str, icon: str, hours: float) -> dict[str, Any]:
    return {"k": key, "p": p, "sys": system, "msg": message, "entity": entity, "view": view, "icon": icon, "since": ago(hours)}


NOW = [
    alarm("k53", 3, "Mailbox", "Mail is waiting", "input_boolean.mail_waiting", "perimeter", "mdi:mailbox", 9),
    alarm("k61", 2, "Litter robot", "Robot reports an error", "sensor.litter_drawer", "homestead", "mdi:cat", 300),
    alarm("k60", 3, "Litter robot", "Waste drawer 84%", "sensor.litter_drawer", "homestead", "mdi:cat", 310),
    alarm("k63", 3, "Upkeep", "1 due: dehumidifier filter", "counter.dehumidifier_filter", "upkeep", "mdi:wrench-clock", 420),
    alarm("k12", 3, "Internet", "Starlink backup is offline, no failover path", "sensor.starlink_latency", "infrastructure", "mdi:web", 0.2),
    alarm("k70", 3, "Batteries", "Mailbox lid 14%", "sensor.mailbox_battery", "upkeep", "mdi:battery-20", 30),
]
OUTAGE = [
    alarm("k1", 1, "Power", "Utility lost, on the UPS", "sensor.utility_voltage", "power", "mdi:transmission-tower-off", 0.1),
    alarm("k10", 1, "Router", "The router is not answering", "sensor.router_status", "infrastructure", "mdi:router-network", 0.08),
    alarm("k11", 1, "Internet", "Both connections are down", "sensor.fiber_status", "infrastructure", "mdi:web-off", 0.08),
    alarm("k20", 1, "Zigbee", "The Zigbee bridge is offline", "sensor.fiber_status", "infrastructure", "mdi:zigbee", 0.06),
]


def past() -> list[list[Any]]:
    """The alarm list over the last day: the safety eye flickering, the garage door, a short internet drop."""
    eye = alarm("k40", 2, "Garage", "Safety-eye obstruction", "binary_sensor.garage_eye", "perimeter", "mdi:garage-alert", 5)
    door = alarm("k41", 1, "Garage", "Door open after dark (4 min)", "cover.garage_door", "perimeter", "mdi:garage-open", 6)
    web = alarm("k12b", 2, "Internet", "Fiber is packetloss, running on Starlink", "sensor.fiber_status", "infrastructure", "mdi:web", 14)
    out: list[list[Any]] = [[26, NOW]]
    for n in range(18):
        out += [[8 - n * 0.1, [eye, *NOW]], [8 - n * 0.1 - 0.01, NOW]]
    out += [[14, [web, *NOW]], [13.4, NOW], [6, [door, *NOW]], [5.8, NOW]]
    return sorted(out, key=lambda row: -row[0])


YAML: dict[str, Any] = {
    "input_boolean": {
        "mail_waiting": {"name": "Mail waiting", "icon": "mdi:email-outline", "initial": True},
        "vertical_freezer_alarm": {"name": "Vertical freezer alarm", "initial": True},
        "vertical_freezer_maintenance": {"name": "Vertical freezer maintenance", "initial": False},
        "bath_mode": {"name": "Bath mode", "icon": "mdi:bathtub-outline", "initial": False},
        "power_outage": {"name": "Power outage", "initial": False},
    },
    "input_number": {
        "call_below": {"name": "Call for heat below", "min": 90, "max": 115, "step": 1, "initial": 105, "unit_of_measurement": "°F"},
        "min_gap": {"name": "Minimum gap", "min": 0, "max": 60, "step": 5, "initial": 15, "unit_of_measurement": "min"},
        "max_per_day": {"name": "Most per day", "min": 1, "max": 60, "step": 1, "initial": 24},
        "winter_rate": {"name": "Winter rate", "min": 0, "max": 1, "step": 0.001, "initial": 0.21, "unit_of_measurement": "$/kWh", "mode": "box"},
    },
    "input_select": {"recirc_mode": {"name": "Recirculation mode", "options": ["Auto", "On", "Off"], "initial": "Auto"}},
    "input_datetime": {"robot_restart": {"name": "Litter robot restart", "has_time": True, "initial": "13:00"}, "vpn_paid": {"name": "VPN paid through", "has_date": True, "initial": "2027-11-01"}},
    "input_text": {"last_decision": {"name": "Last decision", "initial": "11:02 PM kitchen: too soon (4 min)"}},
    "counter": {
        "furnace_filter": {"name": "Furnace filter", "initial": 180, "minimum": 0, "icon": "mdi:air-filter"},
        "dehumidifier_filter": {"name": "Dehumidifier filter", "initial": 60, "minimum": 0},
        "water_plants": {"name": "Water the plants", "initial": 9, "minimum": 0, "icon": "mdi:sprout"},
        "heater_service": {"name": "Water heater service", "initial": 365, "minimum": 0, "icon": "mdi:water-boiler"},
    },
    "timer": {"chime_mute": {"name": "Chime mute", "duration": "02:00:00"}},
    "schedule": {"morning_hold": {"name": "Morning hot water", **{d: [{"from": "05:00:00", "to": "07:00:00"}] for d in ("monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday")}}},
    "script": {
        "all_lights_off": {"alias": "All lights off", "icon": "mdi:lightbulb-group-off-outline", "sequence": [{"action": "light.turn_off", "target": {"entity_id": "all"}}]},
        "furnace_filter_done": {"alias": "Furnace filter done", "sequence": [{"action": "counter.reset", "target": {"entity_id": "counter.furnace_filter"}}]},
        "dehumidifier_filter_done": {"alias": "Dehumidifier filter done", "sequence": [{"action": "counter.reset", "target": {"entity_id": "counter.dehumidifier_filter"}}]},
        "restart_robot": {"alias": "Restart the litter robot", "icon": "mdi:restart", "sequence": [{"delay": 1}]},
        "pause_ads": {"alias": "Pause the ad blocking", "icon": "mdi:pause-circle-outline", "fields": {"minutes": {"example": 5}}, "sequence": [{"action": "input_text.set_value", "target": {"entity_id": "input_text.last_decision"}, "data": {"value": "Ads allowed for {{ minutes | default('?') }} min"}}]},
        # goes on until the speaker has been quiet for half a minute, so right after a stop it's still busy with last time
        "sleep_sounds": {"alias": "Sleep sounds", "icon": "mdi:weather-lightning-rainy", "mode": "single", "sequence": [
            {"action": "media_player.play_media", "target": {"entity_id": "media_player.bedroom_speaker"}, "data": {"media": {"media_content_id": "rain/Thunderstorm.mp3", "media_content_type": "music"}}},
            {"wait_for_trigger": [{"trigger": "state", "entity_id": "media_player.bedroom_speaker", "from": "playing", "for": 30}]},
        ]},
    },
    "scene": [{"id": "good_night", "name": "Good night", "icon": "mdi:power-sleep", "entities": {"light.living_room_lamp": "off"}}],
    "automation": [
        {"id": "wake_up", "alias": "Wake up", "initial_state": True, "triggers": [{"trigger": "time", "at": "06:30:00"}], "actions": []},
        {"id": "heat_morning", "alias": "72°F at 8:00 AM", "initial_state": True, "triggers": [{"trigger": "time", "at": "08:00:00"}], "actions": []},
        {"id": "heat_night", "alias": "68°F at 8:30 PM", "initial_state": True, "triggers": [{"trigger": "time", "at": "20:30:00"}], "actions": []},
        {"id": "garage_auto_close", "alias": "Close the garage after 5 minutes", "initial_state": False, "triggers": [{"trigger": "time", "at": "00:00:00"}], "actions": []},
    ],
    "person": [{"name": "Alex Example", "id": "alex"}, {"name": "Sam Example", "id": "sam"}],
}


def alarm_sensor(name: str, items: list[dict[str, Any]]) -> dict[str, Any]:
    return {"name": name, "unique_id": name.lower().replace(" ", "_"), "state": str(len(items)), "attributes": {"items": "{{ " + json.dumps(items) + " }}"}}


TEMPLATE_SENSORS = [alarm_sensor("Home alarms", NOW), alarm_sensor("Outage alarms", OUTAGE), alarm_sensor("No alarms", [])]


def write(config: Path) -> None:
    home = {
        "entities": ENTITIES,
        "functions": True,
        "people": {"person.alex_example": "home", "person.sam_example": "not_home", "person.test_owner": "home"},
        "labels": {"Reminders": ["counter.furnace_filter", "counter.dehumidifier_filter", "counter.water_plants", "counter.heater_service"]},
        "start": [
            ["counter.set_value", {"entity_id": "counter.furnace_filter", "value": 156}],
            ["counter.set_value", {"entity_id": "counter.dehumidifier_filter", "value": 0}],
            ["counter.set_value", {"entity_id": "counter.water_plants", "value": 2}],
            ["counter.set_value", {"entity_id": "counter.heater_service", "value": 248}],
        ],
        "history": [{"id": "sensor.home_alarms", "history": {"kind": "alarms", "values": past()}}],
    }
    (config / "test_home.json").write_text(json.dumps(home, indent=1), encoding="utf-8")


def yaml() -> str:
    """JSON is YAML, so each block is written as is."""
    return "\n".join(f"{key}: {json.dumps(value, ensure_ascii=False)}" for key, value in YAML.items()) + "\n"


if __name__ == "__main__":
    write(Path(sys.argv[1]))
