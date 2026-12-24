"""The maintenance engine: keeps the report (and the sensor) current without anyone opening the Center.

It scans the managed dashboard when the dashboard is saved, when the entity, device or label registries change
(10 s after the last change of a burst), every 15 minutes for availability, and on request. It never writes the
dashboard: fixes are applied from the Center, through Home Assistant's own dashboard API, after a backup.

Templates are rendered by Home Assistant's own engine, one at a time, yielding to the event loop between them and
within a time budget, only when the dashboard changed or when asked: dashboard templates must stay bounded (a heavy
one once stalled the event loop), so the check reports the slow ones and the ones that scan every state.

Home Assistant limits how often a template that watches everything renders again (once a minute, or once a second for a
domain), but not for the entities it names: each change of one of those renders the whole template at once. A big
template that names hundreds of entities, some changing every second, can keep Home Assistant busy for good. So after
rendering, the engine counts for a while how often the named entities change, and reports templates whose render time
times that rate is too much of Home Assistant's time ("heavy").
"""

from __future__ import annotations

import asyncio
from collections import Counter
from collections.abc import Callable, Iterator
import contextlib
from datetime import timedelta
import hashlib
import json
import logging
import time
from typing import Any

from homeassistant.const import EVENT_HOMEASSISTANT_STARTED, EVENT_LOVELACE_UPDATED, EVENT_STATE_CHANGED, Platform
from homeassistant.core import CoreState, Event, HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import (
    area_registry as ar,
    device_registry as dr,
    entity_registry as er,
    label_registry as lr,
)
from homeassistant.helpers.debounce import Debouncer
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.template import Template
from homeassistant.util import dt as dt_util

from .. import lovelace_source
from ..const import HISTORY_KEEP, LOAD_LIMIT, LOAD_SAMPLE, SCAN_COOLDOWN, SIGNAL_REPORT, STARTUP_DELAY, TEMPLATE_BUDGET
from ..store import ControlRoomStore
from . import analysis, references

_LOGGER = logging.getLogger(__name__)

PERIODIC = timedelta(minutes=15)
RENAMES_KEEP = 1000
ERROR_TEXT = 300
LEGACY_HELPER = "sensor.control_room_drift"


def _device_entries(registry: dr.DeviceRegistry) -> Iterator[dr.DeviceEntry]:
    """Every device. Since 2026.12 iterating the registry's devices gives the entries (the mapping use is
    deprecated); before that it gave their ids."""
    devices = registry.devices
    for item in devices:
        yield devices[item] if isinstance(item, str) else item


def _child_device_entries(registry: dr.DeviceRegistry) -> Iterator[Any]:
    """Every child device (2026.12+): parts of a device, such as the endpoints of a multi-channel Z-Wave relay, kept
    apart from `registry.devices`. A child device has no model or manufacturer of its own (reading them is deprecated),
    so callers take those from its parent."""
    yield from getattr(registry, "child_devices", ())


def _entry_ids(device: dr.DeviceEntry) -> set[str]:
    """The config entries a device belongs to: one since 2026.12 (`config_entry_id`), a set before."""
    single = getattr(device, "config_entry_id", None)
    if isinstance(single, str):
        return {single}
    return set(getattr(device, "config_entries", None) or ())


class MaintenanceEngine:
    """Scans the managed dashboard and publishes the report (SIGNAL_REPORT)."""

    def __init__(self, hass: HomeAssistant, store: ControlRoomStore) -> None:
        self.hass = hass
        self.store = store
        self.report: dict[str, Any] | None = None
        self._lock = asyncio.Lock()
        self._ready = False
        self._unsubs: list[Callable[[], None]] = []
        self._want_templates = False
        # (dashboard hash, template results, entities the templates read)
        self._template_cache: tuple[str, dict[str, Any], dict[str, set[str]]] | None = None
        self._last_extraction: references.Extraction | None = None
        # templates to measure: (where, text, ms, the entities it names), and what the last measurement said by text
        self._to_measure: list[tuple[references.TemplateSite, float, frozenset[str]]] = []
        self._heavy: dict[str, dict[str, float]] = {}
        self._measuring: asyncio.Task[None] | None = None
        self._debouncer = Debouncer(hass, _LOGGER, cooldown=SCAN_COOLDOWN, immediate=False, function=self._async_debounced)

    # lifecycle ----------------------------------------------------------------------------------------------------

    async def async_start(self) -> None:
        """Watch for changes and schedule the first scan once Home Assistant has settled."""
        hass = self.hass
        self._unsubs += [
            hass.bus.async_listen(er.EVENT_ENTITY_REGISTRY_UPDATED, self._entity_registry_updated),
            hass.bus.async_listen(dr.EVENT_DEVICE_REGISTRY_UPDATED, self._changed),
            hass.bus.async_listen(lr.EVENT_LABEL_REGISTRY_UPDATED, self._changed),
            hass.bus.async_listen(EVENT_LOVELACE_UPDATED, self._lovelace_updated),
            async_track_time_interval(hass, self._periodic, PERIODIC),
        ]
        if hass.state is CoreState.running:
            self._unsubs.append(async_call_later(hass, 3, self._became_ready))
        else:

            @callback
            def _started(_event: Event) -> None:
                self._unsubs.append(async_call_later(hass, STARTUP_DELAY, self._became_ready))

            self._unsubs.append(hass.bus.async_listen_once(EVENT_HOMEASSISTANT_STARTED, _started))

    async def async_stop(self) -> None:
        """Stop watching."""
        for unsub in self._unsubs:
            with contextlib.suppress(ValueError):  # a listen_once that already fired
                unsub()
        self._unsubs.clear()
        if self._measuring is not None:
            self._measuring.cancel()
            self._measuring = None
        self._debouncer.async_shutdown()
        self._ready = False

    @callback
    def _became_ready(self, _now: Any = None) -> None:
        self._ready = True
        self.hass.async_create_background_task(self.async_scan(templates=True), "control_room first scan")

    # triggers -----------------------------------------------------------------------------------------------------

    @callback
    def request_scan(self, templates: bool = False) -> None:
        """Scan shortly (changes come in bursts); with templates, render them again too."""
        self._want_templates |= templates
        if self._ready and self.store.settings.get("auto_scan", True):
            self.hass.async_create_background_task(self._debouncer.async_call(), "control_room scan request")

    async def _async_debounced(self) -> None:
        templates, self._want_templates = self._want_templates, False
        await self.async_scan(templates=templates)

    @callback
    def _changed(self, _event: Event) -> None:
        self.request_scan()

    @callback
    def _entity_registry_updated(self, event: Event[er.EventEntityRegistryUpdatedData]) -> None:
        data = event.data
        if data["action"] == "update":
            old = (data.get("changes") or {}).get("entity_id")
            new = data.get("entity_id")
            if isinstance(old, str) and isinstance(new, str) and old != new:
                renames: dict[str, str] = self.store.maintenance["renames"]
                renames.pop(old, None)
                renames[old] = new
                while len(renames) > RENAMES_KEEP:
                    renames.pop(next(iter(renames)))
                self.store.save_maintenance()
        self.request_scan()

    @callback
    def _lovelace_updated(self, event: Event) -> None:
        url_path = event.data.get("url_path") or "lovelace"
        if url_path == (self.store.settings.get("dashboard") or "lovelace"):
            self.request_scan(templates=True)

    @callback
    def _periodic(self, _now: Any) -> None:
        self.request_scan()

    # scanning -----------------------------------------------------------------------------------------------------

    async def async_scan(self, templates: bool = False) -> dict[str, Any]:
        """Scan now and publish the report."""
        async with self._lock:
            return await self._scan(templates)

    def _domains(self) -> set[str]:
        domains = {platform.value for platform in Platform}
        domains.update(state.domain for state in self.hass.states.async_all())
        domains.update(entry.domain for entry in er.async_get(self.hass).entities.values())
        return domains

    def _world(self) -> analysis.World:
        hass = self.hass
        entity_registry = er.async_get(hass)
        area_registry = ar.async_get(hass)
        entities: dict[str, dict[str, Any]] = {}
        by_reg_id: dict[str, str] = {}
        for entry in entity_registry.entities.values():
            entities[entry.entity_id] = {
                "id": entry.id,
                "platform": entry.platform,
                "disabled": entry.disabled_by is not None,
                "labels": set(entry.labels),
                "device_id": entry.device_id,
            }
            by_reg_id[entry.id] = entry.entity_id
        domain_of = {entry.entry_id: entry.domain for entry in hass.config_entries.async_entries()}
        devices: dict[str, dict[str, Any]] = {}
        device_registry = dr.async_get(hass)
        area_ids: dict[str, str | None] = {}
        for device in _device_entries(device_registry):
            area = area_registry.async_get_area(device.area_id) if device.area_id else None
            area_ids[device.id] = device.area_id
            devices[device.id] = {
                "name": device.name_by_user or device.name,
                "model": device.model,
                "manufacturer": device.manufacturer,
                "area": area.name if area else None,
                "integrations": sorted({domain_of[e] for e in _entry_ids(device) if e in domain_of}),
                # a service (an add-on, a WLAN, a function), not hardware: grouped as background in the to-do queue
                "service": device.entry_type is dr.DeviceEntryType.SERVICE,
            }
        for child in _child_device_entries(device_registry):
            parent = devices.get(child.parent_device_id) or {}
            # a child device without an area of its own is in its parent's
            area_id = child.area_id or area_ids.get(child.parent_device_id)
            area = area_registry.async_get_area(area_id) if area_id else None
            name = child.name_by_user or child.name
            if not child.name_by_user and parent.get("name"):
                name = f"{parent['name']} {name}" if name else parent["name"]
            devices[child.id] = {
                "name": name,
                "model": parent.get("model"),
                "manufacturer": parent.get("manufacturer"),
                "area": area.name if area else None,
                "integrations": sorted({domain_of[child.config_entry_id]} if child.config_entry_id in domain_of else ()),
                "service": bool(parent.get("service")),
            }
        label = self.store.settings.get("parked_label") or ""
        parked = {eid for eid, ent in entities.items() if label and label in ent["labels"]}
        states = {state.entity_id: state.state for state in hass.states.async_all()}
        return analysis.World(states=states, entities=entities, entity_by_reg_id=by_reg_id, devices=devices, parked=parked)

    async def _render_templates(self, ex: references.Extraction) -> tuple[dict[str, Any], dict[str, set[str]]]:
        """Render every template once with Home Assistant's own engine; collect errors, timings and what they read."""
        slow_ms = float(self.store.settings.get("slow_template_ms", 100))
        errors: list[dict[str, Any]] = []
        slow: list[dict[str, Any]] = []
        broad: list[dict[str, Any]] = []
        refs: dict[str, set[str]] = {}
        warnings = 0
        rendered = 0
        started = time.monotonic()
        partial = False
        self._to_measure = []
        for site in ex.templates:
            if time.monotonic() - started > TEMPLATE_BUDGET:
                partial = True
                break
            card = site.card or {}
            variables = {"config": card, "user": "Control Room", "entity": card.get("entity")}
            logged: list[str] = []
            t0 = time.perf_counter()
            try:
                info = Template(site.text, self.hass).async_render_to_info(
                    variables, strict=False, log_fn=lambda _level, msg, sink=logged: sink.append(msg)
                )
            except Exception as err:
                errors.append({"path": site.path, "card": site.card_path, "error": str(err)[:ERROR_TEXT]})
                await asyncio.sleep(0)
                continue
            ms = (time.perf_counter() - t0) * 1000
            rendered += 1
            warnings += len(logged)
            if info.exception is not None:
                errors.append({"path": site.path, "card": site.card_path, "error": str(info.exception)[:ERROR_TEXT]})
            if ms >= slow_ms:
                slow.append({"path": site.path, "card": site.card_path, "ms": round(ms, 1)})
            if ms * len(info.entities) * 10 >= LOAD_LIMIT * 1000:  # too much if each of them changed ten times a second
                self._to_measure.append((site, ms, frozenset(info.entities)))
            if info.all_states or info.domains:
                broad.append(
                    {"path": site.path, "card": site.card_path, "all_states": bool(info.all_states), "domains": sorted(info.domains)[:12]}
                )
            else:
                for eid in info.entities:
                    refs.setdefault(eid, set()).add(site.path)
            await asyncio.sleep(0)
        slow.sort(key=lambda item: -item["ms"])
        result = {
            "checked_at": dt_util.utcnow().isoformat(),
            "total": len(ex.templates),
            "rendered": rendered,
            "errors": errors,
            "slow": slow,
            "broad": broad,
            "heavy": self._heavy_list(ex),  # as measured last; measured again after this
            "warnings": warnings,
            "partial": partial,
            "duration_ms": round((time.monotonic() - started) * 1000),
        }
        return result, refs

    def _heavy_list(self, ex: references.Extraction) -> list[dict[str, Any]]:
        return [{"path": s.path, "card": s.card_path, **self._heavy[s.text]} for s in ex.templates if s.text in self._heavy]

    @callback
    def _measure_soon(self) -> None:
        if self._measuring is not None:
            self._measuring.cancel()
            self._measuring = None
        if self._to_measure:
            self._measuring = self.hass.async_create_background_task(self._measure(self._to_measure), "control_room template load")
        elif self._heavy:
            self._heavy = {}

    async def _measure(self, sites: list[tuple[references.TemplateSite, float, frozenset[str]]]) -> None:
        """Count how often the entities the templates name change, and report the templates that take too much time."""
        watched = frozenset().union(*(entities for _, _, entities in sites))
        changes: Counter[str] = Counter()

        @callback
        def _changed(event: Event) -> None:
            if (eid := event.data["entity_id"]) in watched:
                changes[eid] += 1

        unsub = self.hass.bus.async_listen(EVENT_STATE_CHANGED, _changed)
        started = time.monotonic()
        try:
            await asyncio.sleep(LOAD_SAMPLE)
        finally:
            unsub()
        seconds = max(time.monotonic() - started, 0.001)
        heavy: dict[str, dict[str, float]] = {}
        for site, ms, entities in sites:
            rate = sum(changes[eid] for eid in entities) / seconds
            if (load := rate * ms / 1000) >= LOAD_LIMIT:
                heavy[site.text] = {"ms": round(ms, 1), "per_second": round(rate, 1), "load": round(load, 2)}
        self._measuring = None
        if heavy.keys() == self._heavy.keys():
            return
        self._heavy = heavy
        async with self._lock:
            if self._template_cache is not None and self._last_extraction is not None:
                self._template_cache[1]["heavy"] = self._heavy_list(self._last_extraction)
            await self._scan(False)

    def _no_config_report(self, url_path: str, reason: str) -> dict[str, Any]:
        return {
            "status": reason,
            "generated_at": dt_util.utcnow().isoformat(),
            "dashboard": {"url_path": url_path, "info": lovelace_source.dashboard_info(self.hass, url_path)},
            "counts": None,
        }

    async def _scan(self, templates: bool) -> dict[str, Any]:
        settings = self.store.settings
        url_path = settings.get("dashboard") or "lovelace"
        config = await lovelace_source.async_get_config(self.hass, url_path)
        if config is None:
            reason = "no_dashboard" if lovelace_source.dashboard_info(self.hass, url_path) is None else "no_config"
            report = self._no_config_report(url_path, reason)
            self._publish(report)
            return report
        text = json.dumps(config, sort_keys=True, default=str)
        digest = hashlib.sha1(text.encode(), usedforsecurity=False).hexdigest()[:16]
        ex = references.extract(config, domains=self._domains(), exclude=settings.get("exclude_paths") or ())
        self._last_extraction = ex
        if templates or self._template_cache is None or self._template_cache[0] != digest:
            result, template_refs = await self._render_templates(ex)
            self._template_cache = (digest, result, template_refs)
            self._measure_soon()
        _, template_result, template_refs = self._template_cache
        for eid, paths in template_refs.items():
            for path in paths:
                ex.add(eid, path)
        world = self._world()
        memory: dict[str, str] = self.store.maintenance["memory"]
        learned = False
        for eid in ex.refs:
            entity = world.entities.get(eid)
            if entity is not None and memory.get(eid) != entity["id"]:
                memory[eid] = entity["id"]
                learned = True
        report = analysis.analyze(
            ex,
            world,
            baseline=self.store.maintenance["baseline"],
            memory=memory,
            renames=self.store.maintenance["renames"],
            settings=settings,
            templates=template_result,
        )
        report["generated_at"] = dt_util.utcnow().isoformat()
        report["dashboard"] = {
            "url_path": url_path,
            "info": lovelace_source.dashboard_info(self.hass, url_path),
            "hash": digest,
            "size": len(text),
        }
        report["legacy"]["drift_helper"] = self.hass.states.get(LEGACY_HELPER) is not None
        report["legacy"]["can_import"] = bool(ex.legacy_lists.get("refs") and ex.legacy_lists.get("known"))
        self._remember(report)
        if learned:
            self.store.save_maintenance()
        self._publish(report)
        return report

    def _remember(self, report: dict[str, Any]) -> None:
        counts = report["counts"]
        entry = {
            "at": report["generated_at"],
            "drift": counts["drift"],
            "missing": counts["missing"],
            "renamed": counts["renamed"],
            "new_devices": counts["new_devices"],
            "parked": counts["parked_to_hide"] + counts["parked_to_show"],
            "template_errors": counts["template_errors"],
            "unavailable": counts["unavailable"],
        }
        history: list[dict[str, Any]] = self.store.maintenance["history"]
        # "unavailable" comes and goes by itself: on its own it isn't a change worth a row
        beside = ("at", "seen", "unavailable")
        if history and {k: v for k, v in history[-1].items() if k not in beside} == {k: v for k, v in entry.items() if k not in beside}:
            history[-1]["seen"] = entry["at"]
        else:
            history.append(entry)
            del history[:-HISTORY_KEEP]
        self.store.save_maintenance()
        report["history"] = list(history)

    @callback
    def _publish(self, report: dict[str, Any]) -> None:
        self.report = report
        async_dispatcher_send(self.hass, SIGNAL_REPORT, report)

    # baseline -----------------------------------------------------------------------------------------------------

    async def async_baseline(self, action: str, device_ids: list[str] | None = None) -> dict[str, Any]:
        """Accept, clear or import the baseline, or mark devices known or new; returns the new report."""
        async with self._lock:
            maintenance = self.store.maintenance
            now = dt_util.utcnow().isoformat()
            if action in ("accept", "import_legacy"):
                await self._scan(False)
                ex = self._last_extraction
                if ex is None:
                    raise HomeAssistantError("The dashboard has no config to take a baseline from")
                world = self._world()
                if action == "accept":
                    maintenance["baseline"] = {
                        "created_at": now,
                        "source": "accepted",
                        "refs": {eid: (world.entities.get(eid) or {}).get("id") for eid in sorted(ex.refs)},
                        "devices": sorted(world.devices),
                        "parked": sorted(world.parked),
                    }
                else:
                    lists = ex.legacy_lists
                    if not lists.get("refs") or not lists.get("known"):
                        raise HomeAssistantError("No legacy self-check card with refs and known lists was found")
                    memory = maintenance["memory"]
                    maintenance["baseline"] = {
                        "created_at": now,
                        "source": "legacy self-check card",
                        "refs": {eid: (world.entities.get(eid) or {}).get("id") or memory.get(eid) for eid in lists["refs"]},
                        "devices": sorted(set(lists["known"])),
                        "parked": sorted(set(lists.get("synced") or ())),
                    }
            elif action == "clear":
                maintenance["baseline"] = None
            elif action in ("add_devices", "remove_devices"):
                baseline = maintenance["baseline"]
                if baseline is None:
                    raise HomeAssistantError("Accept a baseline first")
                known = set(baseline.get("devices") or ())
                ids = set(device_ids or ())
                baseline["devices"] = sorted(known | ids if action == "add_devices" else known - ids)
            else:
                raise HomeAssistantError(f"Unknown baseline action: {action}")
            self.store.save_maintenance()
            return await self._scan(False)

    def baseline_export(self) -> dict[str, Any] | None:
        """The baseline as kept (for the Center's export)."""
        return self.store.maintenance["baseline"]
