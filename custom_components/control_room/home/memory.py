"""The home's memory: one small store the cards share, so every phone and screen shows the same.

- quiet: alarms someone quieted on the dashboard. `until` is when that ends, or None for "until it clears" (the cards
  compare the alarm's own start with `at`: one that came back since isn't quiet any more). It changes what the cards
  show, never what Home Assistant does: alerts still go out.
- journal: the operator log. Notes people write, jobs logged as done, and timed actions that didn't happen.
- later: timed actions still to come (later.py runs them).
"""

from __future__ import annotations

from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Any

from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util
from homeassistant.util.ulid import ulid_now

from ..const import JOURNAL_KEEP, JOURNAL_SEND, QUIET_FORGET, QUIET_KEEP, SIGNAL_HOME, STORE_HOME

HOME_VERSION = 1
SAVE_DELAY = 1.0


def _when(value: Any) -> datetime | None:
    return dt_util.parse_datetime(value) if isinstance(value, str) else None


class HomeMemory:
    """Loaded once, sent whole to every card that listens, written shortly after each change."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._store: Store[dict[str, Any]] = Store(hass, HOME_VERSION, STORE_HOME)
        self.quiet: dict[str, dict[str, Any]] = {}
        self.journal: list[dict[str, Any]] = []
        self.later: list[dict[str, Any]] = []

    async def async_load(self) -> None:
        """Read the store, keeping only what is sound."""
        raw = await self._store.async_load() or {}
        quiet = raw.get("quiet")
        self.quiet = {k: v for k, v in quiet.items() if isinstance(v, dict) and _when(v.get("at"))} if isinstance(quiet, dict) else {}
        self.journal = [e for e in raw.get("journal") or [] if isinstance(e, dict) and e.get("id") and _when(e.get("at"))][-JOURNAL_KEEP:]
        self.later = [e for e in raw.get("later") or [] if isinstance(e, dict) and e.get("id") and _when(e.get("at")) and e.get("action")]
        self._forget()

    def _data(self) -> dict[str, Any]:
        return {"quiet": self.quiet, "journal": self.journal, "later": self.later}

    def snapshot(self) -> dict[str, Any]:
        """What the cards get: the quiet list, the newest log entries and the timed actions, soonest first."""
        return {
            "quiet": list(self.quiet.values()),
            "journal": self.journal[-JOURNAL_SEND:],
            "later": [{k: v for k, v in item.items() if k != "user_id"} for item in sorted(self.later, key=lambda item: item["at"])],
        }

    @callback
    def changed(self) -> None:
        """Save soon and tell every card."""
        self._store.async_delay_save(self._data, SAVE_DELAY)
        async_dispatcher_send(self.hass, SIGNAL_HOME)

    async def async_flush(self) -> None:
        """Write now (the integration is unloading)."""
        await self._store.async_save(self._data())

    # quieted alarms -------------------------------------------------------------------------------------------------

    def _forget(self) -> None:
        now = dt_util.utcnow()
        for key, item in list(self.quiet.items()):
            until, at = _when(item.get("until")), _when(item.get("at"))
            if (until and until <= now) or (not until and at and at < now - timedelta(days=QUIET_FORGET)):
                del self.quiet[key]

    @callback
    def set_quiet(self, key: str, name: str, until: datetime | None, by: str) -> dict[str, Any]:
        """Quiet one alarm until a time, or until it clears."""
        self._forget()
        if key not in self.quiet and len(self.quiet) >= QUIET_KEEP:
            del self.quiet[min(self.quiet, key=lambda k: self.quiet[k]["at"])]
        item = {
            "key": key,
            "name": name,
            "at": dt_util.utcnow().isoformat(),
            "until": dt_util.as_utc(until).isoformat() if until else None,
            "by": by,
        }
        self.quiet[key] = item
        self.changed()
        return item

    @callback
    def clear_quiet(self, key: str) -> bool:
        """Show it again."""
        if self.quiet.pop(key, None) is None:
            return False
        self.changed()
        return True

    # the operator log -----------------------------------------------------------------------------------------------

    @callback
    def log(self, text: str, *, kind: str = "note", about: str | None = None, by: str = "", user_id: str | None = None) -> dict[str, Any]:
        """Add an entry (the oldest go once there are more than JOURNAL_KEEP)."""
        entry = {
            "id": ulid_now(),
            "at": dt_util.utcnow().isoformat(),
            "text": text,
            "kind": kind,
            "about": about,
            "by": by,
            "user_id": user_id,
        }
        self.journal = [*self.journal, entry][-JOURNAL_KEEP:]
        self.changed()
        return entry

    @callback
    def remove_entry(self, entry_id: str, allowed: Callable[[dict[str, Any]], bool]) -> bool | None:
        """Take an entry off the log: True done, False not theirs to remove, None no such entry."""
        entry = next((e for e in self.journal if e["id"] == entry_id), None)
        if entry is None:
            return None
        if not allowed(entry):
            return False
        self.journal = [e for e in self.journal if e["id"] != entry_id]
        self.changed()
        return True
