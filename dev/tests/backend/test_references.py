"""References and parked plans: the pure functions, on the fixture the JS tests share (same rule on both sides)."""

from __future__ import annotations

from helpers import fixture

from custom_components.control_room.maintenance import analysis, references

DOMAINS = {"sensor", "switch", "fan", "light", "binary_sensor"}


def test_static_references_templates_and_legacy_card() -> None:
    expected = fixture("expected.json")
    ex = references.extract(fixture("dashboard.json"), domains=DOMAINS)
    assert sorted(ex.refs) == expected["static_refs"]
    assert len(ex.templates) == expected["templates"]
    assert ex.legacy_self_check == [expected["legacy_self_check"]]
    assert ex.legacy_lists == {
        "refs": ["sensor.power_main", "sensor.gone_forever"],
        "known": ["device_a", "device_b"],
        "synced": ["fan.living_room_winix"],
    }
    # the legacy card's own lists are not references
    assert "sensor.gone_forever" not in ex.refs
    assert (ex.views, ex.sections, ex.badges) == (3, 3, 1)
    # where each one is used
    assert ex.refs["sensor.removed_thing"] == {"views.0.sections.0.cards.6.primary", "views.0.sections.1.cards.1.entities.1.entity"}


def test_own_cards_name_entities_under_any_key() -> None:
    config = {
        "views": [
            {
                "cards": [
                    {
                        "type": "custom:cr-situation",
                        "weather": "weather.home",
                        "people": ["person.tom", "person.ann"],
                        "title": "sensor.not_this",
                        "running": [{"entity": "sensor.a", "watts": "sensor.b", "match": "sensor.c"}],
                        "tap_action": {"action": "perform-action", "perform_action": "sensor.reload", "target": {"entity_id": "sensor.d"}},
                    },
                    {"type": "custom:cr-level-frame", "card": {"type": "tile", "note": "sensor.not_ours", "entity": "sensor.e"}},
                    {"type": "custom:other-card", "weather": "weather.not_ours"},
                ]
            }
        ]
    }
    ex = references.extract(config, domains={"sensor", "weather"})
    assert sorted(ex.refs) == ["person.ann", "person.tom", "sensor.a", "sensor.b", "sensor.d", "sensor.e", "weather.home"]


def test_parked_plan_matches_the_frontend() -> None:
    expected = fixture("expected.json")
    ex = references.extract(fixture("dashboard.json"), domains=DOMAINS)
    to_hide, to_show = analysis.plan_parked(ex.cards, set(expected["parked"]))
    assert sorted(t["path"] for t in to_hide) == sorted(expected["to_hide"])
    assert sorted(t["path"] for t in to_show) == sorted(expected["to_show"])


def test_live_values_in_a_note_are_references() -> None:
    """`[[sensor.x]]` in one of our cards' texts counts; the same characters elsewhere don't."""
    config = {
        "views": [
            {
                "cards": [
                    {"type": "custom:cr-note", "text": "Loop at [[sensor.loop]], set to [[climate.house|temperature]] or [[nope]]"},
                    {"type": "markdown", "content": "[[sensor.elsewhere]]"},
                ]
            }
        ]
    }
    assert references.extract(config, domains={"sensor", "climate"}).refs == {
        "sensor.loop": {"views.0.cards.0.text"},
        "climate.house": {"views.0.cards.0.text"},
    }


def test_excluded_paths_and_unknown_domains_are_left_out() -> None:
    config = {
        "views": [
            {
                "cards": [
                    {"type": "tile", "entity": "sensor.a"},
                    {"type": "markdown", "content": "{{ states('sensor.b') }} {{ 'mdi.icon' }} {{ this.entity_id }}"},
                    {"type": "entities", "entities": [{"entity": "this.entity_id"}]},
                ]
            }
        ]
    }
    ex = references.extract(config, domains={"sensor"}, exclude={"views.0.cards.0"})
    assert sorted(ex.refs) == ["sensor.b"]


def test_ids_built_at_render_time_are_not_references() -> None:
    """A quoted prefix joined with ~ or + is part of an id built at render time, and Home Assistant's own rule rejects
    leading, trailing or doubled underscores. Seen on a real dashboard: 'sensor.storage_' ~ pool ~ '_storage_usage_percentage'
    was reported missing. The engine still finds the real ids by rendering the template."""
    content = (
        "{% for pool in ['tank', 'rpool'] %}{{ states('sensor.storage_' ~ pool ~ '_usage') }}{% endfor %}"
        "{{ states('sensor.opnsense_interface_' + iface) }} {{ states('sensor.opnsense_interface_lan' ~ suffix) }}"
        "{{ is_state('sensor.real_one', 'on') }} {{ states(prefix ~ 'sensor.joined_before') }}"
        "{{ states('sensor.trailing_') }} {{ states('sensor._leading') }} {{ states('sensor.dou__ble') }}"
        "{{ states.sensor.also_real.state }} {{ states.sensor.bad_.state }}"
    )
    config = {"views": [{"cards": [{"type": "markdown", "content": content}, {"type": "tile", "entity": "sensor.bad_"}]}]}
    ex = references.extract(config, domains={"sensor"})
    assert sorted(ex.refs) == ["sensor.also_real", "sensor.real_one"]


def test_parked_disabled_stateless_unknown_and_bookkeeping_devices() -> None:
    """Parked entities are left out of "disabled" too; "unknown" on a button only means never pressed; Marketplace's
    per-repository devices and Control Room's own device are never "new"."""
    config = {
        "views": [
            {
                "cards": [
                    {"type": "tile", "entity": "fan.winix_living"},
                    {"type": "tile", "entity": "fan.winix_dining"},
                    {"type": "tile", "entity": "button.snoo_start"},
                    {"type": "tile", "entity": "sensor.generator_oil"},
                ]
            }
        ]
    }
    ex = references.extract(config, domains={"fan", "button", "sensor"})
    world = analysis.World(
        states={"button.snoo_start": "unknown", "sensor.generator_oil": "unknown"},
        entities={
            "fan.winix_living": {"id": "a", "platform": "winix", "disabled": True, "labels": {"parked"}},
            "fan.winix_dining": {"id": "b", "platform": "winix", "disabled": True, "labels": set()},
        },
        devices={
            "repo": {"name": "Control Room", "integrations": ["marketplace"]},
            "self": {"name": "Control Room", "integrations": ["control_room"]},
            "plug": {"name": "Christmas Tree", "integrations": ["mqtt"]},
        },
        parked={"fan.winix_living"},
    )
    report = analysis.analyze(ex, world, baseline={"devices": [], "refs": {}}, memory={}, renames={}, settings={}, templates=None)
    assert [d["entity_id"] for d in report["disabled"]] == ["fan.winix_dining"]
    assert [u["entity_id"] for u in report["unavailable"]] == ["sensor.generator_oil"]
    assert [d["id"] for d in report["new_devices"]] == ["plug"]
    assert report["counts"]["missing"] == 0


def test_parked_condition_is_exact() -> None:
    assert analysis.is_parked_condition({"condition": "state", "entity": "x.y", "state_not": ["unknown", "unavailable"]}, "x.y")
    assert not analysis.is_parked_condition({"condition": "state", "entity": "x.y", "state_not": ["unavailable"]}, "x.y")
    assert not analysis.is_parked_condition({"condition": "state", "entity": "x.z", "state_not": ["unavailable", "unknown"]}, "x.y")
    assert not analysis.is_parked_condition(
        {"condition": "state", "entity": "x.y", "state_not": ["unavailable", "unknown"], "extra": 1}, "x.y"
    )


def test_analysis_rules() -> None:
    ex = references.extract(fixture("dashboard.json"), domains=DOMAINS)
    world = analysis.World(
        states={
            "sensor.power_main": "230",
            "fan.living_room_winix": "unavailable",
            "switch.christmas_1_switch": "unavailable",
            "switch.kitchen_christmas_lights_switch": "off",
            "light.porch": "unavailable",
            "sensor.generator_status": "running",
            "sensor.new_name_temperature": "20",
        },
        entities={
            "sensor.power_main": {"id": "r1", "platform": "emporia", "disabled": False, "labels": set()},
            "light.porch": {"id": "r2", "platform": "zwave_js", "disabled": False, "labels": set()},
            "sensor.new_name_temperature": {"id": "r3", "platform": "mqtt", "disabled": False, "labels": set()},
            "fan.living_room_winix": {"id": "r4", "platform": "winix", "disabled": False, "labels": {"needs_review"}},
        },
        entity_by_reg_id={
            "r1": "sensor.power_main",
            "r2": "light.porch",
            "r3": "sensor.new_name_temperature",
            "r4": "fan.living_room_winix",
        },
        devices={
            "d1": {"name": "Old", "integrations": ["zwave_js"]},
            "d2": {"name": "New plug", "integrations": ["zwave_js"]},
            "d3": {"name": "Speaker", "integrations": ["music_assistant"]},
        },
        parked={"switch.christmas_1_switch", "switch.kitchen_christmas_lights_switch"},
    )
    report = analysis.analyze(
        ex,
        world,
        baseline={"devices": ["d1"], "refs": {}},
        memory={"sensor.old_name_temperature": "r3"},
        renames={},
        settings={"unavailable_ignore_labels": ["needs_review"], "ignore_device_integrations": ["music_assistant"]},
        templates=None,
    )
    counts = report["counts"]
    assert [r["from"] for r in report["renamed"]] == ["sensor.old_name_temperature"]
    assert report["renamed"][0]["to"] == "sensor.new_name_temperature"
    assert sorted(m["entity_id"] for m in report["missing"]) == ["sensor.removed_thing"]
    assert [d["id"] for d in report["new_devices"]] == ["d2"]
    # parked entities and ignored labels are not "unavailable"
    assert [u["entity_id"] for u in report["unavailable"]] == ["light.porch"]
    assert (counts["parked_to_hide"], counts["parked_to_show"]) == (3, 1)
    assert counts["drift"] == 1 + 1 + 1 + 3 + 1
    assert report["status"] == "attention"


def test_unavailable_entity_patterns_are_ignored() -> None:
    config = {"views": [{"cards": [{"type": "tile", "entity": "switch.dishwasher_eco"}, {"type": "tile", "entity": "switch.porch"}]}]}
    ex = references.extract(config, domains={"switch"})
    world = analysis.World(states={"switch.dishwasher_eco": "unavailable", "switch.porch": "unavailable"})
    report = analysis.analyze(
        ex, world, baseline=None, memory={}, renames={}, settings={"unavailable_ignore_entities": ["switch.dishwasher_*"]}, templates=None
    )
    assert [u["entity_id"] for u in report["unavailable"]] == ["switch.porch"]


def test_renames_reported_by_home_assistant_are_followed() -> None:
    ex = references.extract({"views": [{"cards": [{"type": "tile", "entity": "sensor.a"}]}]}, domains={"sensor"})
    world = analysis.World(
        states={"sensor.c": "1"}, entities={"sensor.c": {"id": "x", "platform": "p", "disabled": False, "labels": set()}}
    )
    report = analysis.analyze(
        ex, world, baseline=None, memory={}, renames={"sensor.a": "sensor.b", "sensor.b": "sensor.c"}, settings={}, templates=None
    )
    assert report["renamed"] == [{"from": "sensor.a", "to": "sensor.c", "paths": ["views.0.cards.0.entity"], "uses": 1}]


def test_the_3d_home_names_entities_in_many_places() -> None:
    card = {
        "type": "custom:home-3d-card",
        "plan": {"levels": [{"id": "l", "fixtures_entity": "light.stairs", "rooms": [{"id": "k", "name": "Kitchen"}]}]},
        "devices": [
            {"entity": "binary_sensor.freezer", "temperature": "sensor.freezer_t", "watts": "sensor.freezer_w", "plug": "switch.freezer", "part_of": "sensor.circuit"}
        ],
        "alarm_rooms": {"sensor.freezer_alarm": "k", "Freezers": "k", "sensor.updates": False},
        "hide": ["light.unwanted"],
        "power_total": "sensor.house_w",
    }
    ex = references.extract({"views": [{"cards": [card]}]}, domains=DOMAINS)
    assert sorted(ex.refs) == [
        "binary_sensor.freezer",
        "light.stairs",
        "sensor.circuit",
        "sensor.freezer_alarm",
        "sensor.freezer_t",
        "sensor.freezer_w",
        "sensor.house_w",
        "sensor.updates",
        "switch.freezer",
    ]
