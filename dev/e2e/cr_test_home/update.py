"""Test updates."""

from __future__ import annotations

from homeassistant.components.update import UpdateEntity, UpdateEntityFeature

from .base import TestEntity, setup


class TestUpdate(TestEntity, UpdateEntity):
    """Installs in three seconds."""

    _attr_supported_features = UpdateEntityFeature.INSTALL | UpdateEntityFeature.BACKUP | UpdateEntityFeature.PROGRESS

    def __init__(self, item) -> None:
        super().__init__(item)
        attrs = item.get("attrs", {})
        self._attr_installed_version = attrs.get("installed", "1.0")
        self._attr_latest_version = attrs.get("latest", "1.0")
        self._attr_title = item["name"]
        self._attr_release_url = "https://example.com"
        self._attr_in_progress = False

    async def async_install(self, version, backup, **kwargs) -> None:
        self._attr_in_progress = True
        self.async_write_ha_state()

        def change() -> None:
            self._attr_installed_version = self._attr_latest_version
            self._attr_in_progress = False

        await self.settle(change, 3)


async_setup_entry = setup("update", TestUpdate)
