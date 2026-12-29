// Moving the picture, the way maps on a phone work.
//
//   one finger, or the left mouse button     moves it: the spot you took hold of stays under the finger
//   two fingers                              pinch to zoom, twist to turn; both up or down together tilts
//   the wheel, or a pinch on a touchpad      zooms to where the pointer is
//   the right button, or Shift or Ctrl       turns (sideways) and tilts (up and down)
//
// While `locked`, nothing turns or tilts it: every one of these then only moves and zooms.
//
// It listens on the stage, so a drag may begin on a symbol; a press that became a drag is no tap any more.
import * as THREE from "../vendor/three.js";

const FLOOR = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const STEEP = 0.07; // from straight down, nearly: exactly down has no left and right
const LOW = 1.2;
const LENS = 26; // degrees from top to bottom: what the distances here are for, whatever the lens
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
/** How many times further away a narrower lens has to stand to show things as large. */
const further = (lens) => Math.tan((LENS * Math.PI) / 360) / Math.tan((lens * Math.PI) / 360);
const slop = (e) => (e.pointerType === "mouse" ? 4 : 8);

export class Moves {
  /** `on`: {start(), change(), taken(event) -> true when something else has this drag, still() -> no gliding} */
  constructor(camera, stage, on) {
    Object.assign(this, { camera, stage, on, target: new THREE.Vector3(), minDistance: 25, maxDistance: 400, bounds: null, locked: false });
    this.fingers = new Map();
    this.dragging = false;
    this.wheel = 0;
    this.off = new AbortController();
    const listen = (type, f, more = {}) => stage.addEventListener(type, f, { signal: this.off.signal, ...more });
    listen("pointerdown", (e) => this.down(e));
    // On the window: a menu that opens under the finger must not keep us from hearing that it was lifted.
    const anywhere = (type, f) => window.addEventListener(type, f, { signal: this.off.signal });
    anywhere("pointermove", (e) => this.move(e));
    for (const type of ["pointerup", "pointercancel"]) anywhere(type, (e) => this.up(e));
    listen("lostpointercapture", (e) => e.target === stage && this.up(e)); // not when a symbol hands its finger over to the stage
    // A symbol, or the canvas, that was let go of after a drag isn't pressed (the keyboard has no `detail`). In the capture phase: before they hear of it.
    listen("click", (e) => this.dragging && e.detail && (e.stopPropagation(), e.preventDefault()), { capture: true });
    listen("wheel", (e) => this.rolled(e), { passive: false });
  }

  dispose() {
    this.off.abort();
    this.halt();
  }

  // ---- where it looks from ----

  /** The view as {target, distance, turn, tilt, lens}; `tilt` is measured from straight down. With another lens the
   *  same `distance` shows things as large; the camera itself then stands elsewhere. */
  view() {
    const back = this.camera.position.clone().sub(this.target);
    const distance = back.length() || 1;
    return { target: this.target.clone(), distance: distance / further(this.camera.fov), turn: Math.atan2(back.x, back.z), tilt: Math.acos(clamp(back.y / distance, -1, 1)), lens: this.camera.fov };
  }

  set({ target, distance, turn, tilt, lens = LENS }) {
    this.target.copy(target);
    const away = distance * further(lens);
    this.camera.fov = lens;
    this.camera.near = lens < LENS ? away * 0.15 : 1; // from far away the depths need finer steps
    this.camera.far = away + 2000;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(Math.sin(tilt) * Math.sin(turn), Math.cos(tilt), Math.sin(tilt) * Math.cos(turn)).multiplyScalar(away).add(target);
    this.camera.lookAt(this.target);
    this.camera.updateMatrixWorld();
    this.on.change();
  }

  /** The same picture, with the point it turns around on the floor in the middle of the screen. */
  settle() {
    const way = this.target.clone().sub(this.camera.position).normalize();
    if (way.y < -0.01) this.target.copy(this.camera.position).addScaledVector(way, -this.camera.position.y / way.y);
  }

  /** The floor under a point of the screen. */
  under(x, y) {
    const box = this.stage.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((x - box.left) / box.width) * 2 - 1, 1 - ((y - box.top) / box.height) * 2), this.camera);
    return ray.ray.intersectPlane(FLOOR, new THREE.Vector3());
  }

  /** Never so far that the house is out of the picture. */
  within(p) {
    if (this.bounds) (p.x = clamp(p.x, this.bounds.min.x, this.bounds.max.x)), (p.z = clamp(p.z, this.bounds.min.z, this.bounds.max.z));
    return p;
  }

  shift(by) {
    const v = this.view();
    this.set({ ...v, target: this.within(v.target.add(by)) });
  }

  /** `by` below 1 comes closer. What is at `at` stays where it is on the screen. */
  zoom(by, at) {
    const v = this.view();
    const distance = clamp(v.distance * by, this.minDistance, this.maxDistance);
    const k = distance / v.distance;
    this.set({ ...v, distance, target: this.within(at ? at.clone().add(v.target.sub(at).multiplyScalar(k)) : v.target) });
  }

  turn(by, tilt = 0) {
    if (this.locked) return;
    const v = this.view();
    this.set({ ...v, turn: v.turn + by, tilt: clamp(v.tilt + tilt, STEEP, LOW) });
  }

  // ---- gliding ----

  halt() {
    cancelAnimationFrame(this.frame);
    this.frame = this.goal = null;
    this.wheel = 0;
    const along = this.along;
    this.along = null;
    along?.(1); // what was on its way with the picture arrives
  }

  /** Taken hold of on the way: a fixed view is there at once, never at an angle in between. */
  arrive() {
    const goal = this.locked && this.goal;
    this.halt();
    if (goal) this.set(goal);
  }

  run(step) {
    let last = performance.now();
    const next = (now) => {
      const ms = clamp(now - last, 1, 60);
      last = now;
      this.frame = null;
      if (step(ms) !== false) this.frame ??= requestAnimationFrame(next);
    };
    this.frame = requestAnimationFrame(next);
  }

  /** To another view, the short way round. `along` hears how far it has come, 0 to 1. */
  glide(to, along) {
    this.halt();
    if (this.on.still()) {
      along?.(1);
      return this.set(to);
    }
    const from = this.view();
    const turn = Math.atan2(Math.sin(to.turn - from.turn), Math.cos(to.turn - from.turn));
    this.goal = to;
    this.along = along;
    let t = 0;
    this.run((ms) => {
      t = Math.min(1, t + ms / 420);
      const e = 1 - (1 - t) ** 3;
      const mix = (a, b) => a + (b - a) * e;
      along?.(e);
      this.set({ target: from.target.clone().lerp(to.target, e), distance: mix(from.distance, to.distance), turn: from.turn + turn * e, tilt: mix(from.tilt, to.tilt), lens: mix(from.lens, to.lens ?? LENS) });
      if (t < 1) return true;
      this.goal = this.along = null;
      return false;
    });
  }

  /** What the buttons do: {zoom} times as far away, {turn} further round. Presses in a row add up. */
  nudge({ zoom = 1, turn = 0 }) {
    const goal = this.goal;
    if (!goal) this.settle();
    const v = goal ?? this.view();
    this.on.start();
    this.glide({ target: this.within(v.target.clone()), distance: clamp(v.distance * zoom, this.minDistance, this.maxDistance), turn: v.turn + (this.locked ? 0 : turn), tilt: v.tilt, lens: v.lens });
  }

  // ---- hands ----

  down(e) {
    if (!this.fingers.size) this.dragging = false;
    if (!this.fingers.size && this.on.taken(e)) return;
    this.arrive();
    this.fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.first = !this.locked && e.pointerType === "mouse" && (e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey) ? "turn" : "move";
    if (this.fingers.size > 1) this.begin(e);
    this.hold();
  }

  /** The press became something else, a menu: the finger that is still down moves nothing. */
  release() {
    this.fingers.clear();
    this.pair = null;
  }

  /** From here on it is a drag, also when the finger leaves the picture. */
  begin() {
    if (!this.dragging) {
      this.dragging = true;
      this.on.start();
    }
    this.settle();
    for (const id of this.fingers.keys()) {
      try {
        this.stage.setPointerCapture(id);
      } catch {
        // That finger is already gone.
      }
    }
  }

  /** Remembers where the fingers are now; called again whenever one comes or goes. */
  hold() {
    const [a, b] = [...this.fingers.values()];
    this.trail = [];
    if (!a) return;
    this.from = { x: a.x, y: a.y, grip: this.under(a.x, a.y) };
    this.pair = b ? { ...spread(a, b), way: null, a: { ...a }, b: { ...b }, twist: 0, grip: this.under((a.x + b.x) / 2, (a.y + b.y) / 2) } : null;
  }

  move(e) {
    const finger = this.fingers.get(e.pointerId);
    if (!finger) return;
    const [dx, dy] = [e.clientX - finger.x, e.clientY - finger.y];
    if (this.pair) {
      [finger.x, finger.y] = [e.clientX, e.clientY];
      return this.two();
    }
    if (!this.dragging) {
      if (Math.hypot(dx, dy) < slop(e)) return;
      this.begin();
      // Go on from here: the picture doesn't jump by the distance that made it a drag.
      [finger.x, finger.y] = [e.clientX, e.clientY];
      return this.hold();
    }
    [finger.x, finger.y] = [e.clientX, e.clientY];
    if (this.first === "turn") return this.turn(-dx * 0.006, -dy * 0.005);
    this.pull(finger.x, finger.y, this.from.grip);
    this.trail.push({ t: e.timeStamp, at: this.target.clone() });
    while (this.trail.length > 2 && e.timeStamp - this.trail[0].t > 90) this.trail.shift();
  }

  /** Moves the picture until `grip` is under that point of the screen. */
  pull(x, y, grip) {
    const now = this.under(x, y);
    if (now && grip) this.shift(grip.clone().sub(now).clampLength(0, this.view().distance));
  }

  two() {
    const p = this.pair;
    const [a, b] = [...this.fingers.values()];
    const now = spread(a, b);
    if (!p.way) {
      // Which of the two it is shows after a few pixels: both fingers up or down together tilts, anything else is the map.
      const [ya, yb] = [a.y - p.a.y, b.y - p.b.y];
      const [xa, xb] = [a.x - p.a.x, b.x - p.b.x];
      const most = Math.max(Math.hypot(xa, ya), Math.hypot(xb, yb));
      if (most < 10) return;
      const least = Math.min(Math.abs(ya), Math.abs(yb));
      const together = !this.locked && ya * yb > 0 && least > 3 && Math.abs(ya) > 1.5 * Math.abs(xa) && Math.abs(yb) > 1.5 * Math.abs(xb);
      if (!together && most < 16 && ya * yb >= 0 && Math.min(Math.hypot(xa, ya), Math.hypot(xb, yb)) < 3) return; // only one has moved so far
      p.way = together ? "tilt" : "map";
      Object.assign(p, now, { grip: this.under(now.x, now.y) });
      return;
    }
    if (p.way === "tilt") {
      this.turn(0, -(now.y - p.y) * 0.006);
      return void Object.assign(p, now);
    }
    // A pinch is never quite straight: it turns only once the fingers have clearly twisted.
    const twist = this.locked ? 0 : Math.atan2(Math.sin(now.angle - p.angle), Math.cos(now.angle - p.angle));
    if (!p.turning) {
      p.twist += twist;
      p.turning = Math.abs(p.twist) > 0.14;
    } else this.turn(twist);
    this.zoom(clamp(p.apart / now.apart, 0.5, 2), null);
    this.pull(now.x, now.y, p.grip);
    Object.assign(p, now);
  }

  up(e) {
    if (!this.fingers.delete(e.pointerId)) return;
    if (this.fingers.size) return this.hold(); // the finger that stays goes on moving it
    const [first, last] = [this.trail?.[0], this.trail?.at(-1)];
    this.pair = null;
    if (!this.dragging) return;
    const ms = last && last.t - first.t;
    if (this.first !== "move" || !(ms > 15) || e.timeStamp - last.t > 60 || this.on.still()) return;
    const speed = last.at.clone().sub(first.at).divideScalar(ms).clampLength(0, this.view().distance * 0.004); // it rolls on a little
    this.run((dt) => {
      this.shift(speed.clone().multiplyScalar(dt));
      speed.multiplyScalar(Math.exp(-dt / 130));
      return speed.length() * 1000 > this.view().distance * 0.01;
    });
  }

  rolled(e) {
    e.preventDefault();
    const lines = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
    const by = clamp(e.deltaY * lines, -240, 240) * (e.ctrlKey ? 0.01 : 0.0017);
    if (this.goal) this.arrive();
    this.on.start();
    this.settle();
    const at = this.under(e.clientX, e.clientY);
    if (this.on.still() || Math.abs(by) < 0.03) {
      this.zoom(Math.exp(by), at); // a touchpad already comes in small steps
      return;
    }
    const busy = this.wheel !== 0;
    this.wheel = clamp(this.wheel + by, -1.2, 1.2);
    this.spot = [e.clientX, e.clientY];
    if (busy) return;
    cancelAnimationFrame(this.frame);
    this.run((ms) => {
      const part = Math.abs(this.wheel) < 0.004 ? this.wheel : this.wheel * (1 - Math.exp(-ms / 55));
      this.wheel -= part;
      this.zoom(Math.exp(part), this.under(...this.spot));
      return this.wheel !== 0;
    });
  }
}

const spread = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, apart: Math.max(20, Math.hypot(b.x - a.x, b.y - a.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) });
