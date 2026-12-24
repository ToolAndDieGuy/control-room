"""Dashboard backups: the dashboard's config as it was before every change the Center makes (and on request).

Kept as JSON files in /config/control_room/backups/ (so they're inside Home Assistant's own backups), the newest
`backup_keep` per dashboard. A backup's id is its file name without `.json`: `<dashboard>__<UTC time>__<reason>`.
Restoring is done by the Center: it reads a backup and saves it through Home Assistant's own dashboard API, after
backing up what's there now, so a restore can itself be undone.
"""

from __future__ import annotations

from datetime import UTC, datetime
import json
from pathlib import Path
import re
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.exceptions import HomeAssistantError
from homeassistant.util.file import write_utf8_file

from .const import BACKUPS_DIR, USER_DIR
from .store import ControlRoomStore

BACKUP_ID = re.compile(r"^(?P<dash>[a-z0-9_-]{1,100})__(?P<ts>\d{8}T\d{9}Z)__(?P<reason>[a-z0-9-]{0,48})$")
FORMAT = 1


def _slug(text: str, limit: int) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:limit].strip("-")


def _dash_slug(url_path: str | None) -> str:
    return re.sub(r"[^a-z0-9_-]+", "-", (url_path or "lovelace").lower())[:100] or "lovelace"


def _full_reason(path: Path) -> str | None:
    """The reason as it was written (the file name only has a short form); it's in the file's first lines."""
    try:
        with path.open(encoding="utf-8") as file:
            for line in (file.readline(1000) for _ in range(6)):
                if line.startswith(' "reason": '):
                    return str(json.loads(line.strip().removeprefix('"reason": ').removesuffix(",")))
    except (OSError, ValueError):
        pass
    return None


def _meta(path: Path) -> dict[str, Any] | None:
    m = BACKUP_ID.match(path.stem)
    if not m:
        return None
    ts = m.group("ts")
    created = datetime.strptime(ts[:15], "%Y%m%dT%H%M%S").replace(tzinfo=UTC)
    try:
        size = path.stat().st_size
    except OSError:
        return None
    return {
        "id": path.stem,
        "dashboard": m.group("dash"),
        "created_at": created.replace(microsecond=int(ts[15:18]) * 1000).isoformat(),
        "reason": _full_reason(path) or m.group("reason").replace("-", " "),
        "size": size,
    }


class Backups:
    """Dashboard backups on disk; every file operation runs in the executor."""

    def __init__(self, hass: HomeAssistant, store: ControlRoomStore) -> None:
        self.hass = hass
        self.store = store
        self.dir = Path(hass.config.path(USER_DIR, BACKUPS_DIR))

    def _path(self, backup_id: str) -> Path:
        if not BACKUP_ID.match(backup_id):
            raise HomeAssistantError(f"Not a backup id: {backup_id!r}")
        return self.dir / f"{backup_id}.json"

    async def async_create(self, url_path: str | None, config: dict[str, Any], reason: str) -> dict[str, Any]:
        """Write a backup of a dashboard config, then keep only the newest ones of that dashboard."""
        keep = int(self.store.settings.get("backup_keep", 30))
        dash = _dash_slug(url_path)
        body = json.dumps(
            {
                "control_room_backup": FORMAT,
                "dashboard": url_path or "lovelace",
                "created_at": datetime.now(UTC).isoformat(),
                "reason": reason[:200],
                "config": config,
            },
            indent=1,
            ensure_ascii=False,
            default=str,
        )

        def _write() -> dict[str, Any]:
            self.dir.mkdir(parents=True, exist_ok=True)
            now = datetime.now(UTC)
            while True:
                ts = now.strftime("%Y%m%dT%H%M%S") + f"{now.microsecond // 1000:03d}Z"
                path = self.dir / f"{dash}__{ts}__{_slug(reason, 48)}.json"
                if not path.exists():
                    break
                now = now.replace(microsecond=min(now.microsecond + 1000, 999999))
            write_utf8_file(str(path), body)
            mine = sorted((p for p in self.dir.glob(f"{dash}__*.json") if BACKUP_ID.match(p.stem)), reverse=True)
            for old in mine[keep:]:
                old.unlink(missing_ok=True)
            meta = _meta(path)
            assert meta is not None
            return meta

        return await self.hass.async_add_executor_job(_write)

    async def async_list(self, url_path: str | None = None) -> list[dict[str, Any]]:
        """Backups, newest first (of one dashboard, or all)."""
        dash = _dash_slug(url_path) if url_path else None

        def _list() -> list[dict[str, Any]]:
            if not self.dir.is_dir():
                return []
            pattern = f"{dash}__*.json" if dash else "*.json"
            metas = [meta for p in self.dir.glob(pattern) if (meta := _meta(p)) is not None]
            return sorted(metas, key=lambda m: m["created_at"], reverse=True)

        return await self.hass.async_add_executor_job(_list)

    async def async_get(self, backup_id: str) -> dict[str, Any]:
        """A backup: its details and the config it holds."""
        path = self._path(backup_id)

        def _read() -> dict[str, Any]:
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except FileNotFoundError as err:
                raise HomeAssistantError(f"No backup {backup_id}") from err
            except (OSError, ValueError) as err:
                raise HomeAssistantError(f"Backup {backup_id} can't be read: {err}") from err
            if not isinstance(data, dict) or not isinstance(data.get("config"), dict):
                raise HomeAssistantError(f"Backup {backup_id} holds no dashboard config")
            meta = _meta(path) or {"id": backup_id}
            return {**meta, "reason": data.get("reason", meta.get("reason")), "config": data["config"]}

        return await self.hass.async_add_executor_job(_read)

    async def async_delete(self, backup_id: str) -> None:
        """Delete one backup."""
        path = self._path(backup_id)
        await self.hass.async_add_executor_job(lambda: path.unlink(missing_ok=True))
