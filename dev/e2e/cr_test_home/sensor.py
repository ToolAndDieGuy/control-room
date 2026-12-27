"""Test sensors."""

from __future__ import annotations

from datetime import timedelta

from homeassistant.components.sensor import SensorEntity
from homeassistant.util import dt as dt_util

from .base import TestEntity, setup


class TestSensor(TestEntity, SensorEntity):
    """A number, a word or a time (`"state": {"in_hours": 5}`)."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_native_unit_of_measurement = item.get("unit")
        self._attr_state_class = item.get("state_class", "measurement" if item.get("unit") else None)
        self._attr_suggested_display_precision = item.get("decimals")
        self._attr_extra_state_attributes = item.get("attrs", {})
        self._attr_options = item.get("options")
        state = item.get("state")
        if isinstance(state, dict):
            state = dt_util.utcnow() + timedelta(hours=state["in_hours"])
        self._attr_native_value = None if state in ("unknown", "unavailable") else state


async_setup_entry = setup("sensor", TestSensor)
