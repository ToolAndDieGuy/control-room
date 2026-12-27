"""Later: one action at a set time ("turn off the porch light at 11:30"), run by Home Assistant itself.

The list is kept, so it survives a restart and needs no page left open. Each action runs with the rights of the person
who asked for it, exactly as if they had pressed the button then. What was asked for is dropped when it has already
happened (`drop_when`: the light was switched off by hand before its time), so a timer never surprises anyone who has
since switched it back on. After a restart, a time that passed meanwhile is still honoured for actions marked
`catch_up` (turning off, locking, resuming) up to CATCH_UP_HOURS late; anything else is logged as missed.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import logging
from typing import Any

from homeassistant.const import ATTR_ENTITY_ID
from homeassistant.core import CALLBACK_TYPE, Context, Event, EventStateChangedData, HomeAssistant, callback
from homeassistant.helpers.event import async_track_point_in_utc_time, async_track_state_change_event
from homeassistant.helpers.start import async_at_started
from homeassistant.util import dt as dt_util
from homeassistant.util.ulid import ulid_now

from ..const import CATCH_UP_HOURS, LATER_DAYS, LATER_KEEP
from .memory import HomeMemory

_LOGGER = logging.getLogger(__name__)


class LaterError(Exception):
    """A timed action that can't be taken on."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class Later:
    """Runs the memory's timed actions."""

    def __init__(self, hass: HomeAssistant, memory: HomeMemory) -> None:
        self.hass = hass
        self.memory = memory
        self._timers: dict[str, list[CALLBACK_TYPE]] = {}
        self._start: CALLBACK_TYPE | None = None

    @callback
    def async_start(self) -> None:
        """Take up the kept list once Home Assistant has started (the integrations it needs are there then)."""

        @callback
        def _started(_hass: HomeAssistant) -> None:
            for item in list(self.memory.later):
                self._arm(item)

        self._start = async_at_started(self.hass, _started)

    @callback
    def async_stop(self) -> None:
        """Let go of every timer; the list stays kept."""
        if self._start is not None:
            self._start()
            self._start = None
        for timer_id in list(self._timers):
            self._disarm(timer_id)

    def _disarm(self, item_id: str) -> None:
        for cancel in self._timers.pop(item_id, []):
            cancel()

    @callback
    def add(
        self,
        *,
        at: datetime,
        action: str,
        target: dict[str, Any],
        data: dict[str, Any],
        name: str,
        by: str,
        user_id: str | None,
        drop_when: dict[str, str] | None = None,
        catch_up: bool = False,
    ) -> dict[str, Any]:
        """Take one on. The same action on the same entities replaces the one already waiting."""
        now = dt_util.utcnow()
        at = dt_util.as_utc(at)
        if at < now - timedelta(seconds=30):
            raise LaterError("in_the_past", "That time has already passed")
        if at > now + timedelta(days=LATER_DAYS):
            raise LaterError("too_far", f"That's more than {LATER_DAYS} days away")
        domain, _, service = action.partition(".")
        if not self.hass.services.has_service(domain, service):
            raise LaterError("not_found", f"Home Assistant has no action {action}")
        same = [i for i in self.memory.later if i["action"] == action and i["target"] == target]
        if len(self.memory.later) - len(same) >= LATER_KEEP:
            raise LaterError("too_many", f"There are already {LATER_KEEP} timed actions waiting")
        for old in same:
            self._remove(old)
        item = {
            "id": ulid_now(),
            "at": at.isoformat(),
            "action": action,
            "target": target,
            "data": data,
            "name": name,
            "by": by,
            "user_id": user_id,
            "created": now.isoformat(),
            "drop_when": drop_when,
            "catch_up": catch_up,
        }
        self.memory.later.append(item)
        self._arm(item)
        self.memory.changed()
        return {k: v for k, v in item.items() if k != "user_id"}

    @callback
    def cancel(self, item_id: str) -> bool:
        """Take it off the list."""
        item = next((i for i in self.memory.later if i["id"] == item_id), None)
        if item is None:
            return False
        self._remove(item)
        self.memory.changed()
        return True

    def _remove(self, item: dict[str, Any]) -> None:
        self._disarm(item["id"])
        self.memory.later = [i for i in self.memory.later if i["id"] != item["id"]]

    @callback
    def _arm(self, item: dict[str, Any]) -> None:
        at = dt_util.parse_datetime(item["at"])
        now = dt_util.utcnow()
        if at is None:
            self._remove(item)
            return
        if at < now - timedelta(minutes=1) and not (item.get("catch_up") and at > now - timedelta(hours=CATCH_UP_HOURS)):
            self._remove(item)
            self.memory.log(f"{item['name']}: missed, Home Assistant was off at the time", kind="missed", by=item.get("by", ""))
            return

        @callback
        def _due(_now: datetime) -> None:
            self.hass.async_create_task(self._run(item), f"control_room later {item['action']}")

        timers = [async_track_point_in_utc_time(self.hass, _due, max(at, now + timedelta(milliseconds=50)))]
        drop = item.get("drop_when")
        if isinstance(drop, dict) and drop.get(ATTR_ENTITY_ID) and drop.get("state"):

            @callback
            def _changed(event: Event[EventStateChangedData]) -> None:
                new = event.data["new_state"]
                if new is not None and new.state == drop["state"]:
                    self._remove(item)
                    self.memory.changed()

            timers.append(async_track_state_change_event(self.hass, [drop[ATTR_ENTITY_ID]], _changed))
        self._timers[item["id"]] = timers

    async def _run(self, item: dict[str, Any]) -> None:
        self._remove(item)
        self.memory.changed()
        domain, _, service = item["action"].partition(".")
        try:
            await self.hass.services.async_call(
                domain,
                service,
                dict(item.get("data") or {}),
                blocking=True,
                context=Context(user_id=item.get("user_id")),
                target=item.get("target") or None,
            )
        except Exception as err:  # whatever the action raised, it's logged where the person will see it
            _LOGGER.warning("Timed action %s (%s) failed: %s", item["name"], item["action"], err)
            self.memory.log(f"{item['name']}: didn't work ({err})", kind="missed", by=item.get("by", ""))
