"""The private folder: files of the home, only for who is logged in, and nothing else on disk."""

from __future__ import annotations

from pathlib import Path

from helpers import setup_control_room, unload
from homeassistant.core import HomeAssistant

URL = "/api/control_room/private"


async def test_private_files(hass: HomeAssistant, hass_client, hass_client_no_auth, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    private = tmp_path / "control_room" / "private"
    (private / "home-3d" / "den").mkdir(parents=True)
    (private / "home-3d" / "index.json").write_text('{"rooms": {}}')
    (private / "home-3d" / "den" / "light.webp").write_bytes(b"RIFF")
    (private / "home-3d" / "code.js").write_text("alert(1)")
    (private / "home-3d" / ".hidden.json").write_text("{}")
    (tmp_path / "secrets.json").write_text('{"key": 1}')
    (private / "home-3d" / "link.json").symlink_to(tmp_path / "secrets.json")
    entry = await setup_control_room(hass)

    stranger = await hass_client_no_auth()
    for path in ("home-3d/index.json", "home-3d/den/light.webp", "home-3d/nothing.json"):
        assert (await stranger.get(f"{URL}/{path}")).status == 401, path

    client = await hass_client()
    resp = await client.get(f"{URL}/home-3d/index.json")
    assert resp.status == 200 and await resp.json() == {"rooms": {}}
    assert resp.headers["Cache-Control"] == "private, no-cache" and resp.headers["X-Content-Type-Options"] == "nosniff"
    again = await client.get(f"{URL}/home-3d/index.json", headers={"If-None-Match": resp.headers["ETag"]})
    assert again.status == 304
    resp = await client.get(f"{URL}/home-3d/den/light.webp")
    assert resp.status == 200 and resp.content_type == "image/webp"

    for path in (
        "home-3d",
        "home-3d/code.js",
        "home-3d/.hidden.json",
        "home-3d/link.json",
        "home-3d/%2e%2e/%2e%2e/%2e%2e/secrets.json",
        "..%2f..%2fsecrets.json",
        "home-3d//index.json",
        "home-3d/missing.json",
    ):
        assert (await client.get(f"{URL}/{path}")).status in (400, 404), path  # 400: Home Assistant's own filter
    await unload(hass, entry)
    assert (await client.get(f"{URL}/home-3d/index.json")).status == 404


async def test_no_private_folder(hass: HomeAssistant, hass_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass)
    client = await hass_client()
    assert (await client.get(f"{URL}/home-3d/index.json")).status == 404
    await unload(hass, entry)
