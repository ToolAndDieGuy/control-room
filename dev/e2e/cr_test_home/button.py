"""Test buttons."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity

from .base import DOMAIN, TestEntity, setup


class TestButton(TestEntity, ButtonEntity):
    """Remembers being pressed."""

    async def async_press(self) -> None:
        self.hass.data[DOMAIN]["calls"].append({"pressed": self.entity_id})


async_setup_entry = setup("button", TestButton)
