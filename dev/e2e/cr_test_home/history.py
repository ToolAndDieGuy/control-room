"""Days of history for the test home, written straight into the recorder's tables (test run only).

An entity's "history" says how it behaved: {"days": 10, "kind": ..., ...}
  wave    low, high, hours            up and down, with a little noise
  saw     low, high, hours            fills steadily, then drops back (a waste drawer, a compressor's box)
  drain   start, end                  steadily from one to the other (a battery)
  cycle   on, off                     minutes on, minutes off (a compressor)
  times   at: ["18:05", ...], minutes on for a while at set times each day (a door, a pump)
  blips   n, seconds                  very short ones, bunched in the afternoon (a flickering sensor)
  steps   values: [[hours ago, state], ...]
  alarms  the control-room alarm list's own past: [[hours ago, [items]], ...]
Numbers also get hourly statistics, as a sensor with a state class has.
"""

from __future__ import annotations

from datetime import datetime, timedelta
import json
import math
import random
from typing import Any

from homeassistant.components.recorder import get_instance
from homeassistant.components.recorder.db_schema import StateAttributes, States, StatesMeta
from homeassistant.components.recorder.models import StatisticMeanType, StatisticMetaData
from homeassistant.components.recorder.statistics import async_import_statistics
from homeassistant.components.recorder.util import session_scope
from homeassistant.core import HomeAssistant
from homeassistant.util import dt as dt_util
from sqlalchemy import insert

STEP = timedelta(minutes=10)


def points(spec: dict[str, Any], now: datetime, seed: str, state: Any = None) -> list[tuple[datetime, Any]]:
    """(when, state), oldest first, ending about where the entity stands."""
    rnd = random.Random(seed)
    days = spec.get("days", 3)
    start = now - timedelta(days=days)
    kind = spec["kind"]
    out: list[tuple[datetime, Any]] = []
    if kind in ("wave", "saw", "drain"):
        n = int(timedelta(days=days) / STEP)
        noise = spec.get("noise", 0)
        end = 0.0  # where in its turn it is now
        if kind != "drain" and isinstance(state, int | float):
            share = min(1.0, max(0.0, (state - spec["low"]) / (spec["high"] - spec["low"] or 1)))
            end = share if kind == "saw" else (math.asin(2 * share - 1) / (2 * math.pi)) % 1
            if spec.get("falling"):
                end = (0.5 - end) % 1
        for i in range(n):
            t = start + STEP * i
            if kind == "drain":
                value = spec["start"] + (spec["end"] - spec["start"]) * i / n
            else:
                turn = (end - (n - 1 - i) * STEP.total_seconds() / 3600 / spec["hours"]) % 1
                share = turn if kind == "saw" else (math.sin(turn * 2 * math.pi) + 1) / 2
                # no two days are quite the same; the last one ends where the entity stands
                back = (n - 1 - i) * STEP.total_seconds() // 86400
                size = 1 if back < 1 or not spec.get("vary") else random.Random(f"{seed}{back}").uniform(1 - spec["vary"], 1)
                value = spec["low"] + (spec["high"] - spec["low"]) * share * size
            out.append((t, round(value + rnd.uniform(-noise, noise), spec.get("decimals", 1))))
    elif kind == "cycle":
        t, on = start, False
        while t < now:
            out.append((t, "on" if on else "off"))
            t += timedelta(minutes=(spec["on"] if on else spec["off"]) * rnd.uniform(0.85, 1.15))
            on = not on
        out = [p for p in out if p[0] < now]
        # end the way the entity stands now
        if spec.get("now") and out and out[-1][1] != spec["now"]:
            out.pop()
    elif kind == "times":
        out.append((start, "off"))
        for d in range(days + 1):
            day = dt_util.start_of_local_day(now - timedelta(days=days - d))
            for clock in spec["at"]:
                hour, minute = map(int, clock.split(":"))
                t = day + timedelta(hours=hour, minutes=minute + rnd.uniform(-4, 4))
                if start < t < now - timedelta(minutes=spec.get("minutes", 5)):
                    out += [(t, spec.get("to", "on")), (t + timedelta(minutes=spec.get("minutes", 5)), spec.get("from", "off"))]
        out[0] = (start, spec.get("from", "off"))
    elif kind == "blips":
        out.append((start, "off"))
        for d in range(days):
            for _ in range(spec["n"]):
                t = now - timedelta(days=d, hours=rnd.uniform(4, 9))
                if t > start:
                    out += [(t, "on"), (t + timedelta(seconds=spec.get("seconds", 1)), "off")]
        out.sort()
    elif kind == "steps":
        out = [(now - timedelta(hours=h), s) for h, s in spec["values"]]
    return out


async def write_history(hass: HomeAssistant, items: list[dict[str, Any]]) -> int:
    """Write every item's history; returns how many rows."""
    now = dt_util.utcnow() - timedelta(minutes=2)
    instance = get_instance(hass)
    await instance.async_block_till_done()
    jobs = [(item, points(item["history"], now, item["id"], item.get("state"))) for item in items if item.get("history")]

    def write() -> int:
        rows = 0
        with session_scope(session=instance.get_session()) as session:
            for item, series in jobs:
                spec = item["history"]
                meta = session.query(StatesMeta).filter(StatesMeta.entity_id == item["id"]).first()
                if meta is None:
                    meta = StatesMeta(entity_id=item["id"])
                    session.add(meta)
                    session.flush()
                if spec["kind"] in ("wave", "saw", "drain"):
                    # numbers: the last three days in full, all of it as statistics below
                    recent = [(t, v) for t, v in series if t > now - timedelta(days=3)]
                    session.execute(
                        insert(States),
                        [{"state": str(v), "metadata_id": meta.metadata_id, "last_updated_ts": t.timestamp(), "origin_idx": 0} for t, v in recent],
                    )
                    rows += len(recent)
                    continue
                if spec["kind"] == "alarms":
                    series = [(now - timedelta(hours=h), str(len(found)), {"items": found}) for h, found in spec["values"]]
                previous = None  # the logbook wants to know what each state followed
                for t, state, *attrs in series:
                    shared = None
                    if attrs:
                        shared = StateAttributes(shared_attrs=json.dumps(attrs[0]), hash=hash(json.dumps(attrs[0])) & 0xFFFFFFFF)
                        session.add(shared)
                        session.flush()
                    row = States(
                        state=str(state),
                        metadata_id=meta.metadata_id,
                        last_updated_ts=t.timestamp(),
                        attributes_id=shared.attributes_id if shared else None,
                        old_state_id=previous,
                        origin_idx=0,
                    )
                    session.add(row)
                    session.flush()
                    previous = row.state_id
                    rows += 1
        with session_scope(session=instance.get_session(), read_only=True) as session:
            instance.states_manager.load_from_db(session)  # the recorder now goes back this far
        return rows

    written = await instance.async_add_executor_job(write)
    for item, series in jobs:
        if not item.get("unit") or item["history"]["kind"] not in ("wave", "saw", "drain"):
            continue
        hours: dict[datetime, list[float]] = {}
        for t, value in series:
            hours.setdefault(t.replace(minute=0, second=0, microsecond=0), []).append(float(value))
        total = item.get("state_class") in ("total", "total_increasing")
        meta = StatisticMetaData(
            has_mean=not total,
            mean_type=StatisticMeanType.NONE if total else StatisticMeanType.ARITHMETIC,
            has_sum=total,
            name=None,
            source="recorder",
            statistic_id=item["id"],
            unit_class=None,
            unit_of_measurement=item["unit"],
        )
        if total:
            running, last, stats = 0.0, None, []
            for t, values in sorted(hours.items()):
                running += max(0.0, values[-1] - last) if last is not None else 0.0
                last = values[-1]
                stats.append({"start": t, "state": values[-1], "sum": running})
        else:
            stats = [{"start": t, "min": min(v), "mean": sum(v) / len(v), "max": max(v)} for t, v in sorted(hours.items())]
        async_import_statistics(hass, meta, stats)
    await instance.async_block_till_done()
    return written
