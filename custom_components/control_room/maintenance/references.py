"""What a dashboard config refers to. Pure functions on plain data (no Home Assistant objects), tested on their own.

A reference is an entity id the dashboard uses, with every place (path) it's used at. They come from:
- entity keys (`entity`, `entities`, `entity_id`, ...), including the entity of a visibility condition, and any key
  of Control Room's own cards, with the live values in their texts (`[[sensor.x]]`);
- inside templates: quoted ids (`'sensor.x'`) and `states.sensor.x`;
- (added by the engine) the entities a template actually reads when Home Assistant renders it, which catches ids built
  at render time (`'sensor.' ~ guest ~ '_status'`).

Paths are the keys and indexes joined by dots, e.g. `views.3.sections.1.cards.0`.
"""

from __future__ import annotations

from collections.abc import Iterable
from dataclasses import dataclass, field
import re
from typing import Any

ENTITY_KEYS = frozenset({"entity", "entities", "entity_id", "camera_image", "image_entity"})
CARD_LIST_KEYS = frozenset({"cards", "badges"})
# Control Room's own cards name entities under their own keys (`weather: weather.home`, `watts: sensor.tv_power`), so
# in them every entity id counts, wherever it stands, but for these keys: actions, patterns and words.
OWN_CARD = ("custom:cr-", "custom:home-3d-card")
OWN_CARD_LEFT_OUT = frozenset({"hide"})  # a list of what the card must not show: nothing is missing when one of these is gone
OWN_CARD_MAPS = frozenset({"alarm_rooms"})  # entities as keys: {sensor.freezer: basement}
OWN_CARD_WORDS = frozenset({"action", "perform_action", "service", "match", "name", "title", "text", "type", "navigation_path"})
OWN_LIVE_VALUE = re.compile(r"\[\[([a-z_][a-z0-9_]*\.[a-z0-9_]+)(?:\|[^\]]*)?\]\]")
TEMPLATE_MARK = re.compile(r"\{\{|\{%|\{#")
QUOTED_ID = re.compile(r"""(['"])([a-z_][a-z0-9_]*)\.([a-z0-9_]+)\1""")
STATES_ID = re.compile(r"(?<![\w.])states\.([a-z_][a-z0-9_]*)\.([a-z0-9_]+)")
ENTITY_ID = re.compile(r"^([a-z_][a-z0-9_]*)\.([a-z0-9_]+)$")
# Home Assistant's own rule for a valid entity id: no leading, trailing or doubled underscore on either side. A
# quoted 'sensor.storage_' is the start of an id built at render time, not a reference.
VALID_ENTITY_ID = re.compile(r"^(?!.+__)(?!_)[\da-z_]+(?<!_)\.(?!_)[\da-z_]+(?<!_)$")
# A quoted string joined to more text with ~ or + ('sensor.pool_' ~ name ~ '_usage') is part of an id built at render
# time: the engine finds the real ids by rendering the template.
JOINED_AFTER = re.compile(r"\s*[~+]")
# The self-check card the hand-maintained Control Room had: a markdown card holding the baseline as Jinja lists.
LEGACY_LIST = re.compile(r"\{%-?\s*set\s+(refs|known|synced)\s*=\s*\[(.*?)\]\s*-?%\}", re.DOTALL)
QUOTED = re.compile(r"""['"]([^'"\s]+)['"]""")

# Entity domains that exist whether or not anything of theirs is loaded right now (plus the platforms, added by the
# engine from Home Assistant's own list), so a reference to an entity of a removed integration is still recognised.
BASE_DOMAINS = frozenset(
    {
        "automation",
        "counter",
        "group",
        "input_boolean",
        "input_button",
        "input_datetime",
        "input_number",
        "input_select",
        "input_text",
        "person",
        "plant",
        "proximity",
        "scene",
        "schedule",
        "script",
        "sun",
        "timer",
        "zone",
    }
)


def path_str(path: Iterable[str | int]) -> str:
    """('views', 3, 'cards', 0) -> 'views.3.cards.0'."""
    return ".".join(str(part) for part in path)


@dataclass(slots=True)
class TemplateSite:
    """A string holding a template, with the card it belongs to (its config is the template's `config`)."""

    path: str
    text: str
    card: dict[str, Any] | None
    card_path: str | None


@dataclass(slots=True)
class EntityCard:
    """A card or badge with an `entity` of its own: the tiles parked entities hide."""

    path: str
    entity: str
    visibility: Any


@dataclass
class Extraction:
    """Everything found in one dashboard config."""

    refs: dict[str, set[str]] = field(default_factory=dict)
    templates: list[TemplateSite] = field(default_factory=list)
    cards: list[EntityCard] = field(default_factory=list)
    legacy_self_check: list[str] = field(default_factory=list)
    legacy_lists: dict[str, list[str]] = field(default_factory=dict)
    views: int = 0
    sections: int = 0
    card_count: int = 0
    badges: int = 0

    def add(self, entity_id: str, path: str) -> None:
        self.refs.setdefault(entity_id, set()).add(path)


def is_joined(text: str, start: int, end: int) -> bool:
    """Whether the quoted string at text[start:end] is concatenated (~ or +) with something on either side."""
    i = start - 1
    while i >= 0 and text[i].isspace():
        i -= 1
    return (i >= 0 and text[i] in "~+") or JOINED_AFTER.match(text, end) is not None


def legacy_lists(text: str) -> dict[str, list[str]]:
    """The refs / known / synced lists of a legacy self-check template, by name."""
    return {m.group(1): QUOTED.findall(m.group(2)) for m in LEGACY_LIST.finditer(text)}


def is_legacy_self_check(node: Any) -> bool:
    """A markdown card embedding the hand-kept baseline (both a refs and a known list)."""
    if not isinstance(node, dict) or node.get("type") != "markdown":
        return False
    content = node.get("content")
    if not isinstance(content, str):
        return False
    found = legacy_lists(content)
    return "refs" in found and "known" in found


def extract(config: dict[str, Any], *, domains: Iterable[str], exclude: Iterable[str] = ()) -> Extraction:
    """Walk a dashboard config once and collect references, templates and entity cards."""
    known = frozenset(domains) | BASE_DOMAINS
    skip = frozenset(exclude)
    ex = Extraction()

    def entity_id(value: Any) -> str | None:
        if isinstance(value, str):
            m = ENTITY_ID.match(value)
            if m and m.group(1) in known and VALID_ENTITY_ID.match(value):
                return value
        return None

    def from_key(value: Any, path: tuple[str | int, ...]) -> None:
        if (eid := entity_id(value)) is not None:
            ex.add(eid, path_str(path))
        elif isinstance(value, list):
            for i, item in enumerate(value):
                if (eid := entity_id(item)) is not None:
                    ex.add(eid, path_str((*path, i)))
            # dict items ({entity: ...}) are found when the walk reaches them

    def from_template(text: str, where: str) -> None:
        for m in QUOTED_ID.finditer(text):
            eid = f"{m.group(2)}.{m.group(3)}"
            if m.group(2) in known and VALID_ENTITY_ID.match(eid) and not is_joined(text, m.start(), m.end()):
                ex.add(eid, where)
        for m in STATES_ID.finditer(text):
            eid = f"{m.group(1)}.{m.group(2)}"
            if m.group(1) in known and VALID_ENTITY_ID.match(eid):
                ex.add(eid, where)

    def walk(node: Any, path: tuple[str | int, ...], parent: str | None, card: dict[str, Any] | None, card_path: str | None) -> None:
        here = path_str(path)
        if here in skip:
            return
        if isinstance(node, dict):
            if is_legacy_self_check(node):
                ex.legacy_self_check.append(here)
                ex.legacy_lists = legacy_lists(node["content"])
                return
            if parent == "views":
                ex.views += 1
            elif parent == "sections":
                ex.sections += 1
            elif parent in ("cards", "card") and "type" in node:
                ex.card_count += 1
            elif parent == "badges":
                ex.badges += 1
            if parent in ("cards", "card", "badges") and "type" in node:
                card, card_path = node, here
            if parent in CARD_LIST_KEYS and isinstance(node.get("entity"), str) and entity_id(node["entity"]):
                ex.cards.append(EntityCard(here, node["entity"], node.get("visibility")))
            ours = card is not None and str(card.get("type")).startswith(OWN_CARD)
            for key, value in node.items():
                child = (*path, key)
                if ours and key in OWN_CARD_LEFT_OUT:
                    continue
                if ours and key in OWN_CARD_MAPS and isinstance(value, dict):
                    from_key(list(value), child)
                if key in ENTITY_KEYS or (ours and key not in OWN_CARD_WORDS):
                    from_key(value, child)
                walk(value, child, key, card, card_path)
        elif isinstance(node, list):
            for i, item in enumerate(node):
                walk(item, (*path, i), parent, card, card_path)
        elif isinstance(node, str) and "[[" in node and card is not None and str(card.get("type")).startswith(OWN_CARD):
            for found in OWN_LIVE_VALUE.findall(node):
                if (eid := entity_id(found)) is not None:
                    ex.add(eid, here)
        elif isinstance(node, str) and TEMPLATE_MARK.search(node):
            ex.templates.append(TemplateSite(here, node, card, card_path))
            from_template(node, here)

    walk(config, (), None, None, None)
    return ex
