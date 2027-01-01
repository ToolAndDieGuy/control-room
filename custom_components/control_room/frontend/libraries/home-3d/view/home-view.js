// The 3D view: draws the plan with three.js, lights each room with its own lights, and keeps a pin over each device.
// It knows nothing about Home Assistant: the card hands it the plan, the devices and their readings, and listens for
// taps and holds (each button says what they do in its `press`; see press.js).
import * as THREE from "../vendor/three.js";
import { SURFACES, bounds, inside, levelBounds, levelQuads, levelShade, middle, roomAt, wallNear } from "./plan.js";
import { NEAR, footQuads, groundQuads, laid, onGround } from "./grade.js";
import { makeLeaf, makeModel, modelOf, poseLeaf } from "./models.js";
import { ICONS } from "./icons.js";
import { Effects } from "./effects.js";
import { Moves } from "./moves.js";
import { sunbeams } from "./sun.js";
import { inLayer, roomClimate, roomWatts, wattText, worked } from "./devices.js";

const MAX_LIGHTS = 10; // per room, and again for all of outdoors
const GAP = 9; // feet between two levels laid side by side
const FLOORS = { ground: "#6f6a58", wood: "#a08767", tile: "#a9b0b1", carpet: "#98938b", concrete: "#8c8f90", stone: "#96918a", deck: "#8c7860" };

const GRAIN = { ground: "grass", grass: "grass", wood: "planks", tile: "tile", carpet: "carpet", concrete: "concrete", stone: "tile", deck: "planks" };

const VERT = `
attribute vec3 tone;
attribute float cap;
attribute float grain;
varying vec3 vPos; varying vec3 vNormal; varying vec3 vTone; varying float vCap; varying float vGrain;
void main() {
  vPos = position; vNormal = normal; vTone = tone; vCap = cap; vGrain = grain;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
// Each room's surfaces see only that room's lights, so light never leaks through a wall.
const FRAG = `
uniform vec4 lights[${MAX_LIGHTS}];   // place, reach
uniform vec3 glow[${MAX_LIGHTS}];     // colour times brightness
uniform vec3 capColor; uniform vec3 tint; uniform float tintBy; uniform float day; uniform float lift;
uniform vec4 pad; uniform float fade;
uniform float time; uniform vec3 sky; uniform float open; uniform float flash; uniform vec3 sun; uniform vec3 sunColor; // sky: cloud, fog, snow, for what is outdoors
varying vec3 vPos; varying vec3 vNormal; varying vec3 vTone; varying float vCap; varying float vGrain;
// Lines every so many feet, gone before they would shimmer.
float seam(float x, float every, float wide) {
  float px = fwidth(x);
  float d = abs(fract(x / every + 0.5) - 0.5) * every;
  return (1.0 - smoothstep(wide, wide + px * 1.4, d)) * clamp(1.6 - px * 4.0 / every, 0.0, 1.0);
}
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float grit(vec2 p) { return (noise(p) - 0.5) * clamp(1.4 - fwidth(p.x) - fwidth(p.y), 0.0, 1.0); }
/** How light or dark the surface is here: 1 is its plain colour. */
float texture_(float kind, vec3 p, vec3 n) {
  float across = abs(n.x) > abs(n.z) ? p.z : p.x; // along an upright face
  if (kind < 0.5) return 1.0;
  if (kind < 1.5) { float row = floor(p.z / 0.46); return 1.0 - 0.34 * seam(p.z, 0.46, 0.018) + 0.13 * (hash(vec2(row, floor((p.x + row * 3.7) / 8.0))) - 0.5) + 0.10 * grit(vec2(p.x * 1.3, p.z * 14.0)); }
  if (kind < 2.5) return 1.0 - 0.24 * max(seam(p.x, 1.0, 0.03), seam(p.z, 1.0, 0.03)) + 0.09 * (hash(floor(p.xz)) - 0.5);
  if (kind < 3.5) return 1.0 + 0.16 * grit(p.xz * 9.0) + 0.07 * grit(p.xz * 1.6);
  if (kind < 4.5) return 1.0 + 0.10 * grit(p.xz * 1.1) + 0.08 * grit(p.xz * 11.0) - 0.16 * max(seam(p.x, 12.0, 0.03), seam(p.z, 12.0, 0.03));
  if (kind < 5.5) return 1.0 + 0.30 * grit(p.xz * 0.35) + 0.26 * grit(p.xz * 2.3) + 0.34 * grit(p.xz * 9.0 + p.y);
  if (kind < 6.5) return 1.0 - 0.40 * seam(p.y + 0.09 * sin(across * 0.7 + floor(p.y / 0.72) * 2.1), 0.72, 0.035) + 0.10 * (hash(vec2(floor(p.y / 0.72), floor(across / 9.0))) - 0.5);
  if (kind < 7.5) return 1.0 - 0.26 * seam(across, 0.8, 0.05);
  if (kind < 8.5) { float row = floor(p.y / 0.25); float off = mod(row, 2.0) * 0.35; return 1.0 - 0.26 * max(seam(p.y, 0.25, 0.022), seam(across + off, 0.7, 0.022)) * step(abs(n.y), 0.5) + 0.22 * (hash(vec2(row, floor((across + off) / 0.7))) - 0.5) * step(abs(n.y), 0.5); }
  if (kind < 9.5) return 1.0 - 0.30 * seam(abs(n.x) > 0.3 ? p.z : p.x, 0.9, 0.05);
  if (kind < 10.5) { vec2 r = abs(n.x) > abs(n.z) ? p.zx : p.xz;  float row = floor(r.y / 0.55); return 1.0 - 0.26 * seam(r.y, 0.55, 0.03) + 0.24 * (hash(vec2(row, floor((r.x + mod(row, 2.0) * 0.6) / 1.1))) - 0.5); }
  if (kind < 11.5) { float row = floor(p.y / 0.67); return 1.0 - 0.22 * max(seam(p.y, 0.67, 0.03), seam(across + mod(row, 2.0) * 0.67, 1.33, 0.03)) * step(abs(n.y), 0.5) + 0.07 * grit(vec2(across, p.y) * 6.0); }
  if (kind < 12.5) return 1.0 - 0.45 * seam(p.y, 0.17, 0.045) * step(abs(n.y), 0.5);
  if (kind > 13.5 && kind < 14.5) { float worn = noise(p.xz * 2.2) * 0.6 + noise(p.xz * 7.0) * 0.4; return 0.72 + 0.72 * smoothstep(0.3, 0.7, worn) + 0.10 * grit(p.xz * 14.0); } // a worn patterned rug
  if (kind > 15.5) { vec2 q = vec2(across + p.y, across - p.y); return 0.45 + 0.6 * min(1.0, seam(q.x, 0.42, 0.07) + seam(q.y, 0.42, 0.07)); } // slats crosswise
  if (kind > 14.5) return 0.62 + 0.75 * (1.0 - smoothstep(0.07, 0.07 + fwidth(across) * 1.4 + 0.005, abs(fract(across / 1.333) - 0.5) * 1.333)) + 0.08 * grit(vec2(across, p.y) * 3.0); // bare studs, and what is behind them
  // poured concrete: the joints and tie holes its forms left, and uneven grey
  vec2 q = vec2(across, p.y);
  vec2 tie = (abs(fract(q / 2.0) - 0.5) - vec2(0.0, 0.25)) * 2.0;
  float hole = (1.0 - smoothstep(0.045, 0.045 + fwidth(across) * 1.5 + 0.01, length(tie))) * clamp(1.5 - fwidth(across) * 14.0, 0.0, 1.0);
  return 1.0 - 0.13 * max(seam(across, 4.0, 0.03), 0.6 * seam(p.y, 4.0, 0.025)) - 0.35 * hole + 0.20 * grit(q * vec2(0.45, 0.8)) + 0.10 * grit(q * vec2(5.0, 0.7)) + 0.10 * grit(q * 9.0);
}
float drift(vec2 p) {
  return 0.5 + 0.25 * (sin(p.x * 0.11 + time * 0.12) + sin(p.y * 0.14 - time * 0.09 + p.x * 0.05)) * (0.7 + 0.3 * sin((p.x + p.y) * 0.21 + time * 0.07));
}
void main() {
  float alpha = 1.0;
  if (fade > 0.0) {
    vec2 d = min(vPos.xz - pad.xy, pad.zw - vPos.xz) / fade;
    alpha = smoothstep(0.0, 1.0, clamp(d.x, 0.0, 1.0)) * smoothstep(0.0, 1.0, clamp(d.y, 0.0, 1.0));
  }
  if (vCap > 0.5) { gl_FragColor = vec4(capColor, alpha); }
  else {
    vec3 n = normalize(vNormal);
    float up = 0.62 + 0.24 * n.y + 0.14 * dot(n, normalize(vec3(-0.5, 0.0, 0.8)));
    vec3 light = mix(vec3(0.20, 0.225, 0.27), vec3(0.62, 0.62, 0.60), day) * up;
    for (int i = 0; i < ${MAX_LIGHTS}; i++) {
      vec3 to = lights[i].xyz - vPos;
      float d2 = dot(to, to);
      float facing = max(dot(n, to / sqrt(d2 + 0.01)), 0.0);
      light += glow[i] * (0.22 + 0.78 * facing) / (1.0 + d2 / lights[i].w);
    }
    vec3 tone = vTone * texture_(floor(vGrain + 0.5), vPos, n);
    if (open > 0.5) {
      float d = drift(vPos.xz);
      light += sunColor * max(dot(n, sun), 0.0);
      light *= 1.0 - 0.28 * sky.x * d;
      light += flash;
      tone = mix(tone, vec3(0.80, 0.83, 0.87), sky.z * 0.75 * smoothstep(0.4, 0.9, n.y));
    }
    vec3 c = tone * (light + lift);
    if (open > 0.5) c = mix(c, vec3(0.55, 0.58, 0.61) * (0.35 + 0.65 * day), sky.y * (0.35 + 0.5 * drift(vPos.zx * 1.7)));
    c = mix(c, tint * (0.35 + 0.65 * up), tintBy);
    c = c / (1.0 + 0.28 * max(max(c.r, c.g), c.b));
    gl_FragColor = vec4(c, alpha);
  }
  #include <colorspace_fragment>
}`;

const USUAL = 0.65; // how far from straight down the house is looked at
const CORNER = Math.acos(Math.sqrt(1 / 3)); // isometric: all three directions of the house look equally long
const FAR = 5; // degrees: a lens this narrow, from this far away, keeps lines that are parallel in the house parallel in the picture
/** The angles to look from, as {turn, tilt, lens}. The front of the house is the bottom of its drawing. In all but
 *  `free` the angle stays as it is: hands and buttons only move the picture and zoom. */
export const ANGLES = {
  rearLeft: { turn: (-3 * Math.PI) / 4, tilt: CORNER, lens: FAR },
  rear: { turn: Math.PI, tilt: USUAL },
  rearRight: { turn: (3 * Math.PI) / 4, tilt: CORNER, lens: FAR },
  top: { turn: 0, tilt: 0.001, lens: FAR }, // not quite 0: exactly down has no left and right
  frontLeft: { turn: -Math.PI / 4, tilt: CORNER, lens: FAR },
  front: { turn: 0, tilt: USUAL },
  frontRight: { turn: Math.PI / 4, tilt: CORNER, lens: FAR },
  free: null,
};
const v3 = ([x, y, z]) => new THREE.Vector3(x, z, y); // plan axes to three.js axes

const together = (quads) => {
  const sets = new Map();
  for (const q of quads) sets.has(q.of) ? sets.get(q.of).push(q) : sets.set(q.of, [q]);
  return sets.values();
};

/** Only what changed: text rewritten under a finger loses the tap. */
const write = (el, text) => {
  if (el.textContent !== String(text)) el.textContent = text;
};

export class HomeView {
  /** `on`: {pin(entity, el), alarm(room), room(id|null), moved(entity, place), touched(yes), shown()}
   *  `el` is what was pressed, or for something in the model itself a stand-in with only getBoundingClientRect(). */
  constructor(host, on) {
    this.host = host;
    this.on = on;
    this.devices = [];
    this.readings = new Map();
    this.focus = { level: null, room: null };
    this.layer = "lights";
    this.placing = false;
    this.day = 0.5;
    this.angle = "front"; // one of ANGLES
    this.facing = 0; // the levels lie side by side for someone who looks from there
    this.pins = new Map();
    this.chips = new Map();
    this.signs = new Map();
    this.fixtures = [];
    this.beacons = new Map();
    this.models = new Map(); // what stands for each device in the picture: key -> {entity, type, object, ...}
    this.effects = new Effects();
    this.sky = { value: new THREE.Vector3() };
    this.flash = { value: 0 };
    this.trees = [];
    this.sun = { value: new THREE.Vector3(0, 1, 0) };
    this.sunColor = { value: new THREE.Vector3() };
    this.props = [];
    this.beams = [];
    this.colors = {};

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-hidden", "true"); // everything in it is also in the list beside it
    this.overlay = document.createElement("div");
    this.overlay.className = "pins";
    host.append(this.canvas, this.overlay);
    this.eye = new IntersectionObserver(([entry]) => {
      this.away = !entry.isIntersecting;
      this.draw();
    });
    this.eye.observe(host);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(26, 1, 1, 2000);
    this.controls = new Moves(this.camera, host, {
      start: () => this.touch(true), // from now on a resize keeps the person's own view
      change: () => this.draw(),
      taken: (e) => this.placing && e.composedPath().some((el) => el.classList?.contains("placing")), // that symbol itself is dragged
      still: () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    });

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.pointing();
    this.canvas.addEventListener("webglcontextrestored", () => this.draw());
  }

  /** The model itself: tap a door, a fan or a machine to work it, or the floor to see the room; hold any of them for its menu. */
  pointing() {
    const spot = (x, y) => ({ getBoundingClientRect: () => ({ left: x - 14, right: x + 14, top: y - 14, bottom: y + 14 }) });
    this.canvas.addEventListener("pointerdown", (e) => {
      const [x, y] = [e.clientX, e.clientY];
      this.press = { x, y, held: false };
      if (!e.isPrimary || e.button) return void (this.press.held = true); // a second finger or another button turns the picture
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (e.pointerType === "mouse" && !e.buttons) {
        const [x, y] = [e.clientX, e.clientY];
        this.looking ??= requestAnimationFrame(() => {
          this.looking = null;
          if (!this.gone && this.levels) this.point(this.thingAt(...this.over));
        });
        this.over = [x, y];
      }
    });
    this.canvas.addEventListener("pointerleave", () => this.levels && this.colors.accent && this.point(null));
    this.canvas.addEventListener("click", (e) => {
      if (!this.press || this.press.held || Math.hypot(e.clientX - this.press.x, e.clientY - this.press.y) > 6) return;
      const thing = this.thingAt(e.clientX, e.clientY);
      if (thing) return this.on.pin(thing, spot(e.clientX, e.clientY));
      if (this.swingAt(e.clientX, e.clientY)) return;
      this.on.room(this.floorAt(e.clientX, e.clientY)?.room.id ?? null);
    });
  }

  destroy() {
    cancelAnimationFrame(this.frame);
    this.frame = null;
    this.gone = true;
    this.resizer.disconnect();
    this.eye.disconnect();
    this.controls.dispose();
    this.painter?.close();
    this.clear();
    this.trees = [];
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
    this.overlay.remove();
  }

  clear() {
    this.scene.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    this.scene.clear();
  }

  // ---- building ----

  setPlan(plan) {
    this.plan = plan;
    this.painter?.replanned();
    this.clear();
    this.rooms = new Map(); // room id -> {room, level, floor, materials}
    this.levels = plan.levels.map((level) => {
      const group = new THREE.Group();
      this.scene.add(group);
      const b = levelBounds(level);
      if (plan.grade && level.ground !== false) Object.assign(b, { x0: b.x0 - NEAR, y0: b.y0 - NEAR, x1: b.x1 + NEAR, y1: b.y1 + NEAR });
      const entry = { level, group, b, floors: [], outside: this.material({}, true) };
      entry.pads = [];
      const earth = (quads, parent, room) => {
        if (!quads.length) return;
        const pad = this.material({}, true);
        entry.pads.push({ pad, room });
        parent.add(this.mesh(quads, pad));
        return pad;
      };
      const ground = (c, parent, room) => {
        const pad = this.material({ transparent: true, depthWrite: false }, true);
        const m = 4;
        pad.uniforms.pad.value.set(c.x0 - m, c.y0 - m, c.x1 + m, c.y1 + m);
        pad.uniforms.fade.value = 0.5;
        entry.pads.push({ pad, room });
        parent.add(this.mesh([{ p: [[c.x0 - m, c.y0 - m, -0.15], [c.x1 + m, c.y0 - m, -0.15], [c.x1 + m, c.y1 + m, -0.15], [c.x0 - m, c.y1 + m, -0.15]], n: [0, 0, 1], color: level.ground?.color ?? "#7d8184", grain: SURFACES[level.ground?.surface] ?? 0 }], pad));
      };
      entry.away = new THREE.Group(); // rooms across the yard: drawn only when their level is looked at on its own
      group.add(entry.away);
      const graded = plan.grade && level.ground !== false;
      const yard = graded && plan.grade.yard && !level.depth ? plan.grade.yard : null;
      if (graded) {
        const { near, far } = groundQuads(plan, level);
        earth(near, group);
        earth(far, entry.away);
        for (const path of yard?.paths ?? []) earth(laid(plan, level, path.at, { color: path.color ?? FLOORS.concrete, grain: SURFACES[path.surface] }), entry.away);
      } else if (level.ground !== false) ground(b, group); // an upper floor can stand on the roofs around it instead

      const quads = levelQuads(level, plan.cut, undefined, plan.trim);
      for (const room of level.rooms) {
        const parent = room.away ? entry.away : group;
        if (room.away && !yard) ground(bounds(room.at), parent, room.id);
        const low = graded && onGround(plan, room); // its floor follows the ground
        const material = this.material({}, room.outdoor || room.away);
        const color = room.color ?? FLOORS[room.floor] ?? FLOORS.wood;
        const grain = SURFACES[GRAIN[room.floor] ?? "planks"];
        const floor = low ? this.mesh(laid(plan, level, room.at, { color, grain, lift: 0.07 }), material) : this.polygon(room.at, room.outdoor ? -0.05 : 0, color, material, grain);
        floor.userData.room = room;
        parent.add(floor);
        entry.floors.push(floor);
        if ((!room.outdoor || room.away) && quads.has(room.id)) parent.add(this.mesh(quads.get(room.id), material));
        const line = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(room.at.map(([x, y]) => new THREE.Vector3(x, (low ? plan.grade.at(x, y) : 0) + 0.14, y))),
          new THREE.LineBasicMaterial({ transparent: true }),
        );
        line.visible = false;
        parent.add(line);
        this.rooms.set(room.id, { room, level: entry, material, line });
      }
      const shade = levelShade(level)
        .filter((q) => !graded || !level.depth || (q.room && !q.room.outdoor)) // below the ground there is earth against the walls
        .map((q) => (graded && (!q.room || onGround(plan, q.room)) ? { ...q, over: (x, y) => plan.grade.at(x, y) + 0.12 } : q));
      const afar = (q) => q.room?.away || (!q.room && (q.p[0][0] < b.x0 - 3 || q.p[0][0] > b.x1 + 3 || q.p[0][1] < b.y0 - 3 || q.p[0][1] > b.y1 + 3));
      for (const [parent, list] of [[group, shade.filter((q) => !afar(q))], [entry.away, shade.filter(afar)]]) if (list.length) parent.add(this.shade(list));
      if (graded && !level.depth) group.add(this.mesh(footQuads(plan, level), entry.outside));
      if (quads.has("yard")) earth(quads.get("yard"), entry.away);
      // Each tree by itself: one between the eye and what it looks at is left out.
      if (quads.has("trees")) {
        const leaves = this.material({}, true);
        entry.pads.push({ pad: leaves });
        for (const list of together(quads.get("trees"))) {
          const tree = this.mesh(list, leaves);
          tree.geometry.computeBoundingSphere();
          entry.away.add(tree);
          this.trees.push(tree);
        }
      }
      if (quads.has("outside")) group.add(this.mesh(quads.get("outside"), entry.outside));
      return entry;
    });
    this.leaves = new Map();
    this.models.clear();
    this.panes(plan);
    this.effects.setPlan(this.levels, (id, at) => (plan.grade && id && onGround(plan, this.rooms.get(id)?.room ?? {}) ? plan.grade.at(at[0], at[1]) : 0));
    this.props = [];
    this.propsKey = this.beamsKey = null;
    this.beams = [];
    this.arrange();
    if (this.width) this.settle();
  }

  material(extra = {}, open = false) {
    return new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      side: THREE.DoubleSide,
      ...extra,
      uniforms: {
        lights: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector4(0, 0, 0, 1)) },
        glow: { value: Array.from({ length: MAX_LIGHTS }, () => new THREE.Vector3()) },
        capColor: { value: new THREE.Color("#777") },
        tint: { value: new THREE.Color() },
        tintBy: { value: 0 },
        day: { value: 0.5 },
        lift: { value: 0 },
        pad: { value: new THREE.Vector4() },
        fade: { value: 0 },
        open: { value: open ? 1 : 0 },
        time: this.effects.clock, // one clock and one sky for every surface
        sky: this.sky,
        flash: this.flash,
        sun: this.sun,
        sunColor: this.sunColor,
      },
    });
  }

  mesh(quads, material) {
    const pos = [];
    const nor = [];
    const tone = [];
    const cap = [];
    const grain = [];
    for (const q of quads) {
      const c = new THREE.Color(q.color);
      for (const i of [0, 1, 2, 0, 2, 3]) {
        const [x, y, z] = q.p[i];
        pos.push(x, z, y);
        const n = q.ns?.[i] ?? q.n;
        nor.push(n[0], n[2], n[1]);
        tone.push(c.r, c.g, c.b);
        cap.push(q.cap ? 1 : 0);
        grain.push(q.grain ?? 0);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute("tone", new THREE.Float32BufferAttribute(tone, 3));
    g.setAttribute("grain", new THREE.Float32BufferAttribute(grain, 1));
    g.setAttribute("cap", new THREE.Float32BufferAttribute(cap, 1));
    return new THREE.Mesh(g, material);
  }

  /** Where things stand on the floor it is a little darker. */
  shade(list) {
    const pos = [];
    const color = [];
    for (const { p, z, dark, over } of list)
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos.push(p[i][0], over ? over(...p[i]) : z, p[i][1]);
        color.push(0, 0, 0, i < 2 ? dark : 0);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(color, 4));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    mesh.renderOrder = 1;
    return mesh;
  }

  polygon(points, z, color, material, grain = 0) {
    const flat = points.map(([x, y]) => new THREE.Vector2(x, y));
    const quads = THREE.ShapeUtils.triangulateShape(flat, []).map((t) => {
      const p = t.map((i) => [...points[i], z]);
      return { p: [...p, p[2]], n: [0, 0, 1], color, grain };
    });
    return this.mesh(quads, material);
  }

  /** Doors, sliders, windows and garage doors. A door without an id says nothing about itself: it stands open, and a tap
   *  swings it in the picture only. A wide opening without an id is an open passage. */
  panes(plan) {
    for (const entry of this.levels)
      for (const wall of entry.level.walls)
        for (const o of wall.openings) {
          if (o.type === "gap") continue;
          const free = o.type === "door" && !o.id;
          if (free && (o.w < 1.2 || o.w > 3.3)) continue;
          const d = [(wall.to[0] - wall.from[0]) / wall.length, (wall.to[1] - wall.from[1]) / wall.length];
          const h = Math.min(plan.cut, entry.level.height) - 0.05 - o.sill;
          if (h <= 0) continue;
          const mid = [wall.from[0] + d[0] * (o.at + o.w / 2), wall.from[1] + d[1] * (o.at + o.w / 2)];
          const beside = [1, -1].map((k) => roomAt(entry.level, [mid[0] - d[1] * k, mid[1] + d[0] * k]));
          const [a, b] = beside.map((r) => (!r || r.outdoor ? 0 : this.size(r))); // it opens into the larger room, never outwards
          const made = makeLeaf(o.type, o.w, h, !a || !b, o.color ?? (o.type === "door" ? plan.doors?.color : undefined), o.glass);
          const leaf = made.object;
          leaf.position.set(wall.from[0] + d[0] * o.at, o.sill, wall.from[1] + d[1] * o.at);
          leaf.rotation.y = -Math.atan2(d[1], d[0]);
          const away = beside.some((r) => r?.away) && !beside.some((r) => r && !r.away);
          (away ? entry.away : entry.group).add(leaf);
          const l = { leaf, made, type: o.type, side: a >= b ? 1 : -1, open: free ? 1 : 0, want: free ? 1 : undefined, free, entry, rooms: beside.map((r) => r?.id), level: "normal" };
          this.swing(l);
          this.leaves.set(o.id ?? Symbol("pane"), l);
        }
  }

  size(room) {
    const b = bounds(room.at);
    return (b.x1 - b.x0) * (b.y1 - b.y0);
  }

  // ---- the things themselves ----

  /** Every device and light as a model in the picture, made again only when what it is or where it stands changes. */
  furnish() {
    const wanted = new Map();
    const want = (key, entity, room, level, type, at, more = {}) => wanted.set(key, { entity, room, level, type, at, sig: `${type}|${at}|${level}|${more.opening ?? ""}`, ...more });
    if (!this.symbols) {
      for (const d of this.devices) {
        const r = this.readings.get(d.entity);
        const type = r && !d.joined && !d.job && !d.bins && modelOf(d, r.icon);
        if (!type) continue;
        const shown = ["light", "lock", "climate", "cover", "camera"].includes(d.kind) || inLayer(d, this.layer) || (d.fan && this.layer === "more") || ["warning", "alarm"].includes(r.level) || this.placing;
        [d.at, ...(d.also ?? [])].forEach((at, i) => want(`${d.entity}#${i}`, d.entity, d.room, d.level, type, at, { opening: d.opening, shown, light: d.kind === "light" }));
      }
      if (!this.placing)
        for (const { level } of this.levels)
          level.fixtures.forEach((f, i) => want(`fixture:${level.id}:${i}`, f.entity ?? null, roomAt(level, f.at)?.id ?? null, level.id, modelOf({ kind: "light" }, f.icon ?? (f.fan ? "fanLight" : "light")), [...f.at, 7.5], { shown: true, light: true, name: f.name }));
    }
    for (const [key, m] of this.models)
      if (wanted.get(key)?.sig !== m.sig) {
        this.effects.drop(m.object);
        this.models.delete(key);
      }
    for (const [key, w] of wanted) {
      let m = this.models.get(key);
      if (!m) {
        m = makeModel(w.type, w.light);
        this.models.set(key, m);
        Object.assign(m, w);
        this.stand(m);
      } else Object.assign(m, w);
      m.object.visible = w.shown;
      const r = w.entity && this.readings.get(w.entity);
      const alert = r && (r.level === "alarm" || r.level === "warning" || r.level === "advisory") ? this.colors[r.level] : null;
      const on = Boolean(r && (w.light ? r.on : r.running || r.on || alert || w.type === "climate"));
      const u = m.solid.material.uniforms;
      u.day.value = this.day;
      u.power.value = on ? 0.35 + 0.65 * (w.light ? (r.brightness ?? 1) : 1) : 0;
      if (w.light && r?.color) u.glow.value.setRGB(...r.color, "srgb");
      else u.glow.value.set(alert ?? this.colors.accent);
      if (m.halo) {
        m.halo.material.uniforms.glow.value.copy(u.glow.value);
        m.halo.material.uniforms.power.value = u.power.value;
        m.halo.visible = on;
      }
      this.tinge(m);
    }
  }

  /** Under the pointer, or chosen in the list: it lights up a little. */
  tinge(m) {
    const u = m.solid.material.uniforms;
    u.tint.value.set(this.colors.accent);
    u.tintBy.value = m.entity && m.entity === this.hot ? 0.35 : m.entity && m.entity === this.picked ? 0.45 : 0;
  }

  /** Puts a model where it belongs: on the nearest wall, on its door, on the floor or under the ceiling. */
  stand(m) {
    const entry = this.levels.find((l) => l.level.id === m.level);
    if (!entry) return;
    const door = m.on === "door" && this.leaves.get(m.opening);
    if (door) {
      m.object.position.set(door.type === "slider" ? 0.1 : door.made.w - 0.26, 3.45, 0);
      return void (door.type === "door" || door.type === "slider" ? door.made.parts[0] : door.leaf).add(m.object);
    }
    const [x, y, z] = m.at;
    const room = this.rooms.get(m.room)?.room;
    let [px, py, pz] = [x, y, Math.min(z, 3.1)];
    if (m.on === "hang") pz = m.type === "fanLight" ? Math.min(z, 5.2) : Math.min(z, 4.9);
    if (m.on === "floor") pz = room?.outdoor ? -0.05 : 0;
    m.object.rotation.y = 0;
    if (m.on === "wall" || m.on === "door") {
      const wall = wallNear(entry.level, [x, y]);
      if (wall) {
        m.object.rotation.y = Math.atan2(wall.n[0], wall.n[1]);
        const near = wall.far < 3 || (m.on === "wall" && room && !room.outdoor); // indoors nothing hangs in mid-air
        if (near) [px, py] = wall.at;
        if (wall.gap && near) pz = Math.min(z, this.plan.cut + 0.35);
      }
    }
    m.object.position.set(px, pz, py);
    (room?.away ? entry.away : entry.group).add(m.object);
  }

  /** Small things are drawn larger from further away, so they can still be seen and pressed. */
  enlarge(perFoot) {
    for (const m of this.models.values()) m.object.scale.setScalar(Math.max(1, Math.min(m.on === "floor" ? 1.45 : 2.3, 13 / (perFoot * m.size)))); // what stands on the floor would soon fill the room
  }

  middleOf(m) {
    m.object.updateWorldMatrix(true, false);
    const p = m.object.localToWorld(new THREE.Vector3(0, m.mid, 0)).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height, seen: p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 };
  }

  // ---- state ----

  /** `editing`: lights without a switch come as devices too, to be moved like the rest. */
  setDevices(devices, editing = false) {
    this.devices = devices;
    this.effects.setDevices(devices);
    const wanted = new Set(devices.filter((d) => !d.joined).map((d) => d.entity));
    for (const [id, pin] of this.pins)
      if (!wanted.has(id)) {
        pin.remove();
        this.pins.delete(id);
      }
    for (const d of devices) {
      if (d.joined || this.pins.has(d.entity)) continue; // a fan with a light is on the light's symbol
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "pin";
      pin.dataset.entity = d.entity;
      pin.innerHTML = `<span><svg viewBox="0 0 24 24" aria-hidden="true"><path/></svg><b></b></span>`;
      pin.addEventListener("pointerdown", (e) => this.placing && this.drag(e, d.entity));
      pin.press = { tap: (el) => this.on.pin(d.entity, el) };
      this.overlay.append(pin);
      this.pins.set(d.entity, pin);
    }
    // A lamp that follows an entity, and every further lamp on a switch, has a dot that opens the same card.
    for (const { mark } of this.fixtures) mark.remove();
    const extra = (entity, name, at, level, room, key) => {
      const mark = document.createElement("button");
      Object.assign(mark, { type: "button", className: "pin dot", title: name, press: { tap: (el) => this.on.pin(entity, el) } });
      mark.setAttribute("aria-label", name);
      mark.innerHTML = "<span></span>";
      this.overlay.append(mark);
      return { mark, at, level, entity, room, key };
    };
    this.fixtures = editing ? [] : this.levels.flatMap(({ level }) =>
      level.fixtures.flatMap(({ at, name, entity }, i) => (entity ? [extra(entity, name, [...at, 7.5], level.id, roomAt(level, at)?.id, `fixture:${level.id}:${i}`)] : [])),
    );
    if (!editing) for (const d of devices) if (d.dot !== false) for (const [i, at] of (d.also ?? []).entries()) this.fixtures.push(extra(d.entity, this.readings?.get(d.entity)?.name ?? d.entity, [at[0], at[1], at[2] ?? d.at[2]], d.level, d.room, `${d.entity}#${i + 1}`));
    for (const chip of this.chips.values()) chip.remove();
    this.chips.clear();
    for (const sign of this.signs.values()) sign.remove();
    this.signs.clear();
    for (const { room } of this.rooms.values()) {
      const chip = document.createElement("button");
      chip.type = "button";
      chip.className = "chip";
      chip.press = { tap: () => this.on.room(room.id) };
      this.overlay.append(chip);
      this.chips.set(room.id, chip);
      if (!room.away) continue;
      const sign = document.createElement("button");
      sign.type = "button";
      sign.className = "sign";
      sign.textContent = room.name;
      sign.press = { tap: () => this.on.room(room.id) };
      this.overlay.append(sign);
      this.signs.set(room.id, sign);
    }
  }

  /** `readings`: entity -> reading. `tints`: room id -> {color, by} for the climate layer. */
  update({ readings, day, layer, focus, placing, tints, colors, alarms = [], weather = null, sun = null, props = [], still = false, works = new Map(), picked = null, symbols = false }) {
    const moved = focus.level !== this.focus.level || focus.room !== this.focus.room || focus.yard !== this.focus.yard;
    this.still = still || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    day *= 1 - 0.3 * (weather?.cloud ?? 0);
    Object.assign(this, { readings, day, layer, focus, placing, colors, works, picked, symbols });
    this.effects.update({ readings, day, colors, weather, still: this.still });
    this.sky.value.set(weather?.cloud ?? 0, weather?.fog ?? 0, weather?.snow ? 1 : 0);
    this.setAlarms(alarms);
    this.setSun(sun);
    this.setProps(props);

    const lit = new Map();
    for (const d of this.devices) {
      const r = readings.get(d.entity);
      if (d.kind !== "light" || !r?.on) continue;
      const room = this.rooms.get(d.room)?.room;
      const key = !room || (room.outdoor && !room.away) ? `outside:${d.level}` : d.room;
      lit.set(key, [...(lit.get(key) ?? []), ...[d.at, ...(d.also ?? [])].map((at) => ({ d: { at, reach: d.reach }, r }))]);
    }
    // Fixtures wired to a switch shine with it.
    for (const { level } of this.levels)
      for (const f of level.fixtures) {
        const r = f.entity && readings.get(f.entity);
        if (!r?.on) continue;
        const room = roomAt(level, f.at);
        const key = !room || (room.outdoor && !room.away) ? `outside:${level.id}` : room.id;
        lit.set(key, [...(lit.get(key) ?? []), { d: { at: [...f.at, 7] }, r: { color: r.color ?? [1, 0.84, 0.62], brightness: r.brightness ?? 1 } }]);
      }
    for (const { mark, entity } of this.fixtures) {
      const r = readings.get(entity);
      mark.classList.toggle("on", Boolean(r?.on));
      mark.classList.toggle("missing", Boolean(r?.missing));
      mark.classList.toggle("picked", entity === picked);
      mark.dataset.work = works.get(entity)?.level ?? "";
    }
    const apply = (material, list = []) => {
      const { lights, glow } = material.uniforms;
      // Past the limit the rest share the last slots' brightness, so a bright room still looks bright.
      const more = Math.max(1, list.length / MAX_LIGHTS);
      for (let i = 0; i < MAX_LIGHTS; i++) {
        const item = list[Math.floor(i * more)];
        if (!item || i >= list.length) {
          glow.value[i].set(0, 0, 0);
          continue;
        }
        const { d, r } = item;
        const c = new THREE.Color().setRGB(...r.color, "srgb");
        const power = (0.25 + 0.75 * r.brightness) * 1.5 * more;
        lights.value[i].set(d.at[0], Math.min(d.at[2], 7), d.at[1], d.reach ?? 26);
        glow.value[i].set(c.r * power, c.g * power, c.b * power);
      }
    };
    const cap = new THREE.Color(colors.cap);
    for (const entry of this.levels) {
      const outside = lit.get(`outside:${entry.level.id}`);
      for (const [m, list] of [[entry.outside, outside], ...entry.pads.map(({ pad, room }) => [pad, room ? lit.get(room) : outside])]) {
        apply(m, list);
        m.uniforms.day.value = day;
        m.uniforms.capColor.value.copy(cap);
      }
    }
    for (const [id, { room, level, material, line }] of this.rooms) {
      apply(material, room.outdoor && !room.away ? lit.get(`outside:${level.level.id}`) : lit.get(id));
      const u = material.uniforms;
      u.day.value = day;
      u.capColor.value.copy(cap);
      u.lift.value = focus.room === id ? 0.07 : 0;
      const worst = this.troubles.get(id)?.level;
      const urgent = worst === "alarm" || worst === "warning";
      const tint = urgent ? { color: colors[worst], by: worst === "alarm" ? 0.26 : 0.14 } : tints?.get(id);
      u.tintBy.value = tint?.by ?? 0;
      if (tint) u.tint.value.set(tint.color);
      line.visible = focus.room === id || urgent;
      line.material.color.set(urgent ? colors[worst] : colors.accent);
    }

    const state = new Map();
    for (const d of this.devices) {
      if (!d.opening || d.kind === "lock") continue;
      const r = readings.get(d.entity);
      const before = state.get(d.opening);
      if (r && !(before?.on && !r.on)) state.set(d.opening, r);
    }
    for (const [id, l] of this.leaves) {
      const r = state.get(id);
      if (!l.free) {
        l.want = r?.on ? (r.position ?? 1) : 0;
        if (this.still || !l.known) l.open = l.want; // the first time it's simply as it is
        l.known = Boolean(r) || l.known;
        this.swing(l);
      }
      const say = r?.on && (this.layer === "security" || l.type === "window"); // open: in the Security view it also says so
      for (const m of l.made.materials) {
        m.uniforms.day.value = day;
        m.uniforms.tint.value.set(colors.advisory);
        m.uniforms.tintBy.value = say ? 0.35 : 0;
      }
    }
    for (const entry of this.levels) {
      entry.group.visible = !focus.level || focus.level === entry.level.id;
      entry.away.visible = focus.level === entry.level.id || this.rooms.get(focus.room)?.level === entry;
    }
    this.furnish();
    this.dress();
    if (moved) this.fit(true);
    this.draw();
  }

  /** Sunlight on what is outdoors, and through the windows onto the floors. */
  setSun(sun) {
    const k = sun?.strength ?? 0;
    this.sun.value.set(...(sun?.to ? [sun.to[0], sun.to[2], sun.to[1]] : [0, 1, 0]));
    this.sunColor.value.set(...(sun?.color ?? [0, 0, 0]).map((c) => c * k * 0.42));
    const shine = sun?.to && k > 0.05 ? sun : null;
    const key = shine ? shine.to.map((v) => v.toFixed(2)).join() : "";
    if (key !== this.beamsKey) {
      this.beamsKey = key;
      for (const m of this.beams) {
        m.removeFromParent();
        m.geometry.dispose();
        m.material.dispose();
      }
      this.beams = [];
      for (const { level, group, away } of shine ? this.levels : [])
        for (const { room, at } of sunbeams(level, shine)) {
          const flat = at.map(([x, y]) => new THREE.Vector2(x, y));
          const pos = THREE.ShapeUtils.triangulateShape(flat, []).flatMap((t) => t.flatMap((i) => [at[i][0], 0.07, at[i][1]]));
          const g = new THREE.BufferGeometry();
          g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
          const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: 2 })); // 2: light adds up
          (this.rooms.get(room).room.away ? away : group).add(mesh);
          this.beams.push(mesh);
        }
    }
    for (const m of this.beams) {
      m.material.color.setRGB(...sun.color, "srgb");
      m.material.opacity = 0.34 * k;
    }
  }

  /** Things that come and go: a basket of clean laundry, the bins on the evening before pickup. */
  setProps(props) {
    const key = JSON.stringify(props);
    if (key === this.propsKey) return;
    this.propsKey = key;
    for (const m of this.props) {
      m.removeFromParent();
      m.geometry.dispose();
    }
    this.props = props.flatMap(({ kind, room: id, at }) => {
      const hit = this.rooms.get(id);
      if (!hit) return [];
      const [x, y] = at ?? middle(hit.room);
      const box = (dx, dy, w, d, z, h, color) => boxQuads(x + dx - w / 2, y + dy - d / 2, w, d, z, z + h, color);
      const quads =
        kind === "bin"
          ? [...box(0, 0, 2.1, 2.3, 0.2, 3.1, "#3f5f4a"), ...box(0, 0.1, 2.4, 2.7, 3.3, 0.25, "#2f4838"), ...box(0, -1.3, 1.9, 0.25, 0, 0.7, "#26292b")]
          : [...box(0, 0, 2.3, 1.6, 0, 1.1, "#d8d2c4"), ...box(-0.5, 0.1, 1.1, 1.2, 1.1, 0.35, "#7e9fc4"), ...box(0.55, -0.1, 0.9, 1.1, 1.1, 0.5, "#e9e6e0"), ...box(0.1, 0.25, 0.7, 0.7, 1.4, 0.3, "#c77f6b")];
      const mesh = this.mesh(quads, hit.material);
      (hit.room.away ? hit.level.away : hit.level.group).add(mesh);
      return [mesh];
    });
  }

  swing(l) {
    poseLeaf(l.made, l.type, l.open, l.side);
  }

  /** One marker a room for what's wrong in it: the worst one's name, and how many there are. */
  setAlarms(alarms) {
    this.troubles = new Map();
    const order = { alarm: 0, warning: 1 }; // what is only good to know is in the list
    for (const a of alarms) {
      if (!this.rooms.has(a.room) || !(a.level in order)) continue;
      const t = this.troubles.get(a.room);
      if (!t) this.troubles.set(a.room, { level: a.level, at: a.at, first: a, count: 1 });
      else {
        t.count += 1;
        if (order[a.level] < order[t.level]) Object.assign(t, { level: a.level, at: a.at, first: a });
      }
    }
    for (const [id, el] of this.beacons)
      if (!this.troubles.has(id)) {
        el.remove();
        this.beacons.delete(id);
      }
    for (const [id, t] of this.troubles) {
      let el = this.beacons.get(id);
      if (!el) {
        el = document.createElement("button");
        el.type = "button";
        el.className = "beacon";
        el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS.alert}"/></svg><span></span>`;
        el.press = { tap: () => this.on.alarm(id) };
        this.overlay.append(el);
        this.beacons.set(id, el);
      }
      el.dataset.level = t.level;
      write(el.querySelector("span"), `${t.first.system}${t.count > 1 ? ` +${t.count - 1}` : ""}`);
      const label = `${this.rooms.get(id).room.name}, ${t.level}: ${t.first.system}, ${t.first.message}${t.count > 1 ? ` and ${t.count - 1} more` : ""}`;
      el.title = label;
      el.setAttribute("aria-label", label);
    }
  }

  /** What each pin and room chip says and looks like. Where they are is decided on every frame. */
  dress() {
    for (const d of this.devices) {
      const pin = this.pins.get(d.entity);
      const r = this.readings.get(d.entity);
      if (!pin || !r) continue;
      pin.querySelector("path").setAttribute("d", ICONS[r.icon] ?? ICONS.sensor);
      pin.classList.toggle("on", r.on);
      pin.classList.toggle("light", d.kind === "light");
      pin.classList.toggle("running", Boolean(r.running || r.fan?.on || (d.kind === "fan" && r.on)));
      pin.classList.toggle("moved", d.kind === "motion" && r.on);
      pin.classList.toggle("missing", r.missing);
      pin.classList.toggle("placing", this.placing);
      pin.classList.toggle("picked", d.entity === this.picked);
      pin.dataset.work = (this.works.get(d.entity) ?? this.works.get(d.fan))?.level ?? "";
      pin.dataset.level = r.level;
      pin.classList.toggle("dot", !this.placing); // symbols are only for editing, to tell them apart
      const label = `${r.name}: ${this.works.get(d.entity)?.text ?? r.text}`;
      pin.title = label;
      pin.setAttribute("aria-label", label);
      if (r.color && r.on) pin.style.setProperty("--glow", `rgb(${r.color.map((c) => Math.round(c * 255)).join(" ")})`);
    }
    for (const [id, chip] of this.chips) {
      const here = this.devices.filter((d) => d.room === id);
      const { room } = this.rooms.get(id);
      const text = this.summary(room, here);
      write(chip, text);
      chip.dataset.empty = text === "" ? "1" : "";
      chip.title = text ? `${room.name}: ${text}` : room.name;
      chip.setAttribute("aria-label", chip.title);
    }
  }

  /** A room's number in the views that are about one. */
  summary(room, devices) {
    if (this.layer === "climate") {
      const t = roomClimate(room, devices, this.readings);
      return t ? `${Math.round(t.value)}°` : "";
    }
    if (this.layer === "power") {
      const w = roomWatts(devices, this.readings);
      return w === null ? "" : wattText(w);
    }
    return "";
  }

  /** Does it have a dot in this view? Only what can be worked has one; Home shows them all. */
  dotted(d) {
    return worked(d) && (this.layer === "lights" || inLayer(d, this.layer));
  }

  // ---- looking ----

  /** Levels sit next to each other in the rows that show them largest, so nothing hides a light. */
  arrange(facing = this.facing) {
    if (!this.levels || !this.width) return;
    this.facing = facing;
    // In rows along the house, the first level furthest away. From a corner the whole sheet of them is seen at a slant.
    const from = Math.abs(facing) > Math.PI / 2 ? Math.PI : 0;
    const [cos, sin] = [Math.cos(from), Math.sin(from)];
    const [level, slant] = [Math.abs(Math.cos(facing - from)), Math.abs(Math.sin(facing - from))];
    const short = slant > 0.1 ? 0.58 : 0.85; // seen at an angle, depth looks shorter
    // Each level's extent as it is seen from there: from left to right, and from far to near.
    const seen = new Map(
      this.levels.map((entry) => {
        const { x0, x1, y0, y1 } = entry.b;
        const corners = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
        const side = corners.map(([x, y]) => x * cos - y * sin);
        const deep = corners.map(([x, y]) => x * sin + y * cos);
        return [entry, { left: Math.min(...side), far: Math.min(...deep), size: [Math.max(...side) - Math.min(...side), Math.max(...deep) - Math.min(...deep)] }];
      })
    );
    const size = (entry) => seen.get(entry).size;
    let best = null;
    // Every way to cut the list of levels into rows; homes have few levels.
    for (let cuts = 0; cuts < 2 ** (this.levels.length - 1); cuts++) {
      const rows = [[]];
      this.levels.forEach((entry, i) => {
        if (i && cuts & (1 << (i - 1))) rows.push([]);
        rows.at(-1).push(entry);
      });
      const across = Math.max(...rows.map((r) => r.reduce((s, e) => s + size(e)[0] + GAP, -GAP)));
      const down = rows.reduce((s, r) => s + Math.max(...r.map((e) => size(e)[1])) + GAP, -GAP);
      const scale = Math.min(this.width / (across * level + down * slant), this.height / ((across * slant + down * level) * short));
      if (!best || scale > best.scale) best = { rows, scale };
    }
    let y = 0;
    for (const row of best.rows) {
      const across = row.reduce((s, e) => s + size(e)[0] + GAP, -GAP);
      const deep = Math.max(...row.map((e) => size(e)[1]));
      let x = -across / 2;
      for (const entry of row) {
        const { left, far } = seen.get(entry);
        const [side, near] = [x - left, y + deep / 2 - far - size(entry)[1] / 2];
        entry.spot = new THREE.Vector3(side * cos + near * sin, 0, near * cos - side * sin);
        x += size(entry)[0] + GAP;
      }
      y += deep + GAP;
    }
    this.wide = this.width >= this.height * 1.05;
  }

  /** The levels to their places, or `part` of the way there from where they were. */
  settle(from = null, part = 1) {
    for (const entry of this.levels) entry.group.position.copy(from ? from.get(entry).clone().lerp(entry.spot, part) : entry.spot);
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h || (w === this.width && h === this.height)) return;
    const first = !this.width;
    [this.width, this.height] = [w, h];
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.arrange();
    this.settle();
    if (first || !this.touched) this.fit(false);
    this.draw(true);
    if (first) this.on.shown(); // the theme's colours can only be read once the card is on the page
  }

  /** Look at the focused room, level or the whole house from the chosen angle. */
  fit(smooth) {
    if (!this.levels || !this.width) return;
    const points = [];
    const room = this.rooms.get(this.focus.room);
    const angle = ANGLES[this.angle];
    const were = new Map(this.levels.map((entry) => [entry, entry.group.position.clone()]));
    this.arrange(angle?.turn ?? 0);
    for (const entry of this.levels) {
      if (!entry.group.visible || (room && room.level !== entry)) continue;
      const yard = this.focus.yard && !room && this.plan.grade?.yard?.at;
      const b = yard ? { x0: yard[0], y0: yard[1], x1: yard[2], y1: yard[3] } : this.focus.level && this.width < 700 ? bounds(entry.level.rooms.filter((r) => !r.away).flatMap((r) => r.at)) : entry.b; // on a phone the rooms, not the roofs around them
      const m = room ? 3 : 0;
      const list = room ? room.room.at : [[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]];
      for (const [x, y] of list) {
        const cx = list.reduce((s, p) => s + p[0], 0) / list.length;
        const cy = list.reduce((s, p) => s + p[1], 0) / list.length;
        const p = [x + Math.sign(x - cx) * m, y + Math.sign(y - cy) * m];
        for (const z of [0, this.plan.cut]) points.push(v3([...p, z]).add(entry.spot));
      }
    }
    if (!points.length) return;
    const tilt = angle?.tilt ?? (this.wide ? USUAL : 0.59);
    const pitch = Math.PI / 2 - tilt; // radians above the horizon
    const spread = !this.focus.level && !room && this.levels.length > 1;
    const turn = angle ? angle.turn : spread ? -0.16 : this.wide ? -0.34 : -0.2;
    const back = new THREE.Vector3(Math.sin(turn) * Math.cos(pitch), Math.sin(pitch), Math.cos(turn) * Math.cos(pitch));
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const pads = { left: 16, right: 62, top: this.plan.standIn ? 92 : 64, bottom: 70 }; // room for the buttons drawn over the picture
    const lens = angle?.lens ?? 26;
    const ty = Math.tan((lens * Math.PI) / 360);
    const tx = ty * this.camera.aspect;
    const usableX = 1 - (pads.left + pads.right) / this.width;
    const usableY = Math.max(0.4, 1 - (pads.top + pads.bottom) / this.height);
    const box = new THREE.Box3().setFromPoints(points);
    const target = box.getCenter(new THREE.Vector3());
    let distance = 10;
    for (let pass = 0; pass < 6; pass++) {
      distance = 10;
      for (const p of points) {
        const q = p.clone().sub(target);
        distance = Math.max(distance, q.dot(back) + Math.abs(q.dot(right)) / (tx * usableX), q.dot(back) + Math.abs(q.dot(up)) / (ty * usableY));
      }
      // Centre what is seen, not the box: near corners look bigger than far ones.
      const span = (axis) => {
        const s = points.map((p) => p.clone().sub(target)).map((q) => q.dot(axis) / (distance - q.dot(back)));
        return ((Math.min(...s) + Math.max(...s)) / 2) * distance;
      };
      target.addScaledVector(right, span(right)).addScaledVector(up, span(up));
    }
    // The space for buttons is wider at the right and taller at the bottom: shift the picture by half the difference.
    target.addScaledVector(right, ((pads.right - pads.left) / this.width) * tx * distance);
    target.addScaledVector(up, (-(pads.bottom - pads.top) / this.height) * ty * distance);
    distance *= ty / Math.tan((26 * Math.PI) / 360); // as the controls count it, the same for every lens
    this.controls.minDistance = 22;
    this.controls.maxDistance = distance * 1.6 + 60;
    this.controls.bounds = this.ground().expandByPoint(target).expandByScalar(6);
    this.touch(false);
    const to = { target, distance, turn, tilt, lens };
    if (smooth) this.controls.glide(to, (part) => this.settle(were, part));
    else {
      this.controls.halt();
      this.settle();
      this.controls.set(to);
    }
    this.draw();
  }

  /** Into one room from nearby and above, for the realistic look: its walls stand at full height there. */
  lookInto(id) {
    const hit = this.rooms.get(id);
    if (!hit || !this.width) return;
    const { x0, x1, y0, y1 } = bounds(hit.room.at), w = x1 - x0, d = y1 - y0, narrow = this.width < 700, home = hit.level.spot;
    this.touch(true);
    this.controls.minDistance = 7;
    const target = new THREE.Vector3(home.x + (x0 + x1) / 2, home.y + 2, home.z + (y0 + y1) / 2 - 0.6);
    this.controls.glide({ target, distance: narrow ? w * 2.6 + d * 1.1 + 15 : Math.hypot(w, d) * 1.6 + 13, turn: -0.3, tilt: 0.7, lens: 26 });
  }

  /** Everything in the picture, seen from above: how far it can be moved. */
  ground() {
    const box = new THREE.Box3();
    for (const { level, group, spot, away } of this.levels) {
      if (!group.visible) continue;
      const yard = away.visible && !level.depth && level.ground !== false && this.plan.grade?.yard?.at;
      if (yard) for (const k of [0, 2]) box.expandByPoint(v3([yard[k], yard[k + 1], 0]).add(spot));
      for (const room of level.rooms) if (!this.hiddenAway(room.id)) for (const [x, y] of room.at) box.expandByPoint(v3([x, y, 0]).add(spot));
    }
    return box;
  }

  /** The buttons over the picture: nearer, further, a part of a turn. */
  nudge(by) {
    this.controls.nudge(by);
  }

  touch(yes) {
    if (Boolean(this.touched) === yes) return;
    this.touched = yes;
    this.on.touched(yes);
  }

  /** Looks from another of the ANGLES, and stays at it. `free` changes nothing yet: from there on it can be turned. */
  setAngle(angle) {
    this.angle = angle;
    this.controls.locked = Boolean(ANGLES[angle]);
    if (!this.levels || !this.width) return;
    if (ANGLES[angle]) return this.fit(true);
    this.controls.settle();
    this.settle();
    this.touch(true);
    this.controls.glide({ ...this.controls.view(), lens: 26 });
  }

  draw(now) {
    if (this.gone) return;
    this.dirty = true;
    if (now) {
      cancelAnimationFrame(this.frame);
      this.frame = null;
      this.paint(performance.now());
    } else this.next();
  }

  next() {
    this.frame ??= requestAnimationFrame((t) => this.paint(t));
  }

  /** Doors on their way, and rooms with an alarm that breathe. */
  motion(seconds) {
    let busy = false;
    for (const l of this.leaves.values()) {
      if (l.open === l.want || l.want === undefined) continue;
      const by = seconds * (l.type === "garage" ? 0.45 : 1.8);
      l.open = Math.abs(l.want - l.open) <= by ? l.want : l.open + Math.sign(l.want - l.open) * by;
      this.swing(l);
      busy ||= l.open !== l.want;
    }
    for (const [id, t] of this.troubles) {
      if (t.level !== "alarm" && t.level !== "warning") continue;
      const { level, material } = this.rooms.get(id);
      material.uniforms.tintBy.value = t.level === "alarm" ? 0.36 + 0.2 * Math.sin(this.effects.clock.value * 4.2) : 0.14 + 0.08 * Math.sin(this.effects.clock.value * 2);
      busy ||= level.group.visible;
    }
    return busy;
  }

  paint(now = performance.now()) {
    this.frame = null;
    if (!this.width || !this.levels || !this.readings) return;
    // What moves by itself is drawn 30 times a second at most, and fewer on a slow screen; a hand on the picture always at once.
    const passed = now - (this.last ?? now - 33);
    if (!this.dirty && passed < (this.pace ?? 30)) return this.next();
    if (!this.dirty && passed > 250) this.pace = this.pace ?? 30; // it had stopped: says nothing about its speed
    else if (!this.dirty) {
      this.slow = 0.95 * (this.slow ?? 33) + 0.05 * passed;
      if (this.slow > 60) this.pace = 125;
    }
    this.last = now;
    const looked = this.dirty;
    this.dirty = false;
    const seconds = Math.min(0.1, passed / 1000);
    let busy = false;
    if (!this.still) {
      this.effects.step(seconds);
      busy = this.motion(seconds) || this.effects.moving;
      this.flash.value = this.effects.flash;
    }
    if (busy && !this.away && !this.gone) this.next();
    const far = this.camera.position.distanceTo(this.controls.target);
    const clear = far * (1 - 1.5 * Math.tan((this.camera.fov * Math.PI) / 360)); // what stands well before the spot looked at
    const ahead = this.camera.getWorldDirection(new THREE.Vector3());
    for (const tree of this.trees) {
      const { center, radius } = tree.geometry.boundingSphere;
      tree.visible = tree.localToWorld(center.clone()).sub(this.camera.position).dot(ahead) - radius > clear;
    }
    if (looked) this.placePins(); // before drawing: it also sizes the models
    if (this.painter) this.painter.paint(this.scene, this.camera);
    else this.renderer.render(this.scene, this.camera);
  }

  /** Whether a room across the yard is left out of the picture, as it is when all levels are shown. */
  hiddenAway(id) {
    const hit = this.rooms.get(id);
    return Boolean(hit?.room.away && !hit.level.away.visible);
  }

  toScreen(at, group) {
    const p = v3(at).add(group.position).project(this.camera);
    return { x: ((p.x + 1) / 2) * this.width, y: ((1 - p.y) / 2) * this.height, seen: p.z < 1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05 };
  }

  placePins() {
    const target = this.controls.target;
    const distance = this.camera.position.distanceTo(target);
    const perFoot = this.height / (2 * distance * Math.tan((this.camera.fov * Math.PI) / 360));
    const near = (this.near = perFoot > 7.5 || (this.placing && Boolean(this.focus.level || this.focus.room)));
    const put = (el, s) => {
      el.hidden = !s.seen;
      if (s.seen) el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
    };
    this.enlarge(perFoot);
    this.overlay.style.setProperty("--dot", `${Math.max(8, Math.min(14, 5 + perFoot)).toFixed(1)}px`); // smaller from far away, so they don't cover what they are on
    const spots = [];
    // In a room only its own devices, so nothing next door is pressed by mistake.
    const indoors = (room) => this.focus.yard && !this.focus.room && !this.placing && !this.rooms.get(room)?.room.outdoor; // in the yard, what is out there
    const other = (room) => (this.focus.room && !this.placing && room !== this.focus.room) || indoors(room);
    const spot = (el, d, key) => {
      const group = this.levels.find((l) => l.level.id === d.level)?.group;
      const model = !this.placing && this.models.get(key);
      const wanted = this.placing ? near && (inLayer(d, this.layer) || (d.fan && this.layer === "more") || this.focus.room === d.room) : d.dotted;
      const s = group?.visible && !other(d.room) && !this.hiddenAway(d.room) && wanted && (model && this.seen(model.object) ? this.middleOf(model) : this.toScreen([d.at[0], d.at[1], d.opening && !this.placing ? 2 : this.symbols ? d.at[2] : Math.min(d.at[2], this.plan.cut)], group)); // a door is pressed in its middle
      if (s?.seen) spots.push({ el, s, x: s.x, y: s.y, half: this.placing ? 15 : 7 });
      else el.hidden = true;
    };
    for (const d of this.devices) if (this.pins.has(d.entity)) spot(this.pins.get(d.entity), { ...d, dotted: this.dotted(d) }, `${d.entity}#0`);
    const byEntity = new Map(this.devices.map((d) => [d.entity, d]));
    for (const f of this.fixtures) spot(f.mark, { ...f, kind: "light", dotted: this.dotted(byEntity.get(f.entity) ?? { entity: f.entity, kind: "light" }) }, f.key);
    if (!this.placing) apart(spots, 15);
    for (const a of spots) {
      put(a.el, a.s);
      if (this.placing) continue;
      // As easy to hit as there is room for: up to half way to the next one.
      let free = 44;
      for (const b of spots) if (b !== a) free = Math.min(free, Math.max(Math.abs(a.s.x - b.s.x), Math.abs(a.s.y - b.s.y)));
      a.el.style.setProperty("--hit", `${Math.max(16, Math.round(free))}px`);
    }
    for (const [id, chip] of this.chips) {
      const { room, level } = this.rooms.get(id);
      if (this.placing || !level.group.visible || this.hiddenAway(id) || chip.dataset.empty || indoors(id) || (this.focus.room && this.focus.room !== id)) {
        chip.hidden = true;
        continue;
      }
      room.middle ??= middle(room);
      put(chip, this.toScreen([...room.middle, 1], level.group));
    }
    for (const [id, el] of this.beacons) {
      const { room, level } = this.rooms.get(id);
      if (!level.group.visible || this.hiddenAway(id) || this.placing) {
        el.hidden = true;
        continue;
      }
      room.middle ??= middle(room);
      const at = (near && this.troubles.get(id).at) || room.middle;
      const s = this.toScreen([at[0], at[1], near ? 4 : 2], level.group);
      el.hidden = !s.seen;
      const half = s.seen ? el.offsetWidth / 2 + 6 : 0;
      if (s.seen) el.style.transform = `translate(${Math.max(half, Math.min(this.width - half, s.x)).toFixed(1)}px, ${(s.y - 16).toFixed(1)}px) translate(-50%, -100%)`;
    }
    // A building across the yard is usually out of the picture: a sign at the edge points to it.
    for (const [id, sign] of this.signs) {
      const { room, level } = this.rooms.get(id);
      room.middle ??= middle(room);
      const s = this.toScreen([...room.middle, 1], level.group);
      sign.hidden = this.focus.room !== null || !level.group.visible || this.hiddenAway(id) || s.seen;
      if (sign.hidden) continue;
      sign.dataset.side = s.x < this.width / 2 ? "left" : "right"; // before measuring: it adds the arrow
      const [hw, hh] = [sign.offsetWidth / 2 + 10, sign.offsetHeight / 2];
      const x = Math.max(hw, Math.min(this.width - hw, s.x));
      const y = Math.max(hh + 112, Math.min(this.height - hh - 72, s.y));
      sign.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
    }
  }

  // ---- pointing ----

  rayAt(clientX, clientY) {
    const box = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - box.left) / box.width) * 2 - 1, 1 - ((clientY - box.top) / box.height) * 2), this.camera);
    return ray;
  }

  /** The device under the finger: its model, the nearest one a finger's width away, its door or its blades. Only close
   *  up: from far away they are too small to mean. */
  thingAt(clientX, clientY) {
    if (!this.near || this.placing) return null;
    const mine = ({ room, opening }) => !this.focus.room || room === this.focus.room || Boolean(this.leaves.get(opening)?.rooms.includes(this.focus.room)); // a door is of both its rooms
    const ray = this.rayAt(clientX, clientY);
    const nearest = (things) => {
      let best = null;
      for (const [object, entity] of things) {
        const hit = this.seen(object) && ray.intersectObject(object, true)[0];
        if (hit && (!best || hit.distance < best.distance)) best = { entity, distance: hit.distance };
      }
      return best?.entity ?? null;
    };
    const models = [...this.models.values()].filter((m) => m.entity && mine(m) && this.seen(m.object));
    const direct = nearest(models.map((m) => [m.solid, m.entity]));
    if (direct) return direct;
    const box = this.canvas.getBoundingClientRect();
    let best = null;
    for (const m of models) {
      const s = this.middleOf(m);
      const far = Math.hypot(s.x + box.left - clientX, s.y + box.top - clientY);
      if (s.seen && far < 20 && (!best || far < best.far)) best = { far, entity: m.entity };
    }
    if (best) return best.entity;
    const things = [];
    for (const d of this.devices) {
      if (!mine(d)) continue;
      const leaf = d.opening && d.kind !== "lock" && this.leaves.get(d.opening)?.leaf;
      if (leaf) things.push([leaf, d.entity]);
      const fan = this.effects.fans.get(d.entity)?.object;
      if (fan) things.push([fan, d.entity]);
    }
    return nearest(things);
  }

  seen(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false;
    return true;
  }

  /** A door that isn't tied to anything opens and closes in the picture only. */
  swingAt(clientX, clientY) {
    if (!this.near || this.placing) return false;
    const ray = this.rayAt(clientX, clientY);
    let best = null;
    for (const l of this.leaves.values()) {
      const hit = l.free && this.seen(l.leaf) && ray.intersectObject(l.leaf, true)[0];
      if (hit && (!best || hit.distance < best.distance)) best = { l, distance: hit.distance };
    }
    if (!best) return false;
    const { l } = best;
    l.want = l.want ? 0 : 1;
    if (this.still) this.swing(Object.assign(l, { open: l.want }));
    this.draw();
    return true;
  }

  point(entity) {
    if (entity === this.hot) return;
    this.hot = entity;
    const r = entity && this.readings.get(entity);
    this.canvas.style.cursor = entity ? "pointer" : "";
    this.canvas.title = r ? `${r.name}: ${r.text}` : "";
    for (const m of this.models.values()) this.tinge(m);
    this.draw();
  }

  floorAt(clientX, clientY, only) {
    const ray = this.rayAt(clientX, clientY);
    const hit = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3());
    if (!hit) return null;
    for (const { level, group } of this.levels) {
      if (!group.visible || (only && level.id !== only)) continue;
      const at = [hit.x - group.position.x, hit.z - group.position.z];
      const rooms = level.rooms.filter((r) => inside(at, r.at) && !this.hiddenAway(r.id));
      const room = rooms.find((r) => !r.outdoor) ?? rooms[0];
      if (room) return { level, room, at };
    }
    return null;
  }

  drag(event, entity) {
    if (event.button) return;
    const pin = this.pins.get(entity);
    const device = this.devices.find((d) => d.entity === entity);
    pin.setPointerCapture(event.pointerId);
    pin.classList.add("held");
    // The pin floats above the floor: keep the finger's offset from the floor under it.
    const group = this.levels.find((l) => l.level.id === device.level).group;
    const foot = this.toScreen([device.at[0], device.at[1], 0], group);
    const box = this.canvas.getBoundingClientRect();
    const off = [foot.x + box.left - event.clientX, foot.y + box.top - event.clientY];
    let last = null;
    let started = false;
    const start = [event.clientX, event.clientY];
    const move = (e) => {
      if (!started && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 5) return; // a tap, not a move
      started = true;
      const hit = this.floorAt(e.clientX + off[0], e.clientY + off[1], device.level);
      if (!hit) return;
      last = hit;
      device.at = [round(hit.at[0]), round(hit.at[1]), device.at[2]];
      device.room = hit.room.id;
      const model = this.models.get(`${entity}#0`);
      if (model) this.stand(Object.assign(model, { at: device.at, room: device.room, level: device.level }));
      this.draw();
    };
    const end = () => {
      pin.removeEventListener("pointermove", move);
      pin.classList.remove("held");
      if (last) this.on.moved(entity, { at: device.at, room: device.room, level: device.level });
    };
    pin.addEventListener("pointermove", move);
    pin.addEventListener("pointerup", end, { once: true });
    pin.addEventListener("pointercancel", end, { once: true });
  }
}
function boxQuads(x, y, w, d, z0, z1, color) {
  const [X, Y] = [x + w, y + d];
  return [
    [[[x, y, z1], [X, y, z1], [X, Y, z1], [x, Y, z1]], [0, 0, 1]],
    [[[x, y, z0], [X, y, z0], [X, y, z1], [x, y, z1]], [0, -1, 0]],
    [[[x, Y, z0], [X, Y, z0], [X, Y, z1], [x, Y, z1]], [0, 1, 0]],
    [[[x, y, z0], [x, Y, z0], [x, Y, z1], [x, y, z1]], [-1, 0, 0]],
    [[[X, y, z0], [X, Y, z0], [X, Y, z1], [X, y, z1]], [1, 0, 0]],
  ].map(([p, n]) => ({ p, n, color }));
}
const round = (v) => Math.round(v * 4) / 4;

/** Symbols that lie on top of each other move just far enough to press each one, and never far from their place. */
function apart(spots, tall = 32) {
  for (let pass = 0; pass < 8; pass++)
    for (let i = 0; i < spots.length; i++)
      for (let j = i + 1; j < spots.length; j++) {
        const [a, b] = [spots[i], spots[j]];
        const [dx, dy] = [b.s.x - a.s.x, b.s.y - a.s.y];
        const [ox, oy] = [a.half + b.half + 2 - Math.abs(dx), tall - Math.abs(dy)];
        if (ox <= 0 || oy <= 0) continue;
        if (ox < oy) {
          const by = ((dx < 0 ? -1 : 1) * ox) / 2;
          a.s.x -= by;
          b.s.x += by;
        } else {
          const by = ((dy < 0 ? -1 : 1) * oy) / 2;
          a.s.y -= by;
          b.s.y += by;
        }
      }
  for (const p of spots) {
    const far = Math.hypot(p.s.x - p.x, p.s.y - p.y);
    if (far > 44) (p.s.x = p.x + ((p.s.x - p.x) * 44) / far), (p.s.y = p.y + ((p.s.y - p.y) * 44) / far);
  }
}
