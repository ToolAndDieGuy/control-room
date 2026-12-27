"""Test speakers and TVs."""

from __future__ import annotations

from homeassistant.components.media_player import MediaPlayerEntity, MediaPlayerEntityFeature, MediaPlayerState

from .base import TestEntity, setup


class TestPlayer(TestEntity, MediaPlayerEntity):
    """Playing, idle or off."""

    _attr_supported_features = (
        MediaPlayerEntityFeature.TURN_ON | MediaPlayerEntityFeature.TURN_OFF | MediaPlayerEntityFeature.STOP | MediaPlayerEntityFeature.VOLUME_SET
    )

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_state = MediaPlayerState(item.get("state", "off")) if item.get("state") != "unavailable" else None
        attrs = item.get("attrs", {})
        self._attr_media_title = attrs.get("title")
        self._attr_media_content_id = attrs.get("content_id")
        self._attr_volume_level = attrs.get("volume", 0.3)

    async def async_turn_on(self) -> None:
        await self.settle(lambda: setattr(self, "_attr_state", MediaPlayerState.ON))

    async def async_turn_off(self) -> None:
        await self.settle(lambda: setattr(self, "_attr_state", MediaPlayerState.OFF))

    async def async_media_stop(self) -> None:
        await self.settle(lambda: setattr(self, "_attr_state", MediaPlayerState.IDLE))

    async def async_set_volume_level(self, volume: float) -> None:
        await self.settle(lambda: setattr(self, "_attr_volume_level", volume))


async_setup_entry = setup("media_player", TestPlayer)
