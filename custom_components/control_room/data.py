"""What a loaded Control Room keeps in memory (its own module so every part can reach it without import cycles)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import TYPE_CHECKING

from homeassistant.util.hass_dict import HassKey

from .const import DOMAIN

if TYPE_CHECKING:
    from .backups import Backups
    from .frontend_server import FrontendServer
    from .home import HomeMemory, Later
    from .libraries import LibraryRegistry
    from .maintenance import MaintenanceEngine
    from .store import ControlRoomStore


@dataclass
class ControlRoomData:
    """The loaded integration: one per Home Assistant (single config entry)."""

    entry_id: str
    version: str
    store: ControlRoomStore
    server: FrontendServer
    libraries: LibraryRegistry
    backups: Backups
    engine: MaintenanceEngine
    home: HomeMemory
    later: Later


DATA_KEY: HassKey[ControlRoomData] = HassKey(DOMAIN)
# digests of the frontend served this run (a static route can't be removed, so each is registered once)
SERVED_KEY: HassKey[set[str]] = HassKey(f"{DOMAIN}_served")
VIEWS_KEY: HassKey[bool] = HassKey(f"{DOMAIN}_views")
