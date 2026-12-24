"""Settings, card libraries (and their file serving), backups, actions and admin-only access."""

from __future__ import annotations

import json
from pathlib import Path

from helpers import setup_control_room, unload
from homeassistant.core import HomeAssistant

CONFIG = {"views": [{"title": "Overview", "cards": [{"type": "tile", "entity": "sun.sun"}]}]}


async def _call(ws, msg: dict) -> dict:
    await ws.send_json_auto_id(msg)
    return await ws.receive_json()


async def test_settings_validate_as_a_whole(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    msg = await _call(ws, {"type": "control_room/settings/get"})
    assert msg["success"] and msg["result"]["dashboard"] == "control-room" and msg["result"]["parked_label"] == "parked"
    msg = await _call(ws, {"type": "control_room/settings/update", "changes": {"slow_template_ms": 250, "colors": {"advisory": "#1e88e5"}}})
    assert msg["success"] and msg["result"]["slow_template_ms"] == 250
    assert msg["result"]["colors"] == {"normal": "", "advisory": "#1e88e5", "warning": "", "alarm": ""}
    # one bad value: nothing is kept
    msg = await _call(ws, {"type": "control_room/settings/update", "changes": {"slow_template_ms": 1, "backup_keep": 10}})
    assert not msg["success"] and msg["error"]["code"] == "invalid_format"
    msg = await _call(ws, {"type": "control_room/settings/update", "changes": {"nonsense": True}})
    assert not msg["success"]
    msg = await _call(ws, {"type": "control_room/settings/get"})
    assert msg["result"]["backup_keep"] == 30 and msg["result"]["slow_template_ms"] == 250
    await unload(hass, entry)


async def test_card_libraries_found_listed_and_served(hass: HomeAssistant, hass_ws_client, hass_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    lib = tmp_path / "control_room" / "libraries" / "my-cards"
    (lib / "cards").mkdir(parents=True)
    (lib / "library.json").write_text(
        json.dumps({"id": "my-cards", "name": "My cards", "cards": [{"type": "my-hello-card"}], "permissions": ["notify.toast"]})
    )
    (lib / "index.js").write_text('import "./cards/hello.js";\n')
    (lib / "cards" / "hello.js").write_text("export const x = 1;\n")
    (lib / "secret.yaml").write_text("password: nope\n")
    bad = tmp_path / "control_room" / "libraries" / "broken"
    bad.mkdir()
    (bad / "library.json").write_text('{"id": "Bad Id"}')
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    msg = await _call(ws, {"type": "control_room/libraries/list"})
    assert msg["success"]
    libs = {item["folder"]: item for item in msg["result"]}
    assert libs["core"]["source"] == "builtin" and libs["core"]["enabled"] is True and libs["core"]["error"] is None
    assert libs["my-cards"]["enabled"] is True and libs["my-cards"]["permissions"] == ["notify.toast"]
    assert libs["broken"]["error"] and libs["broken"]["enabled"] is False

    client = await hass_client()
    loader = await (await client.get("/api/control_room/loader.js")).text()
    assert '"id": "my-cards"' in loader and '"id": "core"' in loader and "broken" not in loader
    url = libs["my-cards"]["url"]
    resp = await client.get(url)
    assert resp.status == 200 and "immutable" in resp.headers["Cache-Control"]
    base = url.rsplit("/", 1)[0]
    assert (await client.get(f"{base}/cards/hello.js")).status == 200
    assert (await client.get(f"{base}/secret.yaml")).status == 404  # not an allowed file type
    assert (await client.get(f"{base}/../../../configuration.yaml")).status == 404
    assert (await client.get("/control_room/lib/core/x/index.js")).status == 404  # built-in ones are served from the static copy

    msg = await _call(ws, {"type": "control_room/libraries/set_enabled", "library_id": "my-cards", "enabled": False})
    assert msg["success"] and not {i["folder"]: i for i in msg["result"]}["my-cards"]["enabled"]
    loader = await (await client.get("/api/control_room/loader.js")).text()
    assert '"id": "my-cards"' not in loader

    sdk = await (await client.get("/control_room/sdk.js")).text()
    assert sdk.strip().endswith('/sdk/index.js";')
    await unload(hass, entry)


async def test_backups_create_list_get_delete(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    msg = await _call(ws, {"type": "control_room/backups/create", "url_path": "control-room", "reason": "before sync parked tiles"})
    assert msg["success"], msg
    meta = msg["result"]
    assert meta["dashboard"] == "control-room" and meta["reason"] == "before sync parked tiles"
    msg = await _call(ws, {"type": "control_room/backups/list", "url_path": "control-room"})
    assert [b["id"] for b in msg["result"]] == [meta["id"]]
    msg = await _call(ws, {"type": "control_room/backups/get", "backup_id": meta["id"]})
    assert msg["success"] and msg["result"]["config"] == CONFIG
    msg = await _call(ws, {"type": "control_room/backups/get", "backup_id": "../../etc/passwd"})
    assert not msg["success"]
    msg = await _call(ws, {"type": "control_room/backups/delete", "backup_id": meta["id"]})
    assert msg["success"]
    msg = await _call(ws, {"type": "control_room/backups/list"})
    assert msg["result"] == []
    await unload(hass, entry)


async def test_backups_keep_the_reason_as_written(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    reason = 'Replaced "Brooder air" with Coop temperature (2 places), and moved Kühlschrank to Power › Trends'
    msg = await _call(ws, {"type": "control_room/backups/create", "url_path": "control-room", "reason": reason})
    assert msg["success"], msg
    msg = await _call(ws, {"type": "control_room/backups/list"})
    assert [b["reason"] for b in msg["result"]] == [reason]
    await unload(hass, entry)


async def test_backups_keep_only_the_newest(hass: HomeAssistant, hass_ws_client, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass)
    assert (await _call(ws, {"type": "control_room/settings/update", "changes": {"backup_keep": 2}}))["success"]
    for i in range(4):
        assert (await _call(ws, {"type": "control_room/backups/create", "url_path": "control-room", "reason": f"n{i}"}))["success"]
    msg = await _call(ws, {"type": "control_room/backups/list"})
    assert [b["reason"] for b in msg["result"]] == ["n3", "n2"]
    await unload(hass, entry)


async def test_actions(hass: HomeAssistant, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    hass.states.async_set("sun.sun", "above_horizon")
    entry = await setup_control_room(hass, config=CONFIG)
    result = await hass.services.async_call("control_room", "scan", {"templates": True}, blocking=True, return_response=True)
    assert result["status"] == "ok" and result["counts"]["refs"] == 1
    result = await hass.services.async_call("control_room", "backup_dashboard", {"reason": "nightly"}, blocking=True, return_response=True)
    assert result["backup"]["reason"] == "nightly"
    assert (tmp_path / "control_room" / "backups").is_dir()
    await unload(hass, entry)


async def test_admin_only(hass: HomeAssistant, hass_ws_client, hass_read_only_access_token: str, tmp_path: Path) -> None:
    hass.config.config_dir = str(tmp_path)
    entry = await setup_control_room(hass, config=CONFIG)
    ws = await hass_ws_client(hass, hass_read_only_access_token)
    msg = await _call(ws, {"type": "control_room/info"})
    assert msg["success"]
    for msg_type in (
        "control_room/settings/get",
        "control_room/maintenance/report",
        "control_room/backups/list",
        "control_room/libraries/list",
    ):
        msg = await _call(ws, {"type": msg_type})
        assert not msg["success"] and msg["error"]["code"] == "unauthorized", msg_type
    await unload(hass, entry)
