"""Test locks."""

from __future__ import annotations

from homeassistant.components.lock import LockEntity

from .base import TestEntity, setup


class TestLock(TestEntity, LockEntity):
    """Takes a second; one that `jams` never gets there."""

    def __init__(self, item) -> None:
        super().__init__(item)
        self._attr_is_locked = item.get("state") != "unlocked"
        self._attr_is_jammed = item.get("state") == "jammed"

    async def _go(self, locked: bool) -> None:
        if self.deaf:
            return
        setattr(self, "_attr_is_locking" if locked else "_attr_is_unlocking", True)
        self.async_write_ha_state()

        def change() -> None:
            self._attr_is_locking = self._attr_is_unlocking = False
            if self.quirk == "jams" and locked:
                self._attr_is_jammed = True
            else:
                self._attr_is_locked = locked
                self._attr_is_jammed = False

        await self.settle(change, 1.2)

    async def async_lock(self, **kwargs) -> None:
        await self._go(True)

    async def async_unlock(self, **kwargs) -> None:
        await self._go(False)


async_setup_entry = setup("lock", TestLock)
