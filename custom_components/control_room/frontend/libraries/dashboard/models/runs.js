// On and off over time: how often, how long, and whether that's usual. Pure.
//
// states: [{t, s}, ...] oldest first (services/history.js); the first is how it stood at the start.

const DAY = 86400000;
const GONE = new Set(["unavailable", "unknown", ""]);

/** Stretches between start and end: [{from, to, state}], neighbours with the same state joined. */
export function stretches(states, start, end) {
  const out = [];
  for (let i = 0; i < states.length; i += 1) {
    const from = Math.max(start, states[i].t);
    const to = Math.min(end, states[i + 1]?.t ?? end);
    if (to <= from) continue;
    const last = out[out.length - 1];
    if (last && last.state === states[i].s && last.to === from) last.to = to;
    else out.push({ from, to, state: states[i].s });
  }
  return out;
}

/** {runs, on (ms), share (0..1 of the time it reported), longest, last: {from, to, going}} between start and end. */
export function runs(states, { on = ["on"], start, end }) {
  const wanted = new Set(on.map(String));
  const parts = stretches(states, start, end);
  let total = 0;
  let known = 0;
  let longest = 0;
  let count = 0;
  let last = null;
  let previous = null;
  for (const part of parts) {
    const length = part.to - part.from;
    if (!GONE.has(part.state)) known += length;
    if (wanted.has(part.state)) {
      total += length;
      longest = Math.max(longest, length);
      if (!previous) count += 1;
      last = previous ? { ...last, to: part.to } : { from: part.from, to: part.to };
      previous = true;
    } else if (!GONE.has(part.state)) previous = false; // a gap in the reports doesn't end a run
  }
  return { runs: count, on: total, share: known ? total / known : 0, longest, last: last ? { ...last, going: last.to === end && previous === true } : null, known };
}

/**
 * The last day against the days before it: {now: runs(), usual: {share, runs} | null, odd: "more" | "less" | null}.
 * Odd is when the last day's share is well outside what those days did (and there are at least three of them).
 */
export function againstUsual(states, { on = ["on"], now = Date.now(), days = 7 } = {}) {
  const today = runs(states, { on, start: now - DAY, end: now });
  const before = [];
  for (let d = 1; d <= days; d += 1) {
    const day = runs(states, { on, start: now - (d + 1) * DAY, end: now - d * DAY });
    if (day.known > DAY * 0.8) before.push(day);
  }
  if (before.length < 3) return { now: today, usual: null, odd: null };
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  const shares = before.map((day) => day.share);
  const share = mean(shares);
  const wobble = Math.sqrt(mean(shares.map((s) => (s - share) ** 2)));
  const gap = today.share - share;
  const odd = Math.abs(gap) > Math.max(3 * wobble, share * 0.25, 0.02) ? (gap > 0 ? "more" : "less") : null;
  return { now: today, usual: { share, runs: mean(before.map((day) => day.runs)) }, odd };
}
