"""A synthetic dashboard the size and shape of a real one (14 views, 90 sections, about 680 cards), for the end-to-end run.

Nothing here is anyone's real home. It has what makes a dashboard hard to show: long templates, automatic lists, nested
stacks, very long entity ids, conditional cards, a view with 130 cards, entities that no longer exist and tiles that
are put away.
"""

from __future__ import annotations

from datetime import UTC, datetime, timedelta
import json
from pathlib import Path
import sys
from typing import Any

import house

GONE = ("sensor.brooder_air_temperature", "sensor.brooder_air_humidity")
LONG = "sensor.utility_room_heat_pump_water_heater_compressor_discharge_temperature"
READINGS = [f"sensor.test_reading_{i}" for i in range(1, 41)]
SWITCHES = [f"switch.test_plug_{i}" for i in range(1, 21)]
VIEWS = [
    ("Overview", "overview", "mdi:view-dashboard", None, 5),
    ("Spaces", "spaces", "mdi:floor-plan", None, 6),
    ("Power", "power", "mdi:transmission-tower", None, 7),
    ("Generator", "generator", "mdi:engine", "power", 6),
    ("Water & Heat", "water", "mdi:water-boiler", None, 6),
    ("Recirc tuning", "recirc-tuning", "mdi:tune", "water", 9),
    ("Air", "air", "mdi:air-filter", None, 5),
    ("Perimeter", "perimeter", "mdi:shield-home", None, 6),
    ("Homestead", "homestead", "mdi:barn", None, 4),
    ("Infrastructure", "infrastructure", "mdi:server-network", None, 10),
    ("Network", "network", "mdi:chart-line", "infrastructure", 6),
    ("Upkeep", "upkeep", "mdi:wrench-clock", None, 5),
    ("Setpoints", "setpoints", "mdi:tune-variant", "overview", 11),
    ("Journal", "journal", "mdi:notebook", "overview", 4),
]


def tile(entity: str, **extra: Any) -> dict[str, Any]:
    return {"type": "tile", "entity": entity, "grid_options": {"columns": 6}, **extra}


def mushroom(name: str, entity: str) -> dict[str, Any]:
    return {
        "type": "custom:mushroom-template-card",
        "primary": name,
        "secondary": f"{{{{ states('{entity}') }}}} W",
        "icon": "mdi:flash",
        "color": f"{{{{ 'blue' if states('{entity}') | float(0) > 1000 else 'grey' }}}}",
        "grid_options": {"columns": 12},
    }


def text(name: str, *entities: str) -> dict[str, Any]:
    sets = "\n".join(f"{{%- set v{i} = states('{e}') -%}}" for i, e in enumerate(entities))
    shows = " · ".join(f"{{{{ v{i} }}}}" for i in range(len(entities)))
    return {
        "type": "markdown",
        "content": f"{{%- set ns = namespace(a=[]) -%}}\n{sets}\n#### {name}\n\n{shows}",
        "grid_options": {"columns": "full"},
    }


def alarm(p: int, sys: str, msg: str, entity: str, view: str, icon: str, hours: float) -> dict[str, Any]:
    since = datetime.now(UTC) - timedelta(hours=hours)
    return {"p": p, "sys": sys, "msg": msg, "entity": entity, "view": view, "icon": icon, "since": since.isoformat()}


ALARMS = [
    alarm(3, "Mailbox", "Mail is waiting", SWITCHES[0], "perimeter", "mdi:mailbox", 9),
    alarm(2, "Litter-Robot", "Robot reports an error", SWITCHES[4], "homestead", "mdi:cat", 300),
    alarm(3, "Litter-Robot", "Waste drawer 97%", READINGS[8], "homestead", "mdi:cat", 310),
    alarm(3, "Upkeep", "1 due — Dyson filter", READINGS[9], "upkeep", "mdi:wrench-clock", 420),
    alarm(3, "Internet", "Starlink backup is offline — no failover path", READINGS[1], "infrastructure", "mdi:web", 0.2),
    alarm(3, "Batteries", "Mailbox Roadside Sensor 14%", READINGS[2], "upkeep", "mdi:battery-20", 30),
]


def graph(name: str, *entities: str) -> dict[str, Any]:
    return {
        "type": "history-graph",
        "title": name,
        "hours_to_show": 24,
        "entities": [{"entity": e} for e in entities],
        "grid_options": {"columns": "full"},
    }


def section(name: str, cards: list[dict[str, Any]], span: int = 1) -> dict[str, Any]:
    out: dict[str, Any] = {"type": "grid", "cards": [{"type": "heading", "heading": name}, *cards]}
    if span > 1:
        out["column_span"] = span
    return out


def dashboard() -> dict[str, Any]:
    n = 0

    def reading() -> str:
        nonlocal n
        n += 1
        return READINGS[n % len(READINGS)]

    views: list[dict[str, Any]] = []
    for title, path, icon, parent, count in VIEWS:
        view: dict[str, Any] = {"title": title, "path": path, "icon": icon, "type": "sections", "max_columns": 4, "sections": []}
        if parent:
            view |= {"subview": True, "back_path": f"/control-room/{parent}"}
        size = 12 if path == "infrastructure" else 6
        for s in range(count):
            cards: list[dict[str, Any]] = [tile(reading()) for _ in range(size)]
            cards.append(mushroom(f"System {s + 1}", reading()))
            if s % 2 == 0:
                cards.append(text(f"{title} notes {s + 1}", reading(), reading()))
            if s % 3 == 0:
                cards.append(graph(f"{title} trend {s + 1}", reading(), reading()))
            view["sections"].append(section(f"{title} {s + 1}", cards, 2 if s == 0 else 1))
        views.append(view)

    by = {v["path"]: v for v in views}
    by["overview"]["badges"] = [
        {
            "type": "entity",
            "entity": SWITCHES[i],
            "name": f"Running {i}",
            "visibility": [{"condition": "state", "entity": SWITCHES[i], "state": "on"}],
        }
        for i in range(12)
    ]
    by["overview"]["sections"][0] = section(
        "Alarms & advisories",
        [
            text("All systems", READINGS[0], READINGS[1]),
            {"type": "custom:cr-alarms", "entity": "sensor.control_room_alarms", "max_advisories": 3},
            {"type": "custom:cr-maintenance-card"},
            {
                "type": "custom:cr-level-frame",
                "level_template": f"{{{{ 1 if states('{READINGS[0]}') | int(0) > 0 else 0 }}}}",
                "card": mushroom("Framed", READINGS[0]),
                "grid_options": {"columns": 12},
            },
            {"type": "custom:fake-pack-card", "grid_options": {"columns": 6}},
            {
                "type": "custom:my-hello-card",
                "entity": READINGS[0],
                "template": f"{{{{ states('{READINGS[2]}') }}}}",
                "grid_options": {"columns": 6},
            },
        ],
        2,
    )
    by["homestead"]["sections"] = [
        section(
            "Chicken coop",
            [
                tile(SWITCHES[0], name="Coop door"),
                tile(SWITCHES[1], name="Water bucket"),
                tile(SWITCHES[2], name="Coop lamp"),
                tile(READINGS[3], name="Coop light"),
            ],
        ),
        section("Brooder", [tile(GONE[0]), tile(GONE[1]), tile(SWITCHES[3], name="Brooder heat lamp"), tile("switch.christmas_lights")]),
        section(
            "Climate",
            [
                {
                    "type": "history-graph",
                    "title": "Coop and brooder",
                    "entities": [{"entity": READINGS[4], "name": "Coop"}, {"entity": GONE[0], "name": "Brooder"}],
                    "grid_options": {"columns": "full"},
                },
                tile(LONG),
                {"type": "vertical-stack", "cards": [tile(READINGS[5]), tile(READINGS[6])]},
                tile(
                    READINGS[7], name="Only when high", visibility=[{"condition": "numeric_state", "entity": READINGS[7], "above": 99999}]
                ),
            ],
            2,
        ),
        section("Animals", [tile(READINGS[8], name="Litter robot"), tile(SWITCHES[4], name="Cat flap")]),
    ]
    by["upkeep"]["sections"][1]["cards"].append(
        {"type": "entities", "title": "Sensors to clean", "entities": [READINGS[9], GONE[1], READINGS[10]]}
    )
    by["spaces"]["sections"][1]["cards"].insert(1, tile("sensor.old_name", name=None) | {"type": "tile"})
    del by["spaces"]["sections"][1]["cards"][1]["name"]
    return {"title": "Control Room", "views": views}


def configuration() -> str:
    """The template entities the dashboard shows."""
    names = [f"Test reading {i}" for i in range(1, 41)] + [
        "Old name",
        "Coop air temperature",
        "Brooder climate air temperature",
        "Utility room heat pump water heater compressor discharge temperature",
    ]
    lines = ["template:", "  - sensor:"]
    for i, name in enumerate(names):
        slug = name.lower().replace(" ", "_")
        lines += [
            f"      - name: {name}",
            f"        unique_id: {slug}",
            "        unit_of_measurement: W",
            "        state_class: measurement",
            f'        state: "{(i * 37) % 1500}"',
        ]
    lines += [f"      - {json.dumps(sensor)}" for sensor in house.TEMPLATE_SENSORS]
    lines += [
        "      - name: Control Room alarms",
        "        unique_id: control_room_alarms",
        f'        state: "{len(ALARMS)}"',
        "        attributes:",
        "          items: " + json.dumps("{{ " + json.dumps(ALARMS) + " }}"),
    ]
    return "\n".join(lines) + "\n" + house.yaml()


if __name__ == "__main__":
    Path(sys.argv[1]).write_text(json.dumps(dashboard()), encoding="utf-8") if len(sys.argv) > 1 else print(configuration(), end="")
