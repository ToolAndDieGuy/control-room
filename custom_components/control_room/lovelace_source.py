"""Reading dashboards: the one place Control Room touches the dashboard integration's data.

Writes never happen here. The Center writes a dashboard from the frontend through Home Assistant's own
`lovelace/config/save` command (after a backup), exactly as Home Assistant's own editor does. The backend only reads,
for the maintenance checks and for scheduled backups, through `LOVELACE_DATA`, which the dashboard integration exports.
Keeping that in one small module means a change on Home Assistant's side is a change here only.
"""

from __future__ import annotations

from typing import Any

from homeassistant.components.lovelace import LOVELACE_DATA
from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError

DEFAULT_KEY = "lovelace"


def _key(url_path: str | None) -> str | None:
    return None if url_path in (None, "", DEFAULT_KEY) else url_path


def list_dashboards(hass: HomeAssistant) -> list[dict[str, Any]]:
    """Every dashboard: url path, title, icon and mode (storage, yaml or auto-gen)."""
    data = hass.data.get(LOVELACE_DATA)
    if data is None:
        return []
    out: list[dict[str, Any]] = []
    for url_path, dashboard in data.dashboards.items():
        conf = getattr(dashboard, "config", None) or {}
        out.append(
            {
                "url_path": url_path or DEFAULT_KEY,
                "title": conf.get("title") or url_path or "Overview",
                "icon": conf.get("icon"),
                "mode": getattr(dashboard, "mode", "unknown"),
            }
        )
    return sorted(out, key=lambda item: (item["url_path"] != DEFAULT_KEY, item["url_path"]))


def dashboard_info(hass: HomeAssistant, url_path: str | None) -> dict[str, Any] | None:
    """One dashboard's entry from list_dashboards, or None when there is no such dashboard."""
    key = _key(url_path) or DEFAULT_KEY
    return next((item for item in list_dashboards(hass) if item["url_path"] == key), None)


async def async_get_config(hass: HomeAssistant, url_path: str | None) -> dict[str, Any] | None:
    """A dashboard's config as Home Assistant serves it, or None (no such dashboard, or never saved).

    The returned dict is Home Assistant's own object: callers must only read it.
    """
    data = hass.data.get(LOVELACE_DATA)
    if data is None:
        return None
    dashboard = data.dashboards.get(_key(url_path))
    if dashboard is None:
        return None
    try:
        config = await dashboard.async_load(False)
    except HomeAssistantError:
        return None
    return config if isinstance(config, dict) else None
