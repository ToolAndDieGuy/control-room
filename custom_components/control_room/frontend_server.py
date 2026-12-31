"""Serving the frontend: the versioned files, the loader every page runs, the SDK address and card library files.

- `/control_room_static/v/<digest>/...`: every file under frontend/, served from a copy in Home Assistant's cache folder
  under the first ten hex digits of their combined SHA-256. Relative imports resolve under the same prefix, so a
  browser may cache the files for good, and a page asking for an earlier digest (before the restart, or once after it
  from the service worker's cache) gets earlier files only, never a mix: the copies of the last
  KEEP_PREVIOUS_FRONTENDS versions stay served.
- `/api/control_room/loader.js` (also at `/control_room/loader.js`): generated on every request and never cached.
  Added to every frontend page (`add_extra_js_url`), it starts the runtime and loads the enabled card libraries.
  Enabling a library or updating the integration only needs a browser refresh. It's under /api/ because Home
  Assistant's service worker fetches /api/ from the network and hands out every other same-origin file from its cache
  first. It names every file those need up front (`modulepreload`), so a browser asks for them at once instead of
  finding them one import after another, and each has a gzipped copy beside it: a phone's first load after an update
  is a fraction of the wait.
- `/control_room/sdk.js`: generated, never cached; re-exports the current SDK, so libraries import one stable address.
- `/control_room/lib/<id>/<digest>/<path>`: files of the libraries in /config/control_room/libraries/, served only
  from the index made when they were scanned (nothing else on disk can be reached through it).

These addresses need no login, like /local/: they serve code, never data. What the code may do is still decided by
the logged-in person's own Home Assistant rights.

- `/api/control_room/private/<path>`: pictures and data in /config/control_room/private/, for cards that show something
  of the home itself. This one does need a login (any user's), and hands out no code or pages.
"""

from __future__ import annotations

import gzip
import hashlib
import json
from pathlib import Path
import posixpath
import re
import shutil

from aiohttp import web
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS, HomeAssistantView

from .const import (
    DOMAIN,
    KEEP_PREVIOUS_FRONTENDS,
    LEGACY_LOADER_URL,
    LIB_URL,
    LOADER_URL,
    PANEL_URL,
    PRIVATE_DIR,
    PRIVATE_URL,
    RUNTIME_FILE,
    SDK_FILE,
    SDK_URL,
    STATIC_V_URL,
    USER_DIR,
)
from .data import DATA_KEY, SERVED_KEY, VIEWS_KEY, ControlRoomData

FRONTEND_DIR = Path(__file__).parent / "frontend"
IMMUTABLE = "public, max-age=31536000, immutable"
NO_STORE = "no-store"
PRIVATE_TYPES = {".json": "application/json", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg"}
DIGEST = re.compile(r"^[0-9a-f]{10}$")
ZIPPED = {".js", ".json", ".css"}  # a phone gets these gzipped (aiohttp serves the .gz beside a file by itself)
IMPORTED = re.compile(r"""^\s*(?:import|export)\b[^;'"]*['"](\.{1,2}/[^'"]+)['"]""", re.M)


def import_graph(files: dict[str, bytes]) -> dict[str, list[str]]:
    """What each module imports from the others."""
    return {
        rel: [
            found
            for target in IMPORTED.findall(body.decode())
            if (found := posixpath.normpath(posixpath.join(posixpath.dirname(rel), target))) in files
        ]
        for rel, body in files.items()
        if rel.endswith(".js")
    }


def needed(graph: dict[str, list[str]], entries: list[str]) -> list[str]:
    """Every file these modules load, themselves first."""
    out: dict[str, None] = {}
    queue = [entry for entry in entries if entry in graph]
    while queue:
        rel = queue.pop(0)
        if rel not in out:
            out[rel] = None
            queue += graph.get(rel, [])
    return list(out)


def _snapshot(cache: Path, keep: set[str]) -> tuple[str, Path, list[tuple[str, Path]], dict[str, list[str]]]:
    """Copy frontend/ into the cache folder under its content digest (whole or not at all).

    Returns the digest, its folder, the copies of the last KEEP_PREVIOUS_FRONTENDS other versions (newest first),
    which stay so pages still asking for them get whole earlier versions, and what each module imports. Older copies and
    leftovers are dropped; `keep` (the digests this run already serves) is never touched.
    """
    cache.mkdir(parents=True, exist_ok=True)
    digest_of = hashlib.sha256()
    files: dict[str, bytes] = {}
    for path in sorted(p for p in FRONTEND_DIR.rglob("*") if p.is_file() and "__pycache__" not in p.parts):
        rel = path.relative_to(FRONTEND_DIR).as_posix()
        files[rel] = path.read_bytes()
        digest_of.update(rel.encode() + b"\0" + files[rel] + b"\0")
    digest = digest_of.hexdigest()[:10]
    dest = cache / digest
    if not dest.is_dir():
        part = cache / f"{digest}.part"
        shutil.rmtree(part, ignore_errors=True)
        for rel, body in files.items():
            (part / rel).parent.mkdir(parents=True, exist_ok=True)
            (part / rel).write_bytes(body)
            if Path(rel).suffix in ZIPPED:
                (part / f"{rel}.gz").write_bytes(gzip.compress(body, 9, mtime=0))
        part.replace(dest)
    current = keep | {digest}
    earlier: list[Path] = []
    for item in cache.iterdir():
        if item.name in current:
            continue
        if item.is_dir() and DIGEST.match(item.name):
            earlier.append(item)
        elif item.is_dir():
            shutil.rmtree(item, ignore_errors=True)  # an interrupted copy (.part) or anything else
        else:
            item.unlink(missing_ok=True)
    earlier.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    for old in earlier[KEEP_PREVIOUS_FRONTENDS:]:
        shutil.rmtree(old, ignore_errors=True)
    return digest, dest, [(p.name, p) for p in earlier[:KEEP_PREVIOUS_FRONTENDS]], import_graph(files)


class FrontendServer:
    """The frontend files of this run and the views that serve the generated modules."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.digest = ""
        self.root = FRONTEND_DIR
        self.graph: dict[str, list[str]] = {}

    @property
    def base(self) -> str:
        """Where this run's frontend files are served."""
        return f"{STATIC_V_URL}/{self.digest}"

    async def async_prepare(self) -> None:
        """Make the snapshot, serve it, and register the views once per run."""
        served = self.hass.data.setdefault(SERVED_KEY, set())
        cache = Path(self.hass.config.cache_path(DOMAIN))
        self.digest, self.root, earlier, self.graph = await self.hass.async_add_executor_job(_snapshot, cache, set(served))
        new = [(digest, root) for digest, root in [(self.digest, self.root), *earlier] if digest not in served]
        if new:
            await self.hass.http.async_register_static_paths(
                [StaticPathConfig(f"{STATIC_V_URL}/{digest}", str(root), True) for digest, root in new]
            )
            served.update(digest for digest, _ in new)
        if not self.hass.data.get(VIEWS_KEY):
            self.hass.http.register_view(LoaderView())
            self.hass.http.register_view(SdkView())
            self.hass.http.register_view(LibraryFileView())
            self.hass.http.register_view(PrivateFileView())
            self.hass.data[VIEWS_KEY] = True


def render_loader(data: ControlRoomData) -> str:
    """The loader module for this moment's settings and libraries."""
    entries = [f"libraries/{lib.folder}/{lib.entry}" for lib in data.libraries.enabled() if lib.source == "builtin"]
    files = needed(data.server.graph, [RUNTIME_FILE, *entries])
    info = {
        "version": data.version,
        "digest": data.server.digest,
        "base": data.server.base,
        "panelUrl": f"/{PANEL_URL}",
        "sdkUrl": SDK_URL,
        "dashboard": data.store.settings.get("dashboard"),
        "colors": data.store.settings.get("colors") or {},
        "libraries": [data.libraries.loader_entry(lib) for lib in data.libraries.enabled()],
    }
    return (
        f"// Control Room {data.version}: loader, generated on every request (never cached)\n"
        f"const info = {json.dumps(info, ensure_ascii=False)};\n"
        f"const files = {json.dumps(files)};\n"
        "for (const file of files) {\n"
        '  const link = Object.assign(document.createElement("link"), { rel: "modulepreload", href: `${info.base}/${file}` });\n'
        "  document.head.append(link);\n"
        "}\n"
        f'import(info.base + "/{RUNTIME_FILE}")\n'
        "  .then((runtime) => runtime.boot(info))\n"
        '  .catch((err) => console.error("[control-room] the runtime did not load", err));\n'
    )


class LoaderView(HomeAssistantView):
    """GET /api/control_room/loader.js (and the address it had before 0.1.2)."""

    url = LOADER_URL
    extra_urls = [LEGACY_LOADER_URL]
    name = "control_room:loader"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        data = request.app[KEY_HASS].data.get(DATA_KEY)
        body = render_loader(data) if data is not None else "// Control Room is not loaded\n"
        return web.Response(text=body, content_type="text/javascript", headers={"Cache-Control": NO_STORE})


class SdkView(HomeAssistantView):
    """GET /control_room/sdk.js: the card SDK at a stable address."""

    url = SDK_URL
    name = "control_room:sdk"
    requires_auth = False

    async def get(self, request: web.Request) -> web.Response:
        data = request.app[KEY_HASS].data.get(DATA_KEY)
        if data is None:
            return web.Response(
                text='throw new Error("Control Room is not loaded");\n',
                content_type="text/javascript",
                headers={"Cache-Control": NO_STORE},
            )
        body = f'// Control Room {data.version}: the card SDK\nexport * from "{data.server.base}/{SDK_FILE}";\n'
        return web.Response(text=body, content_type="text/javascript", headers={"Cache-Control": NO_STORE})


class LibraryFileView(HomeAssistantView):
    """GET /control_room/lib/<id>/<digest>/<path>: a file of a card library kept in /config."""

    url = LIB_URL + "/{lib_id}/{digest}/{path:.+}"
    name = "control_room:library_file"
    requires_auth = False

    async def get(self, request: web.Request, lib_id: str, digest: str, path: str) -> web.StreamResponse:
        data = request.app[KEY_HASS].data.get(DATA_KEY)
        found = data.libraries.file_for(lib_id, path) if data is not None else None
        if found is None:
            raise web.HTTPNotFound
        library, file = found
        cache = IMMUTABLE if digest == library.digest else "no-cache"
        return web.FileResponse(file, headers={"Cache-Control": cache})


def private_file(root: Path, path: str) -> Path | None:
    """The file at this path in the private folder: inside it, not hidden, of a type that may be handed out."""
    parts = path.split("/")
    if any(not part or part.startswith(".") or "\\" in part or "\0" in part for part in parts):
        return None
    root = root.resolve()
    file = root.joinpath(*parts).resolve()
    if file.suffix.lower() not in PRIVATE_TYPES or not file.is_relative_to(root) or not file.is_file():
        return None
    return file


class PrivateFileView(HomeAssistantView):
    """GET /api/control_room/private/<path>: a file of the home, for who is logged in."""

    url = PRIVATE_URL + "/{path:.+}"
    name = "api:control_room:private"
    requires_auth = True

    async def get(self, request: web.Request, path: str) -> web.StreamResponse:
        hass = request.app[KEY_HASS]
        if hass.data.get(DATA_KEY) is None:
            raise web.HTTPNotFound
        root = Path(hass.config.path(USER_DIR, PRIVATE_DIR))
        file = await hass.async_add_executor_job(private_file, root, path)
        if file is None:
            raise web.HTTPNotFound
        # kept by the browser of this person only, and asked for again each time (a short "not changed" if it is the same)
        headers = {
            "Cache-Control": "private, no-cache",
            "Content-Type": PRIVATE_TYPES[file.suffix.lower()],
            "X-Content-Type-Options": "nosniff",
        }
        return web.FileResponse(file, headers=headers)
