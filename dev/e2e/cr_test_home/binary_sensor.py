"""Test binary sensors."""

from __future__ import annotations

from homeassistant.components.binary_sensor import BinarySensorEntity

from .base import TestEntity, setup


class TestBinarySensor(TestEntity, BinarySensorEntity):
    """On or off."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_is_on = item.get("state") == "on"
        self._attr_extra_state_attributes = item.get("attrs", {})


async_setup_entry = setup("binary_sensor", TestBinarySensor)
