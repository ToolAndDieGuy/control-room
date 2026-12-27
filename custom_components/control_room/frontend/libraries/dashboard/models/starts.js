// Home Assistant starting up. It drops its connections as it stops, and for some minutes after the start half the house
// isn't there yet. Pure.

const BEFORE = 2.5 * 60000; // stopping, and starting until Control Room itself is there
const SETTLES = 10 * 60000;

/** Is this moment (ms) around one of these starts? When that began, or 0. */
export function settling(t, starts) {
  const start = starts.find((at) => t >= at - BEFORE && t < at + SETTLES);
  return start === undefined ? 0 : start - BEFORE;
}
