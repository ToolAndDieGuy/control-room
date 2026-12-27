"""Every card of the dashboard pack on the test house (house.py), one view per group: what the end-to-end run checks and
the pictures are taken of. The configs double as examples."""

from __future__ import annotations

from typing import Any

SYSTEMS = [
    {"name": "Power", "icon": "mdi:transmission-tower", "page": "power", "facts": ["sensor.utility_voltage", "sensor.house_power", {"entity": "sensor.generator_status", "name": "generator"}]},
    {"name": "Water & heat", "icon": "mdi:water-boiler", "page": "water", "facts": [{"entity": "sensor.loop_estimate", "name": "loop"}], "running": ["binary_sensor.recirc_pump"]},
    {"name": "Air", "icon": "mdi:air-filter", "page": "air", "facts": ["sensor.living_room_temperature", "sensor.living_room_humidity", {"entity": "sensor.living_room_co2", "name": "CO₂"}], "running": ["binary_sensor.vertical_freezer_running"]},
    {"name": "Perimeter", "icon": "mdi:shield-home-outline", "page": "perimeter", "facts": [{"domain": "lock", "state": "unlocked", "name": "unlocked", "zero": "all locked"}]},
    {"name": "Homestead", "icon": "mdi:barn", "page": "homestead", "facts": [{"entity": "sensor.outside_temperature", "name": "outside"}, {"entity": "sensor.litter_drawer", "name": "drawer"}]},
    {"name": "Infrastructure", "icon": "mdi:server-network", "page": "infrastructure", "facts": [{"entity": "sensor.fiber_latency", "name": "fiber"}]},
    {"name": "Upkeep", "icon": "mdi:wrench-clock", "page": "upkeep", "facts": [{"label": "reminders", "state": "0", "name": "due", "zero": "nothing due"}]},
    {"name": "Lights", "icon": "mdi:lightbulb-group-outline", "facts": [{"domain": "light", "state": "on", "name": "on", "zero": "all off"}]},
    {"name": "Journal", "icon": "mdi:timeline-text-outline", "page": "day", "note": "Alerts and events"},
]
LAYERS = [
    {"name": "Power", "icon": "mdi:transmission-tower", "alarms": ["Power", "UPS"], "facts": ["sensor.utility_voltage"]},
    {"name": "Servers", "icon": "mdi:server", "alarms": ["Servers"]},
    {"name": "Router", "icon": "mdi:router-network", "alarms": ["Router"], "facts": ["sensor.router_status"], "page": "infrastructure"},
    {"name": "Internet", "icon": "mdi:web", "alarms": ["Internet"], "facts": [{"entity": "sensor.fiber_latency", "name": "fiber"}]},
    {"name": "Network", "icon": "mdi:lan", "alarms": ["Network", "DNS"]},
    {"name": "Radios", "icon": "mdi:zigbee", "alarms": ["Zigbee", "Z-Wave"]},
    {"name": "Devices", "icon": "mdi:devices", "alarms": ["Batteries"]},
]


def card(kind: str, **config: Any) -> dict[str, Any]:
    return {"type": f"custom:cr-{kind}", **config}


AIR = [
    {"entity": "sensor.living_room_co2", "name": "CO₂", "high": 1000, "high_warning": 1500, "high_alarm": 2500, "min": 400, "max": 3000},
    {"entity": "sensor.living_room_pm25", "name": "PM2.5", "high": 12, "high_warning": 35, "high_alarm": 55, "min": 0, "max": 75},
    {"entity": "sensor.living_room_temperature", "name": "Living room", "low_warning": 62, "high_warning": 80, "low": 65},
    {"entity": "sensor.bedroom_humidity", "name": "Bedroom humidity", "low": 30, "high": 55, "high_warning": 65},
    {"entity": "sensor.outside_temperature", "name": "Outside", "low": 32},
    {"entity": "sensor.utility_voltage", "name": "Utility", "low_warning": 228, "high_warning": 256, "min": 216, "max": 264},
]
BASSINET = [
    {"entity": "sensor.snoo_state", "name": "Bassinet", "icon": "mdi:baby-face-outline", "states": [{"state": "baseline", "text": "Running", "level": "advisory"}, {"state": "timeout", "text": "Timed out", "level": "alarm"}]},
    {"entity": "lock.back_door", "states": [{"state": "unlocked", "text": "Unlocked", "level": "warning"}]},
    {"entity": "sensor.generator_next_exercise", "name": "Generator exercise"},
    {"entity": "sensor.basement_plug_power", "name": "Basement plug"},
    {"entity": "sensor.vent_airflow", "high": 1300},
    "sensor.last_run", "sensor.nothing_yet", {"entity": "input_text.last_decision", "name": "Last decision"},
]

GROUPS: dict[str, list[list[dict[str, Any]]]] = {
    "overview": [
        [
            card("alarms", title="Alarms & advisories", icon="mdi:alarm-light-outline", entity="sensor.home_alarms", buttons=[{"system": "Mailbox", "text": "Got it", "entity": "input_boolean.mail_waiting", "to": "off"}]),
            card("alarms", entity="sensor.no_alarms", history=False),
        ],
        [card("systems", title="Systems", icon="mdi:sitemap-outline", alarms="sensor.home_alarms", systems=SYSTEMS)],
        [card("chain", title="Dependency chain", alarms="sensor.outage_alarms", layers=LAYERS)],
        [card("chain", title="Dependency chain", alarms="sensor.home_alarms", layers=LAYERS)],
    ],
    "readings": [
        [card("readings", title="Air", entities=[*AIR, *BASSINET])],
        [card("readings", title="Air", layout="range", entities=AIR), card("readings", title="Air, only what isn't normal", layout="list", fold_normal=True, entities=AIR)],
        [card("readings", title="Bedroom", layout="list", entities=BASSINET, include=[{"area": "bedroom", "device_class": ["temperature", "humidity"]}])],
    ],
    "rooms": [
        [card("room", area="living_room", hide=[{"entity": "media_player.living_room_speaker"}])],
        [card("room", area="kitchen", folded=True), card("room", area="bedroom", folded=True)],
        [card("on-now", include=[{"domain": ["light", "fan", "media_player"]}, {"match": "switch.living_room*"}])],
        [
            card("controls", title="Quick actions", icon="mdi:gesture-tap-button", entities=[
                "script.all_lights_off", "scene.good_night",
                {"entity": "script.pause_ads", "data": {"minutes": 5}},
                {"entity": "media_player.bedroom_speaker", "name": "Sleep sounds", "icon": "mdi:weather-lightning-rainy", "start": "script.sleep_sounds", "confirm_off": True, "on_when": {"attribute": "media_content_id", "contains": "Thunderstorm"}, "text_on": "Playing"},
                {"entity": "script.restart_robot", "confirm": True}, "automation.close_the_garage_after_5_minutes", "light.living_room_bookshelf",
            ]),
            card("controls", title="Outside", all_off=True, include=[{"domain": ["light", "switch"], "area": "outside"}]),
        ],
        [card("entry", entities=[
            {"entity": "lock.front_door", "battery": "sensor.front_door_battery"}, "lock.back_door", "lock.garage_entry",
            {"entity": "cover.garage_door", "blocked_by": "binary_sensor.garage_eye"}, "binary_sensor.kitchen_slider",
        ])],
    ],
    "machines": [
        [card("settings", title="Recirculation", entities=[
            {"entity": "input_number.call_below", "usual": 100, "note": "Lower saves gas, higher is hot sooner"},
            {"entity": "input_number.min_gap", "usual": 15}, "input_number.max_per_day", "input_select.recirc_mode",
            {"entity": "input_boolean.bath_mode", "note": "Holds the loop hot for an hour"}, "automation.72degf_at_8_00_am", "input_datetime.robot_restart", "input_datetime.vpn_paid",
        ]), card("settings", title="Rates", locked=True, entities=["input_number.winter_rate"])],
        [card("controls", title="Heat", entities=["climate.kids_room"]), card("climate", title="Comfort", entities=[
            {"entity": "climate.house", "name": "House", "temperature": "sensor.living_room_temperature", "working": "binary_sensor.recirc_pump"},
            {"entity": "climate.kids_room", "name": "Kids' room"},
        ])],
        [card("machine", title="Freezers", entities=[
            {"entity": "binary_sensor.vertical_freezer_running", "name": "Vertical freezer", "icon": "mdi:fridge-outline", "temperature": "sensor.vertical_freezer_temperature", "high_warning": 10, "high_alarm": 20, "power": "switch.vertical_freezer_plug", "alarm": "input_boolean.vertical_freezer_alarm", "pause": "input_boolean.vertical_freezer_maintenance"},
            {"entity": "binary_sensor.chest_freezer_running", "name": "Chest freezer", "icon": "mdi:fridge-industrial-outline", "temperature": "sensor.chest_freezer_temperature", "high_warning": 10, "high_alarm": 20, "power": "switch.chest_freezer_plug"},
            {"entity": "binary_sensor.sump_pump_running", "name": "Sump pump", "icon": "mdi:pump", "longest_rest": 600},
        ])],
        [card("flow", title="Hot water", steps=[
            {"name": "Inlet", "icon": "mdi:water-outline", "entity": "sensor.heater_inlet"},
            {"name": "Burner", "icon": "mdi:fire", "entity": "sensor.heater_burner", "flows_above": 0, "idle": "Idle"},
            {"name": "Outlet", "icon": "mdi:water-thermometer", "entity": "sensor.heater_outlet", "high_warning": 140},
            {"name": "Loop", "icon": "mdi:rotate-360", "entity": "sensor.loop_estimate", "flows_when": "binary_sensor.recirc_pump"},
            {"name": "Taps", "icon": "mdi:shower-head", "entity": "sensor.heater_flow", "flows_above": 0.2, "idle": "No draw"},
        ]), card("flow", title="Supply", steps=[
            {"name": "Utility", "icon": "mdi:transmission-tower", "entity": "sensor.utility_voltage", "low_warning": 228, "high_warning": 256, "flows_above": 100},
            {"name": "House", "icon": "mdi:home-lightning-bolt-outline", "entity": "sensor.house_power", "flows_above": 0},
            {"name": "UPS", "icon": "mdi:battery-charging-high", "entity": "sensor.ups_charge", "low_warning": 60},
        ])],
    ],
    "charts": [
        [card("trend", title="Living room air", entities=[{"entity": "sensor.living_room_co2", "name": "CO₂", "high": 1000, "high_warning": 1500}, {"entity": "sensor.living_room_pm25", "name": "PM2.5"}], shade={"entity": "binary_sensor.recirc_pump", "name": "Pump"})],
        [card("trend", title="Temperatures", compare=True, entities=["sensor.living_room_temperature", "sensor.bedroom_temperature", "sensor.kitchen_temperature", "sensor.outside_temperature"]),
         card("trend", title="House energy", show="bars", price="sensor.electricity_price", entities=["sensor.house_energy_today"]),
         card("trend", title="What the house always uses", show="bars", figure="min", entities=["sensor.house_power", {"entity": "sensor.house_power", "name": "Highest", "figure": "max"}, "sensor.nothing_yet"])],
        [card("runtime", title="When it ran", entities=["binary_sensor.vertical_freezer_running", "binary_sensor.chest_freezer_running", "binary_sensor.recirc_pump", "cover.garage_door", {"entity": "binary_sensor.garage_eye", "states": [{"state": "on", "level": "warning"}]}])],
        [card("table", title="Where it goes", sort="Now", entities=[
            {"name": n, "entity": f"sensor.{s}_power", "entity2": f"sensor.{s}_energy_today"}
            for s, n in (("rack", "Server rack"), ("furnace", "Furnace"), ("fridge", "Fridge"), ("freezers", "Freezers"), ("washer", "Washer & dryer"), ("dishwasher", "Dishwasher"), ("heater", "Under-sink heater"), ("rest", "Everything else"))
        ], columns=[{"name": "Now", "show": "bar", "total": "sum"}, {"name": "Share", "show": "share"}, {"name": "Last day", "show": "trend"}, {"name": "Today", "of": "entity2", "total": "sum"}, {"name": "Cost", "of": "entity2", "times": "sensor.electricity_price", "before": "$", "decimals": 2, "total": "sum"}])],
        [card("table", title="Guests", include=[{"match": "sensor.*_status", "label": "guests"}], trim=" status", columns=[
            {"name": "State", "states": [{"state": "stopped", "level": "advisory", "text": "Stopped"}]},
            {"name": "CPU", "find": "_status", "replace": "_cpu", "show": "bar"}, {"name": "Memory", "find": "_status", "replace": "_memory", "show": "bar", "high_warning": 110}, {"name": "Since", "show": "since"},
        ]), card("table", title="Automations", include=[{"domain": "automation"}], columns=[{"name": "State"}, {"name": "Last ran", "attribute": "last_triggered", "show": "since"}]), card("table", title="Cats", entities=[{"name": f"Cat {c}", "entity": f"sensor.cat_{c.lower()}_weight", "entity2": f"sensor.cat_{c.lower()}_visits"} for c in "ABC"], columns=[
            {"name": "Weight"}, {"name": "30 days", "show": "change", "low_warning": -4}, {"name": "Visits today", "of": "entity2"},
        ])],
    ],
    "upkeep": [
        [card("upkeep", title="Upkeep", entities=[
            {"entity": "counter.furnace_filter", "done": "script.furnace_filter_done", "what": "16x25x4, arrow toward the furnace"},
            {"entity": "counter.dehumidifier_filter", "done": "script.dehumidifier_filter_done", "what": "Rinse it, let it dry"},
            "counter.water_plants", "counter.heater_service",
            {"entity": "sensor.litter_drawer", "full": 100, "name": "Litter drawer"},
            {"entity": "input_datetime.vpn_paid", "name": "VPN", "soon_days": 30},
        ])],
        [card("next", title="Coming up", entities=[
            {"entity": "schedule.morning_hold", "name": "Morning hot water"}, {"entity": "input_datetime.robot_restart", "name": "Litter robot restarts"},
            {"entity": "sensor.generator_next_exercise", "name": "Generator exercise"}, "sun.sun",
        ]), card("batteries", title="Batteries")],
        [card("functions", title="Functions", names=[{"function": "hot_water", "icon": "mdi:water-boiler"}, {"function": "sleep", "icon": "mdi:bed-clock"}])],
        [card("functions", only=["hot_water"])],
        [card("health", title="Not reporting"), card("updates", title="Updates")],
    ],
    "day": [
        [card("situation", alarms="sensor.home_alarms", page="overview", weather="weather.home", temperature="sensor.outside_temperature", people=["person.alex_example", {"entity": "person.sam_example", "name": "Dad"}], running=[
            {"entity": "sensor.washer_watts", "above": 50, "name": "Laundry", "icon": "mdi:washing-machine"}, {"entity": "sensor.snoo_state", "state": ["level1", "baseline"], "name": "Bassinet", "show_state": True},
            {"entity": "binary_sensor.vertical_freezer_running", "name": "Freezer running"}, {"entity": "sensor.power_source", "state": "Generator", "name": "On generator power", "level": "warning"},
        ], facts=["sensor.house_power", {"domain": "light", "state": "on", "name": "lights on"}])],
        [card("recap", alarms="sensor.home_alarms", entities=["cover.garage_door", "lock.front_door", "binary_sensor.kitchen_slider"])],
        [card("heading", title="Hot water", icon="mdi:water-boiler", page="water", facts=[{"entity": "sensor.loop_estimate", "name": "loop"}]),
         card("heading", title="Homestead", icon="mdi:barn", page="homestead", alarms="sensor.home_alarms", facts=["sensor.outside_temperature"]),
         card("heading", title="Internet and network", icon="mdi:lan", page="infrastructure", alarms="sensor.home_alarms")],
        [card("weather", entity="weather.home", title="Weather", temperature="sensor.outside_temperature", days=6, sun=True, heads_up=[
            {"when": "low", "below": 12, "text": "Hard freeze: check the coop heater", "level": "warning"}, {"when": "snow"}, {"when": "wind", "above": 25},
        ])],
        [card("log", title="Perimeter", hours=48, include=[{"domain": ["lock", "cover"]}], entities=["binary_sensor.kitchen_slider", "binary_sensor.garage_eye", "light.living_room_main"])],
        [card("note", title="How recirculation decides", text="It runs when someone comes near and the loop is under [[input_number.call_below]]. Right now the loop is at [[sensor.loop_estimate]].\n\n- **Bath mode** holds it hot for an hour\n- **Night quiet** keeps it off from 10 PM\n- [Its settings](/lovelace/recirc) are on their own page"),
         card("note", title="Folded", folded=True, text="Hidden until you open it."), card("log", title="Notes")],
    ],
}

def dashboard(groups: dict[str, list[list[dict[str, Any]]]] | None = None) -> dict[str, Any]:
    views = []
    for path, sections in (groups or GROUPS).items():
        views.append(
            {
                "title": path.replace("-", " ").capitalize(),
                "path": path,
                "type": "sections",
                "max_columns": 4,
                "sections": [{"type": "grid", "column_span": 2, "cards": cards} for cards in sections],
            }
        )
    return {"title": "Gallery", "views": views}
