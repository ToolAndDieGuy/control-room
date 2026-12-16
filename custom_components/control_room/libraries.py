"""Card libraries: folders of ES modules that define dashboard cards, each with a library.json manifest.

Built-in libraries ship inside the integration (frontend/libraries/); the person's own live in
/config/control_room/libraries/<folder>/ and survive updates. Each library declares the coordinator actions its cards
may request (`permissions`) and the events they may hear (`listens`); the runtime registers the library with exactly
those, so a card can never reach anything its manifest doesn't show.

library.json:
    {
      "id": "my-cards",                    lowercase letters, digits and dashes
      "name": "My cards",
      "version": "1.0.0",
      "description": "...", "author": "...", "homepage": "...",
      "entry": "index.js",                 the module the loader imports
      "cards": [{"type": "my-hello-card", "name": "Hello", "description": "..."}],
      "permissions": ["ha.subscribeTemplate", "notify.toast"],
      "listens": ["maintenance.report"],
      "requires_packs": [{"id": "mushroom", "min_version": "4.0.0"}],
      "enabled": true                      the default before it's switched on or off in the Center
    }
"""

from __future__ import annotations

from dataclasses import dataclass, field
import hashlib
import json
import logging
from pathlib import Path
from typing import Any

from homeassistant.core import HomeAssistant
import voluptuous as vol

from .const import LIB_URL, LIBRARIES_DIR, USER_DIR
from .frontend_server import FrontendServer
from .store import ControlRoomStore

_LOGGER = logging.getLogger(__name__)

MANIFEST = "library.json"
ALLOWED_SUFFIXES = frozenset(
    {".js", ".mjs", ".css", ".json", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".woff", ".woff2", ".map", ".txt", ".md"}
)
MAX_FILES = 500
MAX_BYTES = 20 * 1024 * 1024
ACTION_PATTERN = r"^[a-z][a-zA-Z0-9]*(\.[a-zA-Z0-9]+)*\.(\*|[a-zA-Z0-9]+)$"
README = """Control Room card libraries
===========================

Each folder here is one card library: a library.json manifest and the ES modules it names.
Start from examples/library-template in the Control Room repository. Then, in the Control Room
Center, open "Cards & packs", press "Rescan libraries", switch the library on and refresh the browser.
Cards are then used on any dashboard as  type: custom:<card type>.
"""

MANIFEST_SCHEMA = vol.Schema(
    {
        vol.Required("id"): vol.All(str, vol.Match(r"^[a-z0-9][a-z0-9-]{1,39}$")),
        vol.Required("name"): vol.All(str, vol.Length(min=1, max=80)),
        vol.Optional("version", default="0.0.0"): vol.All(str, vol.Length(max=40)),
        vol.Optional("description", default=""): vol.All(str, vol.Length(max=500)),
        vol.Optional("author", default=""): vol.All(str, vol.Length(max=80)),
        vol.Optional("homepage", default=""): vol.All(str, vol.Length(max=300)),
        vol.Optional("entry", default="index.js"): vol.All(str, vol.Match(r"^[A-Za-z0-9_./-]+\.m?js$")),
        vol.Optional("cards", default=list): [
            vol.Schema(
                {
                    vol.Required("type"): vol.All(str, vol.Match(r"^[a-z][a-z0-9]*(-[a-z0-9]+)+$")),
                    vol.Optional("name", default=""): vol.All(str, vol.Length(max=80)),
                    vol.Optional("description", default=""): vol.All(str, vol.Length(max=300)),
                },
                extra=vol.ALLOW_EXTRA,
            )
        ],
        vol.Optional("permissions", default=list): [vol.All(str, vol.Match(ACTION_PATTERN))],
        vol.Optional("listens", default=list): [vol.All(str, vol.Match(ACTION_PATTERN))],
        vol.Optional("requires_packs", default=list): [
            vol.Schema({vol.Required("id"): str, vol.Optional("min_version"): str}, extra=vol.ALLOW_EXTRA)
        ],
        vol.Optional("enabled", default=True): bool,
    },
    extra=vol.ALLOW_EXTRA,
)


@dataclass
class Library:
    """One card library as found on disk."""

    id: str
    folder: str
    source: str  # "builtin" | "user"
    root: Path
    name: str = ""
    version: str = ""
    description: str = ""
    author: str = ""
    homepage: str = ""
    entry: str = "index.js"
    cards: list[dict[str, Any]] = field(default_factory=list)
    permissions: list[str] = field(default_factory=list)
    listens: list[str] = field(default_factory=list)
    requires_packs: list[dict[str, Any]] = field(default_factory=list)
    enabled_default: bool = True
    files: dict[str, Path] = field(default_factory=dict)
    digest: str = ""
    error: str | None = None


def _index(folder: Path) -> tuple[dict[str, Path], str]:
    """The servable files of a folder (inside it, allowed types, within limits) and their content digest."""
    root = folder.resolve()
    files: dict[str, Path] = {}
    total = 0
    digest = hashlib.sha256()
    for path in sorted(folder.rglob("*")):
        if not path.is_file() or path.suffix.lower() not in ALLOWED_SUFFIXES:
            continue
        if any(part.startswith(".") for part in path.relative_to(folder).parts):
            continue
        real = path.resolve()
        if not real.is_relative_to(root):
            continue  # a link pointing out of the library is never served
        rel = path.relative_to(folder).as_posix()
        body = real.read_bytes()
        total += len(body)
        if len(files) >= MAX_FILES or total > MAX_BYTES:
            raise ValueError(f"more than {MAX_FILES} files or {MAX_BYTES // (1024 * 1024)} MB")
        files[rel] = real
        digest.update(rel.encode() + b"\0" + body + b"\0")
    return files, digest.hexdigest()[:10]


def read_library(folder: Path, source: str) -> Library:
    """A library from its folder; problems are kept in `error` (and shown in the Center) rather than raised."""
    lib = Library(id=folder.name.lower(), folder=folder.name, source=source, root=folder)
    try:
        raw = json.loads((folder / MANIFEST).read_text(encoding="utf-8"))
        manifest = MANIFEST_SCHEMA(raw)
    except FileNotFoundError:
        lib.error = f"no {MANIFEST}"
        return lib
    except (ValueError, vol.Invalid) as err:
        lib.error = f"{MANIFEST}: {err}"
        return lib
    lib.id = manifest["id"]
    for key in ("name", "version", "description", "author", "homepage", "entry", "cards", "permissions", "listens", "requires_packs"):
        setattr(lib, key, manifest[key])
    lib.enabled_default = manifest["enabled"]
    if any(p.startswith("system.") for p in lib.permissions):
        lib.error = "permissions: libraries can't use system actions"
        return lib
    try:
        lib.files, lib.digest = _index(folder)
    except (OSError, ValueError) as err:
        lib.error = f"files: {err}"
        return lib
    if lib.entry not in lib.files:
        lib.error = f"entry {lib.entry} not found"
    return lib


def _scan(root: Path, source: str) -> list[Library]:
    if not root.is_dir():
        return []
    return [read_library(folder, source) for folder in sorted(root.iterdir()) if folder.is_dir() and not folder.name.startswith((".", "_"))]


class LibraryRegistry:
    """The card libraries found in this run (built-in ones first; a user library can't take a built-in id)."""

    def __init__(self, hass: HomeAssistant, server: FrontendServer, store: ControlRoomStore) -> None:
        self.hass = hass
        self.server = server
        self.store = store
        self.libraries: dict[str, Library] = {}
        self.user_root = Path(hass.config.path(USER_DIR, LIBRARIES_DIR))

    async def async_scan(self) -> None:
        """Read every library folder again (built-in from this run's frontend copy, then the person's own)."""

        def _read() -> tuple[list[Library], list[Library]]:
            self.user_root.mkdir(parents=True, exist_ok=True)
            readme = self.user_root / "README.txt"
            if not readme.exists():
                readme.write_text(README, encoding="utf-8")
            return _scan(self.server.root / "libraries", "builtin"), _scan(self.user_root, "user")

        builtin, user = await self.hass.async_add_executor_job(_read)
        found: dict[str, Library] = {}
        for lib in [*builtin, *user]:
            if lib.id in found:
                lib.error = lib.error or f"id {lib.id!r} is already used by {found[lib.id].source} library {found[lib.id].folder!r}"
                found[f"{lib.id}@{lib.source}/{lib.folder}"] = lib
                continue
            found[lib.id] = lib
        for lib in found.values():
            if lib.error:
                _LOGGER.warning("Card library %s (%s) can't be loaded: %s", lib.folder, lib.source, lib.error)
        self.libraries = found

    def is_enabled(self, lib: Library) -> bool:
        """Switched on in the Center (or on by default) and without problems."""
        if lib.error:
            return False
        return bool((self.store.settings.get("libraries") or {}).get(lib.id, lib.enabled_default))

    def enabled(self) -> list[Library]:
        """The libraries the loader imports."""
        return [lib for lib in self.libraries.values() if self.is_enabled(lib)]

    def url(self, lib: Library) -> str:
        """Where the library's entry module is served."""
        if lib.source == "builtin":
            return f"{self.server.base}/libraries/{lib.folder}/{lib.entry}"
        return f"{LIB_URL}/{lib.id}/{lib.digest}/{lib.entry}"

    def loader_entry(self, lib: Library) -> dict[str, Any]:
        """What the loader needs to import and register a library."""
        return {
            "id": lib.id,
            "name": lib.name,
            "version": lib.version,
            "source": lib.source,
            "url": self.url(lib),
            "permissions": list(lib.permissions),
            "listens": list(lib.listens),
            "cards": [card["type"] for card in lib.cards],
        }

    def as_dict(self, lib: Library) -> dict[str, Any]:
        """A library as the Center lists it."""
        return {
            "id": lib.id,
            "folder": lib.folder,
            "source": lib.source,
            "name": lib.name or lib.folder,
            "version": lib.version,
            "description": lib.description,
            "author": lib.author,
            "homepage": lib.homepage,
            "entry": lib.entry,
            "cards": lib.cards,
            "permissions": lib.permissions,
            "listens": lib.listens,
            "requires_packs": lib.requires_packs,
            "enabled": self.is_enabled(lib),
            "enabled_default": lib.enabled_default,
            "error": lib.error,
            "files": len(lib.files),
            "url": self.url(lib) if not lib.error else None,
            "path": str(lib.root) if lib.source == "user" else None,
        }

    def file_for(self, lib_id: str, rel: str) -> tuple[Library, Path] | None:
        """A file of a library kept in /config, only if it was indexed when the library was scanned."""
        lib = self.libraries.get(lib_id)
        if lib is None or lib.source != "user" or lib.error:
            return None
        path = lib.files.get(rel)
        return (lib, path) if path is not None else None
