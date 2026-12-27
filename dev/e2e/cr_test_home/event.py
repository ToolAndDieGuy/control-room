"""Test events."""

from __future__ import annotations

from homeassistant.components.event import EventEntity

from .base import TestEntity, setup


class TestEvent(TestEntity, EventEntity):
    """Never fired."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_event_types = item.get("options", ["press"])


async_setup_entry = setup("event", TestEvent)
