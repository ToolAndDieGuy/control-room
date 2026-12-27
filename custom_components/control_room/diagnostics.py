"""Diagnostics download: versions, settings and counts only (no entity ids, names or dashboard content)."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .data import DATA_KEY


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    """What helps with a bug report without showing the home."""
    data = hass.data.get(DATA_KEY)
    if data is None:
        return {"loaded": False}
    report = data.engine.report or {}
    templates = report.get("templates") or {}
    baseline = report.get("baseline")
    settings = data.store.settings
    return {
        "loaded": True,
        "version": data.version,
        "digest": data.server.digest,
        "settings": {
            "slow_template_ms": settings.get("slow_template_ms"),
            "backup_keep": settings.get("backup_keep"),
            "auto_scan": settings.get("auto_scan"),
            "exclude_paths": len(settings.get("exclude_paths") or ()),
            "parked_label_set": bool(settings.get("parked_label")),
        },
        "libraries": [
            {"id": lib.id, "source": lib.source, "version": lib.version, "enabled": data.libraries.is_enabled(lib), "error": lib.error}
            for lib in data.libraries.libraries.values()
        ],
        "home": {"quiet": len(data.home.quiet), "journal": len(data.home.journal), "later": len(data.home.later)},
        "report": {
            "status": report.get("status"),
            "counts": report.get("counts"),
            "structure": report.get("structure"),
            "templates": {k: templates.get(k) for k in ("total", "rendered", "warnings", "partial", "duration_ms")},
            "baseline": {k: baseline.get(k) for k in ("refs", "devices", "parked", "source")} if baseline else None,
        },
    }
