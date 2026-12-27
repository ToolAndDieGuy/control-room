// Since you last looked. A visit goes on while you keep coming back within half an hour; the next one starts from there. Pure.

export const AWAY = 30 * 60000;

/** stored: {last, from} or nothing yet. Returns {from (null on the very first visit), store: {last, from}}. */
export function visit(stored, now, away = AWAY) {
  const last = Number(stored?.last) || null;
  const from = Number(stored?.from) || null;
  if (!last) return { from: null, store: { last: now, from: now } };
  if (now - last > away) return { from: last, store: { last: now, from: last } };
  return { from: from ?? last, store: { last: now, from: from ?? last } };
}

/** How often something came on (or opened) since then: {times, last (ms), now (is it on now)}. states: [{t, s}] oldest first. */
export function cameOn(states, isOnState, from) {
  let times = 0;
  let last = null;
  let was = null;
  for (const { t, s } of states) {
    if (s === "unavailable" || s === "unknown") continue;
    const on = isOnState(s);
    if (on && was === false && t >= from) {
      times += 1;
      last = t;
    }
    was = on;
  }
  return { times, last, now: was === true };
}
