"""What Control Room keeps: its settings and the maintenance memory (baseline, registry ids, renames, history).

Two stores, both the integration's own: `.storage/control_room.settings` and `.storage/control_room.maintenance`.
Settings are edited on the Center's Settings page; every change is validated as a whole before it is kept.
"""

from __future__ import annotations

import copy
import re
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
import voluptuous as vol

from .const import CONF_DASHBOARD, DEFAULT_DASHBOARD, HISTORY_KEEP, PANEL_ICON, PANEL_TITLE, STORE_MAINTENANCE, STORE_SETTINGS

SETTINGS_VERSION = 1
MAINTENANCE_VERSION = 1

LEVELS = ("normal", "advisory", "warning", "alarm")
CSS_COLOR = re.compile(r"^[#a-zA-Z0-9(),.%\s/-]{0,64}$")
SLUG_LIST = vol.All([vol.All(str, vol.Length(min=1, max=64))], vol.Length(max=200))

DEFAULT_SETTINGS: dict[str, Any] = {
    "dashboard": DEFAULT_DASHBOARD,
    "panel_title": PANEL_TITLE,
    "panel_icon": PANEL_ICON,
    # entities carrying this label are "parked": their tiles hide until they come back
    "parked_label": "parked",
    # new devices from these integrations are churn, not news
    "ignore_device_integrations": ["music_assistant"],
    # referenced entities that are unavailable are listed, except these
    "unavailable_ignore_integrations": ["cast", "music_assistant", "mobile_app", "unifi", "ember_mug"],
    "unavailable_ignore_domains": ["media_player"],
    "unavailable_ignore_labels": ["needs_review"],
    # entity id patterns (fnmatch: switch.dishwasher_*) left out of the unavailable list
    "unavailable_ignore_entities": [],
    # dashboard paths (views.3.sections.1.cards.0) left out of reference checks
    "exclude_paths": [],
    "slow_template_ms": 100,
    "backup_keep": 30,
    "auto_scan": True,
    # ISA-101 colours; empty = the theme's own grey/blue/amber/red
    "colors": {level: "" for level in LEVELS},
    # card library id -> enabled (a library not listed uses its own default)
    "libraries": {},
}

SETTINGS_SCHEMA = vol.Schema(
    {
        vol.Required("dashboard"): vol.All(str, vol.Length(min=1, max=100)),
        vol.Required("panel_title"): vol.All(str, vol.Length(min=1, max=40)),
        vol.Required("panel_icon"): vol.All(str, vol.Match(r"^[a-z0-9-]+:[a-z0-9-]+$")),
        vol.Required("parked_label"): vol.All(str, vol.Length(max=100)),
        vol.Required("ignore_device_integrations"): SLUG_LIST,
        vol.Required("unavailable_ignore_integrations"): SLUG_LIST,
        vol.Required("unavailable_ignore_domains"): SLUG_LIST,
        vol.Required("unavailable_ignore_labels"): SLUG_LIST,
        vol.Required("unavailable_ignore_entities"): vol.All([vol.All(str, vol.Match(r"^[a-z0-9_*?.\[\]-]{1,120}$"))], vol.Length(max=200)),
        vol.Required("exclude_paths"): vol.All([vol.All(str, vol.Match(r"^[A-Za-z0-9_.-]{1,200}$"))], vol.Length(max=200)),
        vol.Required("slow_template_ms"): vol.All(vol.Coerce(int), vol.Range(min=5, max=10000)),
        vol.Required("backup_keep"): vol.All(vol.Coerce(int), vol.Range(min=1, max=500)),
        vol.Required("auto_scan"): bool,
        vol.Required("colors"): {vol.In(LEVELS): vol.All(str, vol.Match(CSS_COLOR))},
        vol.Required("libraries"): {vol.All(str, vol.Length(min=1, max=40)): bool},
    }
)


def merge_settings(current: dict[str, Any], changes: dict[str, Any]) -> dict[str, Any]:
    """Settings with changes applied (colours and libraries merge key by key), validated as a whole."""
    unknown = set(changes) - set(DEFAULT_SETTINGS)
    if unknown:
        raise vol.Invalid(f"unknown settings: {', '.join(sorted(unknown))}")
    merged = copy.deepcopy(current)
    for key, value in changes.items():
        if key in ("colors", "libraries") and isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = {**merged[key], **value}
        else:
            merged[key] = value
    return SETTINGS_SCHEMA(merged)


class ControlRoomStore:
    """The settings and the maintenance memory, loaded once and written shortly after each change."""

    def __init__(self, hass: HomeAssistant) -> None:
        self._settings_store: Store[dict[str, Any]] = Store(hass, SETTINGS_VERSION, STORE_SETTINGS)
        self._maintenance_store: Store[dict[str, Any]] = Store(hass, MAINTENANCE_VERSION, STORE_MAINTENANCE)
        self.settings: dict[str, Any] = copy.deepcopy(DEFAULT_SETTINGS)
        self.maintenance: dict[str, Any] = {"baseline": None, "memory": {}, "renames": {}, "history": []}

    async def async_load(self, entry: ConfigEntry) -> None:
        """Read both stores; settings missing from the file take their defaults (the dashboard from setup)."""
        raw = await self._settings_store.async_load() or {}
        base = copy.deepcopy(DEFAULT_SETTINGS)
        if entry.data.get(CONF_DASHBOARD):
            base["dashboard"] = entry.data[CONF_DASHBOARD]
        known = {k: v for k, v in raw.items() if k in DEFAULT_SETTINGS}
        try:
            self.settings = merge_settings(base, known)
        except vol.Invalid:
            # a damaged file: keep what validates key by key, defaults for the rest
            settings = base
            for key, value in known.items():
                try:
                    settings = merge_settings(settings, {key: value})
                except vol.Invalid:
                    continue
            self.settings = settings
        stored = await self._maintenance_store.async_load() or {}
        self.maintenance = {
            "baseline": stored.get("baseline") if isinstance(stored.get("baseline"), dict) else None,
            "memory": dict(stored.get("memory") or {}),
            "renames": dict(stored.get("renames") or {}),
            "history": list(stored.get("history") or [])[-HISTORY_KEEP:],
        }

    def update_settings(self, changes: dict[str, Any]) -> dict[str, Any]:
        """Apply changes (raises vol.Invalid, keeping nothing, if the result doesn't validate)."""
        self.settings = merge_settings(self.settings, changes)
        self._settings_store.async_delay_save(lambda: self.settings, 1)
        return self.settings

    def save_maintenance(self) -> None:
        """Write the maintenance memory shortly, batching quick changes."""
        self._maintenance_store.async_delay_save(lambda: self.maintenance, 5)
