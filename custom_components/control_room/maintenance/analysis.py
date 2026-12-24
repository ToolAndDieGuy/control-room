"""The maintenance report: a dashboard's references held against what Home Assistant has now.

Pure functions on plain data. The engine (engine.py) builds `World` from Home Assistant's registries and states;
the tests build it by hand. The rules mirror the hand-run "Update Control Room" procedure:

- missing: referenced, but no such entity (neither a state nor a registry entry);
- renamed: a missing reference whose registry entry still exists under a new entity id (found from a rename Home
  Assistant reported, or from the registry id remembered for it); the Center can rewrite these automatically;
- new devices: devices not in the accepted baseline (integrations that churn devices are left out, and so are the
  bookkeeping devices Marketplace keeps per repository and Control Room's own);
- parked tiles: every card or badge whose own `entity` carries the parked label must have the visibility condition
  `{condition: state, entity: <itself>, state_not: [unavailable, unknown]}`, and no other card may have it;
- unavailable: referenced entities that are unavailable or unknown right now, apart from parked ones, the ignore
  lists, and "unknown" where it only means never used (a button never pressed) (information, not drift);
- disabled: referenced entities whose registry entry is disabled, apart from parked ones (information, not drift);
- templates: what rendering each template found (errors, slow, scans of all states).

drift = missing + renamed + new devices + parked tiles to hide + parked tiles to show.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from fnmatch import fnmatchcase
from typing import Any

from .references import EntityCard, Extraction

UNAVAILABLE = frozenset({"unavailable", "unknown"})
# Domains whose state is the time of the last use, so "unknown" only means never used (a button never pressed).
STATELESS_DOMAINS = frozenset({"button", "input_button", "scene", "event", "notify", "tts", "stt", "conversation", "wake_word"})
# Devices that are bookkeeping, never dashboard content: one per Marketplace (or HACS) repository, and Control Room's own.
BOOKKEEPING_DEVICE_INTEGRATIONS = frozenset({"control_room", "marketplace", "hacs"})
PARKED_CONDITION_KEYS = frozenset({"condition", "entity", "state_not"})
RENAME_HOPS = 8
LIST_LIMIT = 500  # at most this many items per list in a report (the counts are always exact)


@dataclass
class World:
    """What the analysis needs to know about Home Assistant, as plain data."""

    states: dict[str, str] = field(default_factory=dict)
    # entity_id -> {"id": registry id, "platform": integration, "disabled": bool, "labels": set, "device_id": str|None}
    entities: dict[str, dict[str, Any]] = field(default_factory=dict)
    entity_by_reg_id: dict[str, str] = field(default_factory=dict)
    # device id -> {"name", "model", "manufacturer", "area", "integrations": [domains], "service": bool}
    devices: dict[str, dict[str, Any]] = field(default_factory=dict)
    parked: set[str] = field(default_factory=set)


def is_parked_condition(condition: Any, entity: str) -> bool:
    """The exact visibility condition a parked tile carries."""
    if not isinstance(condition, dict) or set(condition) - PARKED_CONDITION_KEYS:
        return False
    state_not = condition.get("state_not")
    return (
        condition.get("condition") == "state"
        and condition.get("entity") == entity
        and isinstance(state_not, list)
        and len(state_not) == len(UNAVAILABLE)
        and set(state_not) == UNAVAILABLE
    )


def plan_parked(cards: list[EntityCard], parked: set[str]) -> tuple[list[dict[str, str]], list[dict[str, str]]]:
    """(tiles to hide while parked, tiles to show again): the cards whose condition doesn't match the label."""
    to_hide: list[dict[str, str]] = []
    to_show: list[dict[str, str]] = []
    for card in cards:
        conditions = card.visibility if isinstance(card.visibility, list) else []
        has = any(is_parked_condition(c, card.entity) for c in conditions)
        if card.entity in parked and not has:
            to_hide.append({"path": card.path, "entity": card.entity})
        elif card.entity not in parked and has:
            to_show.append({"path": card.path, "entity": card.entity})
    return to_hide, to_show


def _resolve_rename(eid: str, world: World, memory: dict[str, str], renames: dict[str, str], baseline_refs: dict[str, Any]) -> str | None:
    """Where a missing reference went, if Home Assistant still has its registry entry."""
    # 1. renames Home Assistant reported while Control Room was watching (followed through chains a -> b -> c)
    target, hops, seen = eid, 0, {eid}
    while target in renames and hops < RENAME_HOPS:
        target = renames[target]
        hops += 1
        if target in seen:
            break
        seen.add(target)
        if target in world.entities or target in world.states:
            return target if target != eid else None
    # 2. the registry id remembered for it (from earlier scans, or the accepted baseline)
    reg_id = memory.get(eid) or (baseline_refs.get(eid) if isinstance(baseline_refs, dict) else None)
    if reg_id and (now := world.entity_by_reg_id.get(reg_id)) and now != eid:
        return now
    return None


def _paths(paths: set[str]) -> list[str]:
    return sorted(paths)[:20]


def analyze(
    ex: Extraction,
    world: World,
    *,
    baseline: dict[str, Any] | None,
    memory: dict[str, str],
    renames: dict[str, str],
    settings: dict[str, Any],
    templates: dict[str, Any] | None,
) -> dict[str, Any]:
    """The report the Center shows and the sensor counts."""
    baseline_refs = (baseline or {}).get("refs") or {}
    ignore_integrations = set(settings.get("unavailable_ignore_integrations") or ())
    ignore_domains = set(settings.get("unavailable_ignore_domains") or ())
    ignore_labels = set(settings.get("unavailable_ignore_labels") or ())
    ignore_patterns = list(settings.get("unavailable_ignore_entities") or ())
    ignore_device_integrations = set(settings.get("ignore_device_integrations") or ()) | BOOKKEEPING_DEVICE_INTEGRATIONS

    missing: list[dict[str, Any]] = []
    renamed: list[dict[str, Any]] = []
    unavailable: list[dict[str, Any]] = []
    disabled: list[dict[str, Any]] = []
    for eid in sorted(ex.refs):
        paths = ex.refs[eid]
        entity = world.entities.get(eid)
        state = world.states.get(eid)
        if entity is None and state is None:
            if (to := _resolve_rename(eid, world, memory, renames, baseline_refs)) is not None:
                renamed.append({"from": eid, "to": to, "paths": _paths(paths), "uses": len(paths)})
            else:
                missing.append({"entity_id": eid, "paths": _paths(paths), "uses": len(paths)})
            continue
        if state is None and entity is not None and entity.get("disabled"):
            if eid not in world.parked:
                disabled.append({"entity_id": eid, "paths": _paths(paths), "uses": len(paths)})
            continue
        if state in UNAVAILABLE and eid not in world.parked:
            domain = eid.split(".", 1)[0]
            if state == "unknown" and domain in STATELESS_DOMAINS:
                continue
            if domain in ignore_domains or any(fnmatchcase(eid, pattern) for pattern in ignore_patterns):
                continue
            if entity is not None and (entity.get("platform") in ignore_integrations or set(entity.get("labels") or ()) & ignore_labels):
                continue
            unavailable.append({"entity_id": eid, "state": state, "paths": _paths(paths), "uses": len(paths)})

    new_devices: list[dict[str, Any]] = []
    if baseline is not None:
        known = set(baseline.get("devices") or ())
        for device_id, device in world.devices.items():
            if device_id in known:
                continue
            if set(device.get("integrations") or ()) & ignore_device_integrations:
                continue
            new_devices.append(
                {
                    "id": device_id,
                    **{k: device.get(k) for k in ("name", "model", "manufacturer", "area", "integrations")},
                    "service": bool(device.get("service")),
                }
            )
        new_devices.sort(key=lambda d: (str(d.get("area") or "~"), str(d.get("name") or "")))

    to_hide, to_show = plan_parked(ex.cards, world.parked)
    shown_entities = {card.entity for card in ex.cards}
    parked_members = []
    for eid in sorted(world.parked):
        tiles = [card for card in ex.cards if card.entity == eid]
        hidden = sum(
            1 for card in tiles if any(is_parked_condition(c, eid) for c in (card.visibility if isinstance(card.visibility, list) else []))
        )
        parked_members.append(
            {"entity_id": eid, "state": world.states.get(eid), "tiles": len(tiles), "hidden": hidden, "on_dashboard": eid in shown_entities}
        )

    t = templates or {}
    counts = {
        "missing": len(missing),
        "renamed": len(renamed),
        "new_devices": len(new_devices),
        "parked_to_hide": len(to_hide),
        "parked_to_show": len(to_show),
        "unavailable": len(unavailable),
        "disabled": len(disabled),
        "template_errors": len(t.get("errors") or ()),
        "slow_templates": len(t.get("slow") or ()),
        "broad_templates": len(t.get("broad") or ()),
        "heavy_templates": len(t.get("heavy") or ()),
        "refs": len(ex.refs),
    }
    counts["drift"] = counts["missing"] + counts["renamed"] + counts["new_devices"] + counts["parked_to_hide"] + counts["parked_to_show"]
    return {
        "status": "attention" if counts["drift"] or counts["template_errors"] or counts["heavy_templates"] else "ok",
        "counts": counts,
        "missing": missing[:LIST_LIMIT],
        "renamed": renamed[:LIST_LIMIT],
        "new_devices": new_devices[:LIST_LIMIT],
        "unavailable": unavailable[:LIST_LIMIT],
        "disabled": disabled[:LIST_LIMIT],
        "parked": {"members": parked_members[:LIST_LIMIT], "to_hide": to_hide[:LIST_LIMIT], "to_show": to_show[:LIST_LIMIT]},
        "templates": t,
        "baseline": None
        if baseline is None
        else {
            "created_at": baseline.get("created_at"),
            "refs": len(baseline.get("refs") or {}),
            "devices": len(baseline.get("devices") or ()),
            "parked": len(baseline.get("parked") or ()),
            "source": baseline.get("source", "accepted"),
        },
        "structure": {
            "views": ex.views,
            "sections": ex.sections,
            "cards": ex.card_count,
            "badges": ex.badges,
            "templates": len(ex.templates),
        },
        "legacy": {"self_check_cards": ex.legacy_self_check, "has_baseline_lists": bool(ex.legacy_lists)},
    }
