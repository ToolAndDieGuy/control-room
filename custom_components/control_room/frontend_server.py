"""Serving the frontend: the versioned files, the loader every page runs, the SDK address and card library files.

- `/control_room_static/v/<digest>/...`: every file under frontend/, served from a copy in Home Assistant's cache folder
  under the first ten hex digits of their combined SHA-256. Relative imports resolve under the same prefix, so a
  browser may cache the files for good, and after an update (before the restart) a page asking for the old digest
  still gets old files only, never a mix.
- `/control_room/loader.js`: generated on every request and never cached. Added to every frontend page
  (`add_extra_js_url`), it starts the runtime and loads the enabled card libraries. Enabling a library or updating
  the integration only needs a browser refresh.
- `/control_room/sdk.js`: generated, never cached; re-exports the current SDK, so libraries import one stable address.
- `/control_room/lib/<id>/<digest>/<path>`: files of the libraries in /config/control_room/libraries/, served only
  from the index made when they were scanned (nothing else on disk can be reached through it).

These addresses need no login, like /local/: they serve code, never data. What the code may do is still decided by
the logged-in person's own Home Assistant rights.
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path
import shutil

from aiohttp import web
from homeassistant.components.http import StaticPathConfig
from homeassistant.core import HomeAssistant
from homeassistant.helpers.http import KEY_HASS, HomeAssistantView

from .const import DOMAIN, LIB_URL, LOADER_URL, PANEL_URL, RUNTIME_FILE, SDK_FILE, SDK_URL, STATIC_V_URL
from .data import DATA_KEY, SERVED_KEY, VIEWS_KEY, ControlRoomData

FRONTEND_DIR = Path(__file__).parent / "frontend"
IMMUTABLE = "public, max-age=31536000, immutable"
NO_STORE = "no-store"


def _snapshot(cache: Path, keep: set[str]) -> tuple[str, Path]:
    """Copy frontend/ into the cache folder under its content digest (whole or not at all); drop unused copies."""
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
        part.replace(dest)
    for old in cache.iterdir():
        if old.name not in keep | {digest}:
            shutil.rmtree(old, ignore_errors=True)
    return digest, dest


class FrontendServer:
    """The frontend files of this run and the views that serve the generated modules."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self.digest = ""
        self.root = FRONTEND_DIR

    @property
    def base(self) -> str:
        """Where this run's frontend files are served."""
        return f"{STATIC_V_URL}/{self.digest}"

    async def async_prepare(self) -> None:
        """Make the snapshot, serve it, and register the views once per run."""
        served = self.hass.data.setdefault(SERVED_KEY, set())
        cache = Path(self.hass.config.cache_path(DOMAIN))
        self.digest, self.root = await self.hass.async_add_executor_job(_snapshot, cache, set(served))
        if self.digest not in served:
            await self.hass.http.async_register_static_paths([StaticPathConfig(self.base, str(self.root), True)])
            served.add(self.digest)
        if not self.hass.data.get(VIEWS_KEY):
            self.hass.http.register_view(LoaderView())
            self.hass.http.register_view(SdkView())
            self.hass.http.register_view(LibraryFileView())
            self.hass.data[VIEWS_KEY] = True


def render_loader(data: ControlRoomData) -> str:
    """The loader module for this moment's settings and libraries."""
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
        f'import(info.base + "/{RUNTIME_FILE}")\n'
        "  .then((runtime) => runtime.boot(info))\n"
        '  .catch((err) => console.error("[control-room] the runtime did not load", err));\n'
    )


class LoaderView(HomeAssistantView):
    """GET /control_room/loader.js"""

    url = LOADER_URL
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
