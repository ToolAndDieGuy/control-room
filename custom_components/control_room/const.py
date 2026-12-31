"""Constants for Control Room."""

from __future__ import annotations

from typing import Final

DOMAIN: Final = "control_room"
NAME: Final = "Control Room"

# The sidebar page (admins only). Not "control-room": that is the dashboard it manages.
PANEL_URL: Final = "control-room-center"
PANEL_TITLE: Final = "Control Room Center"
PANEL_ICON: Final = "mdi:view-dashboard-edit"
WEBCOMPONENT: Final = "control-room-panel"

# Every frontend file is served under a content hash, so browsers may cache them for good and an update never mixes
# old and new modules: /control_room_static/v/<digest>/...
STATIC_V_URL: Final = "/control_room_static/v"
# Small generated modules, never cached: the loader every frontend page runs, and the stable SDK address card
# libraries import (it re-exports the current versioned SDK). The loader lives under /api/ because Home Assistant's
# service worker hands out every other same-origin file from its cache first (stale-while-revalidate), which would run
# the previous loader once after each update; /api/ it always fetches from the network. The old address still works.
LOADER_URL: Final = "/api/control_room/loader.js"
LEGACY_LOADER_URL: Final = "/control_room/loader.js"
SDK_URL: Final = "/control_room/sdk.js"
# How many earlier versions of the frontend files stay served: a page that got a cached SDK (or loader) from the
# service worker once after an update still gets earlier files only, never a mix.
KEEP_PREVIOUS_FRONTENDS: Final = 2
# Files of the card libraries kept in /config/control_room/libraries/: /control_room/lib/<id>/<digest>/<path>
LIB_URL: Final = "/control_room/lib"
# The person's own files for their cards, only for who is logged in: /api/control_room/private/<path>
PRIVATE_URL: Final = "/api/control_room/private"

PANEL_FILE: Final = "panel/control-room-panel.js"
RUNTIME_FILE: Final = "core/runtime.js"
SDK_FILE: Final = "sdk/index.js"

CONF_DASHBOARD: Final = "dashboard"
DEFAULT_DASHBOARD: Final = "control-room"

# /config/control_room/: the person's own files (card libraries, dashboard backups, private files). In Home Assistant's backups.
USER_DIR: Final = "control_room"
LIBRARIES_DIR: Final = "libraries"
BACKUPS_DIR: Final = "backups"
PRIVATE_DIR: Final = "private"

STORE_SETTINGS: Final = f"{DOMAIN}.settings"
STORE_MAINTENANCE: Final = f"{DOMAIN}.maintenance"
STORE_HOME: Final = f"{DOMAIN}.home"

SIGNAL_REPORT: Final = f"{DOMAIN}_report"
SIGNAL_SETTINGS: Final = f"{DOMAIN}_settings"
SIGNAL_HOME: Final = f"{DOMAIN}_home"

# Maintenance timing
SCAN_COOLDOWN: Final = 10.0  # seconds: registry changes come in bursts
STARTUP_DELAY: Final = 60.0  # seconds after Home Assistant has started, so integrations have loaded their entities
LOAD_SAMPLE: Final = 20.0  # seconds of listening to how often the entities a template names change
LOAD_LIMIT: Final = 0.25  # the share of Home Assistant's time one template may take before it's reported
TEMPLATE_BUDGET: Final = 30.0  # seconds of rendering per template check, at most
HISTORY_KEEP: Final = 30

PARKED_STATES: Final = ("unavailable", "unknown")

# What the cards remember for the home
JOURNAL_KEEP: Final = 1000  # log entries kept
JOURNAL_SEND: Final = 300  # the newest of them, sent to the cards
QUIET_KEEP: Final = 200
QUIET_FORGET: Final = 60  # days an alarm quieted "until it clears" is remembered
LATER_KEEP: Final = 100  # timed actions waiting at once
LATER_DAYS: Final = 31  # how far ahead one may be
CATCH_UP_HOURS: Final = 12  # how late one may still run after a restart
