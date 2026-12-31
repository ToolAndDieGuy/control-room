// The things in the picture as what they are: lamps, fans, doors, locks, a thermostat on the wall. They are pressed
// themselves, so they are drawn a little larger than life when the house is far away.
// Everything is built from boxes, turned shapes and rods, in feet: x to the right, y away from the wall, z up.
import * as THREE from "../vendor/three.js";

const WHITE = "#e9e7e2", CREAM = "#f0e4c9", METAL = "#4c4a47", BRASS = "#a98c55", STEEL = "#a9aeb1", BLACK = "#24272a", WOOD = "#7a5a3e", GLASS = "#dfe7ea", GREEN = "#3f6b46";

class Shape {
  pos = [];
  nor = [];
  tone = [];
  lit = [];

  tri(points, normals, color, lit) {
    const c = new THREE.Color(color);
    points.forEach((p, i) => {
      this.pos.push(p[0], p[2], p[1]);
      const n = normals[i] ?? normals[0];
      this.nor.push(n[0], n[2], n[1]);
      this.tone.push(c.r, c.g, c.b);
      this.lit.push(lit);
    });
  }

  quad([a, b, c, d], n, color, lit = 0) {
    const [na, nb, nc, nd] = n.length === 4 ? n : [n[0], n[0], n[0], n[0]];
    this.tri([a, b, c], [na, nb, nc], color, lit);
    this.tri([a, c, d], [na, nc, nd], color, lit);
  }

  /** A box by its middle (x, y) and its underside (z). */
  box(x, y, z, w, d, h, color, lit = 0) {
    const [x0, x1, y0, y1, z0, z1] = [x - w / 2, x + w / 2, y - d / 2, y + d / 2, z, z + h];
    this.quad([[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [[0, 0, 1]], color, lit);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [[0, 0, -1]], color, lit);
    this.quad([[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[0, -1, 0]], color, lit);
    this.quad([[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [[0, 1, 0]], color, lit);
    this.quad([[x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1]], [[-1, 0, 0]], color, lit);
    this.quad([[x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]], [[1, 0, 0]], color, lit);
    return this;
  }

  /** A turned shape: `line` is [radius, height] from one end to the other. */
  turn(line, color, lit = 0, [x, y] = [0, 0], parts = 14) {
    for (let k = 1; k < line.length; k++) {
      const [[r0, z0], [r1, z1]] = [line[k - 1], line[k]];
      const long = Math.hypot(r1 - r0, z1 - z0) || 1;
      const [out, up] = [(z1 - z0) / long, (r0 - r1) / long];
      for (let i = 0; i < parts; i++) {
        const [a, b] = [(i / parts) * Math.PI * 2, ((i + 1) / parts) * Math.PI * 2];
        const at = (r, t, z) => [x + r * Math.cos(t), y + r * Math.sin(t), z];
        const n = (t) => [out * Math.cos(t), out * Math.sin(t), up];
        this.quad([at(r0, a, z0), at(r0, b, z0), at(r1, b, z1), at(r1, a, z1)], [n(a), n(b), n(b), n(a)], color, lit);
      }
    }
    return this;
  }

  ball(x, y, z, r, color, lit = 0, parts = 10) {
    const line = Array.from({ length: 7 }, (_, i) => [r * Math.sin((i / 6) * Math.PI), z - r * Math.cos((i / 6) * Math.PI)]);
    return this.turn(line, color, lit, [x, y], parts);
  }

  rod(from, to, r, color, lit = 0) {
    const d = [0, 1, 2].map((i) => to[i] - from[i]);
    const long = Math.hypot(...d) || 1;
    const u = d.map((v) => v / long);
    const side = Math.abs(u[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const p = cross(u, side).map((v, _, all) => v / Math.hypot(...all));
    const q = cross(u, p);
    const n = (t) => [0, 1, 2].map((i) => p[i] * Math.cos(t) + q[i] * Math.sin(t));
    for (let i = 0; i < 6; i++) {
      const [a, b] = [n((i / 6) * Math.PI * 2), n(((i + 1) / 6) * Math.PI * 2)];
      const at = (o, v) => o.map((c, j) => c + v[j] * r);
      this.quad([at(from, a), at(from, b), at(to, b), at(to, a)], [a, b, b, a], color, lit);
    }
    return this;
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    for (const [name, list, size] of [["position", this.pos, 3], ["normal", this.nor, 3], ["tone", this.tone, 3], ["lit", this.lit, 1]]) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    return g;
  }
}

const table = (s) => s.turn([[0, 1.86], [0.8, 1.86], [0.8, 2], [0, 2]], WOOD).turn([[0.09, 0.05], [0.09, 1.86]], WOOD).turn([[0.5, 0], [0.45, 0.06], [0, 0.08]], WOOD); // what a lamp without a table stands on
const bulb = (s, x, y, z, r = 0.17) => s.ball(x, y, z, r, "#fff4dc", 1);

/** `on`: hang from the ceiling, wall, or floor. `mid`: its middle above where it is put. `size`: half its width, for pressing. */
export const MODELS = {
  light: { on: "hang", mid: 0, size: 0.32, build: (s) => bulb(s.turn([[0.1, 0.95], [0.1, 0.42], [0.15, 0.4], [0.15, 0.16], [0, 0.16]], WHITE).turn([[0.34, 0.95], [0.3, 0.85], [0.1, 0.8]], WHITE), 0, 0, 0, 0.25) },
  ceilingLight: { on: "hang", mid: 0.15, size: 0.65, build: (s) => s.turn([[0.72, 0.5], [0.72, 0.3], [0.62, 0.28]], BRASS, 0, [0, 0], 20).turn([[0.64, 0.3], [0.6, 0.1], [0.42, -0.08], [0, -0.16]], WHITE, 1, [0, 0], 20) },
  fanLight: { on: "hang", mid: -0.2, size: 0.6, build: (s) => s.turn([[0.42, 0.05], [0.42, -0.1]], BRASS).turn([[0.36, -0.08], [0.6, -0.2], [0.55, -0.42], [0.3, -0.58], [0, -0.62]], WHITE, 1, [0, 0], 18) },
  pendant: { on: "hang", mid: 0, size: 0.6, build: (s) => bulb(s.turn([[0.035, 1.5], [0.035, 0.5]], BLACK, 0, [0, 0], 6).turn([[0.1, 0.55], [0.16, 0.42], [0.42, 0.22], [0.6, -0.12]], METAL, 0, [0, 0], 18).turn([[0.12, 0.38], [0.56, -0.12]], CREAM, 1, [0, 0], 18), 0, 0, -0.04, 0.2) },
  chandelier: {
    on: "hang", mid: 0, size: 0.95,
    build: (s) => {
      s.turn([[0.04, 1.4], [0.04, 0.35]], BRASS, 0, [0, 0], 6).turn([[0, -0.4], [0.12, -0.3], [0.08, -0.1], [0.18, 0.05], [0.08, 0.35]], BRASS);
      for (let i = 0; i < 6; i++) {
        const [c, n] = [Math.cos((i / 6) * 2 * Math.PI), Math.sin((i / 6) * 2 * Math.PI)];
        s.rod([0, 0, -0.1], [c * 0.5, n * 0.5, -0.28], 0.04, BRASS).rod([c * 0.5, n * 0.5, -0.28], [c * 0.85, n * 0.85, 0], 0.04, BRASS);
        s.turn([[0.12, 0], [0.12, 0.04], [0.05, 0.05], [0.05, 0.25]], CREAM, 0, [c * 0.85, n * 0.85], 8);
        bulb(s, c * 0.85, n * 0.85, 0.36, 0.13);
      }
    },
  },
  recessed: { on: "hang", mid: 0, size: 0.42, build: (s) => s.turn([[0.5, 0.05], [0.5, 0], [0.38, -0.02], [0.34, 0.12]], WHITE, 0, [0, 0], 20).turn([[0, 0.06], [0.36, 0.06]], "#fff4dc", 1, [0, 0], 20) },
  track: {
    on: "hang", mid: 0, size: 0.9,
    build: (s) => {
      s.box(0, 0, 0.42, 2.2, 0.14, 0.1, METAL);
      for (const x of [-0.8, 0, 0.8]) s.turn([[0.06, 0.42], [0.06, 0.25], [0.16, 0.22], [0.2, -0.12]], METAL, 0, [x, 0], 10).turn([[0, -0.1], [0.19, -0.1]], "#fff4dc", 1, [x, 0], 10);
    },
  },
  tube: { on: "hang", mid: 0, size: 1.1, build: (s) => s.box(0, 0, 0.12, 3.6, 0.5, 0.14, WHITE).box(0, -0.12, 0, 3.4, 0.12, 0.12, "#f4f8ff", 1).box(0, 0.12, 0, 3.4, 0.12, 0.12, "#f4f8ff", 1) },
  sconce: { on: "wall", mid: 0, size: 0.4, build: (s) => s.box(0, 0.05, -0.35, 0.3, 0.1, 0.6, BRASS).rod([0, 0.1, -0.15], [0, 0.42, -0.15], 0.04, BRASS).turn([[0.2, -0.12], [0.36, 0.42]], CREAM, 1, [0, 0.42]) },
  vanity: {
    on: "wall", mid: 0, size: 0.8,
    build: (s) => {
      s.box(0, 0.05, 0.08, 2, 0.1, 0.26, STEEL);
      for (const x of [-0.7, 0, 0.7]) s.rod([x, 0.1, 0.2], [x, 0.36, 0.2], 0.04, STEEL).turn([[0.08, 0.2], [0.2, 0.05], [0.24, -0.25], [0, -0.28]], "#fff6e6", 1, [x, 0.36], 12);
    },
  },
  lamp: { on: "floor", mid: 2.95, size: 0.6, build: (s) => table(s).turn([[0.28, 2], [0.26, 2.06], [0.1, 2.12], [0.2, 2.35], [0.17, 2.6], [0.05, 2.72], [0.05, 2.85]], "#6f8290").turn([[0.62, 2.72], [0.36, 3.42]], CREAM, 1, [0, 0], 20) },
  floorLamp: { on: "floor", mid: 3.9, size: 0.65, build: (s) => s.turn([[0.45, 0], [0.42, 0.08], [0.05, 0.12], [0.05, 3.7]], METAL).turn([[0.7, 3.5], [0.42, 4.3]], CREAM, 1, [0, 0], 20) },
  deskLamp: { on: "floor", mid: 2.9, size: 0.5, build: (s) => bulb(table(s).turn([[0.3, 2], [0.28, 2.08], [0, 2.1]], METAL).rod([0, 0, 2.05], [-0.35, 0, 2.7], 0.035, METAL).rod([-0.35, 0, 2.7], [0.2, 0, 3.2], 0.035, METAL).turn([[0.1, 3.25], [0.32, 2.92]], METAL, 0, [0.25, 0]), 0.25, 0, 2.98, 0.14) },
  strip: { on: "wall", mid: 0, size: 1, build: (s) => s.box(0, 0.08, 0.06, 2.8, 0.16, 0.07, STEEL).box(0, 0.09, -0.03, 2.7, 0.13, 0.09, "#fff4dc", 1) },
  string: {
    on: "wall", mid: -0.1, size: 1.2,
    build: (s) => {
      const at = (t) => [-1.9 + 3.8 * t, 0.12, 0.35 - 0.75 * Math.abs(Math.sin(t * Math.PI * 2))];
      for (let i = 0; i < 16; i++) s.rod(at(i / 16), at((i + 1) / 16), 0.025, "#2f4a35");
      for (let i = 0; i <= 12; i++) {
        const [x, y, z] = at(i / 12);
        s.ball(x, y, z - 0.12, 0.1, ["#fff0c8", "#ff8f7a", "#9fd8a4", "#9cc4ff"][i % 4], 1, 7);
      }
    },
  },
  tree: {
    on: "floor", mid: 2, size: 0.9,
    build: (s) => {
      s.turn([[0.12, 0], [0.12, 0.6]], WOOD);
      for (const [r, z, h] of [[1.05, 0.5, 1.3], [0.82, 1.3, 1.2], [0.55, 2.1, 1.3]]) s.turn([[0, z], [r, z], [0.08, z + h]], GREEN);
      for (let i = 0; i < 22; i++) {
        const t = i / 22;
        const r = 1.02 * (1 - t) + 0.08;
        s.ball(r * Math.cos(i * 2.4), r * Math.sin(i * 2.4), 0.7 + 2.5 * t, 0.07, ["#ffe9b0", "#ff8f7a", "#9cc4ff"][i % 3], 1, 6);
      }
      s.ball(0, 0, 3.5, 0.16, "#ffe08a", 1);
    },
  },
  outdoor: {
    on: "wall", mid: 0, size: 0.5,
    build: (s) => {
      s.box(0, 0.04, -0.1, 0.34, 0.08, 0.8, BLACK).rod([0, 0.05, 0.5], [0, 0.42, 0.62], 0.04, BLACK);
      s.turn([[0, 0.72], [0.12, 0.6], [0.36, 0.42], [0.3, 0.4]], BLACK, 0, [0, 0.46], 6).turn([[0.27, 0.4], [0.19, -0.2]], "#fff0cf", 1, [0, 0.46], 6).turn([[0.22, -0.18], [0.22, -0.26], [0, -0.36]], BLACK, 0, [0, 0.46], 6);
      for (let i = 0; i < 6; i++) {
        const [c, n] = [Math.cos((i / 6) * 2 * Math.PI), Math.sin((i / 6) * 2 * Math.PI)];
        s.rod([0.28 * c, 0.46 + 0.28 * n, 0.41], [0.2 * c, 0.46 + 0.2 * n, -0.2], 0.025, BLACK);
      }
    },
  },
  postLamp: { on: "floor", mid: 4.4, size: 0.5, build: (s) => s.turn([[0.2, 0], [0.16, 0.3], [0.07, 0.4], [0.07, 4]], BLACK).turn([[0.16, 4], [0.3, 4.6]], "#fff0cf", 1, [0, 0], 6).turn([[0.38, 4.6], [0.1, 4.9], [0, 4.98]], BLACK, 0, [0, 0], 6) },
  flood: {
    on: "wall", mid: -0.05, size: 0.7,
    build: (s) => {
      s.turn([[0, 0.02], [0.26, 0.02], [0.26, 0.16], [0, 0.16]], WHITE, 0, [0, 0.14]);
      for (const x of [-0.48, 0.48]) {
        s.rod([0, 0.2, 0.1], [x, 0.4, 0.05], 0.05, WHITE);
        s.turn([[0.12, 0.2], [0.24, 0.05], [0.34, -0.3], [0.3, -0.3]], WHITE, 0, [x, 0.5]).turn([[0, -0.34], [0.31, -0.28]], "#fff8e8", 1, [x, 0.5]);
      }
    },
  },
  // what isn't a light: `lit` parts show what it does, in the colour of its state
  lock: { on: "door", mid: 0, size: 0.3, build: (s) => { for (const y of [1, -1]) s.box(0, y * 0.13, -0.3, 0.32, 0.12, 0.62, BLACK).box(0, y * 0.2, 0.06, 0.22, 0.03, 0.18, "#5b6166", 1).ball(0, y * 0.21, -0.13, 0.09, STEEL); } },
  climate: { on: "wall", mid: 0, size: 0.4, build: (s) => s.box(0, 0.07, -0.32, 0.9, 0.14, 0.64, WHITE).box(0, 0.145, -0.12, 0.62, 0.02, 0.34, "#9fb3bd", 1) },
  temperature: { on: "wall", mid: 0, size: 0.28, build: (s) => s.box(0, 0.06, -0.25, 0.5, 0.12, 0.5, WHITE).box(0, 0.125, -0.12, 0.3, 0.02, 0.24, "#9fb3bd", 1) },
  motion: { on: "wall", mid: 0, size: 0.28, build: (s) => s.box(0, 0.06, -0.3, 0.36, 0.12, 0.6, WHITE).ball(0, 0.13, -0.06, 0.14, "#8d979c", 1) },
  camera: { on: "wall", mid: 0, size: 0.35, build: (s) => s.box(0, 0.04, -0.15, 0.3, 0.08, 0.3, WHITE).rod([0, 0.05, 0], [0, 0.3, 0], 0.05, WHITE).box(0, 0.55, -0.14, 0.3, 0.6, 0.3, WHITE).ball(0, 0.86, 0, 0.12, BLACK) },
  smoke: { on: "hang", mid: 0, size: 0.4, build: (s) => s.turn([[0.48, 0.2], [0.46, 0.06], [0.3, -0.04], [0, -0.06]], WHITE, 0, [0, 0], 18).ball(0.2, 0, -0.03, 0.06, "#8d979c", 1) },
  media: { on: "floor", mid: 2.5, size: 0.4, build: (s) => table(s).turn([[0.3, 2], [0.36, 2.1], [0.36, 2.75], [0.28, 2.88], [0, 2.9]], "#3b4146", 0, [0, 0], 18).turn([[0.37, 2.72], [0.37, 2.78]], "#7b858b", 1, [0, 0], 18) },
  tv: { on: "wall", mid: 0, size: 1, build: (s) => s.box(0, 0.1, -0.9, 3.4, 0.16, 1.9, BLACK).box(0, 0.19, -0.8, 3.2, 0.02, 1.7, "#3a4146", 1) },
  switch: { on: "wall", mid: 0, size: 0.28, build: (s) => s.box(0, 0.03, -0.32, 0.42, 0.06, 0.64, WHITE).box(0, 0.09, -0.16, 0.16, 0.08, 0.32, "#c9c7c2", 1) },
  leak: { on: "floor", mid: 0.1, size: 0.3, build: (s) => s.turn([[0.36, 0], [0.36, 0.14], [0.24, 0.2], [0, 0.2]], WHITE).ball(0, 0, 0.2, 0.08, "#8d979c", 1) },
  cover: { on: "wall", mid: 0, size: 0.8, build: (s) => { for (let i = 0; i < 6; i++) s.box(0, 0.12, 0.5 - i * 0.24, 2.4, 0.12, 0.17, CREAM); s.box(0, 0.12, 0.7, 2.6, 0.2, 0.14, WHITE); } },
  meter: { on: "air", mid: 0, size: 0.32, build: (s) => s.turn([[0.3, -0.3], [0.34, -0.2], [0.34, -0.05]], METAL).turn([[0.31, -0.08], [0.28, 0.16], [0, 0.28]], "#9aa3a8", 1) }, // a signal lamp on what it belongs to
};

const KINDS = { lock: "lock", climate: "climate", temperature: "temperature", motion: "motion", camera: "camera", smoke: "smoke", media: "media", switch: "switch", leak: "leak", cover: "cover" };
/** Which model stands for a device, by the symbol it would have; null for what the picture already shows as it is (a door, a fan). */
export function modelOf(device, icon) {
  if (device.kind === "fan" || (device.opening && device.kind !== "lock")) return null;
  if (icon === "lightOff") return "light";
  if (device.kind === "light") return MODELS[icon] ? icon : "light";
  if (icon === "tv" || (MODELS[icon]?.on && !KINDS[icon] && icon !== "light")) return icon;
  return KINDS[device.kind] ?? "meter";
}

const VERT = `
attribute vec3 tone; attribute float lit;
varying vec3 vN; varying vec3 vTone; varying float vLit;
void main() { vN = normalize(mat3(modelMatrix) * normal); vTone = tone; vLit = lit; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
uniform float day; uniform float power; uniform vec3 glow; uniform vec3 tint; uniform float tintBy; uniform float alpha;
varying vec3 vN; varying vec3 vTone; varying float vLit;
void main() {
  vec3 n = normalize(vN);
  float light = 0.55 + 0.28 * n.y + 0.17 * abs(dot(n, normalize(vec3(0.45, 0.1, 0.9))));
  vec3 c = vTone * light * (0.42 + 0.72 * day);
  c += vTone * glow * power * 0.22 * (1.0 - vLit); // its own light on its own parts
  c = mix(c, glow * (0.85 + 0.35 * power) + 0.12 * power, vLit * step(0.001, power));
  gl_FragColor = vec4(mix(c, tint, tintBy), alpha);
  #include <colorspace_fragment>
}`;

export function modelMaterial(alpha = 1) {
  return new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: alpha < 1, depthWrite: alpha === 1,
    uniforms: { day: { value: 0.5 }, power: { value: 0 }, glow: { value: new THREE.Color() }, tint: { value: new THREE.Color() }, tintBy: { value: 0 }, alpha: { value: alpha } },
  });
}

const HALO_VERT = `uniform float size; varying vec2 vAt; attribute vec2 corner;
void main() { vAt = corner; vec4 p = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0); p.xy += corner * size; p.z += 0.8; gl_Position = projectionMatrix * p; }`;
const HALO_FRAG = `uniform vec3 glow; uniform float power; varying vec2 vAt;
void main() { float k = max(0.0, 1.0 - length(vAt)); gl_FragColor = vec4(glow, k * k * power * 0.75); }`;
let corners = null;
function halo(size) {
  if (!corners) {
    corners = new THREE.BufferGeometry();
    const flat = [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1];
    corners.setAttribute("corner", new THREE.Float32BufferAttribute(flat, 2));
    corners.setAttribute("position", new THREE.Float32BufferAttribute(new Array(18).fill(0), 3));
  }
  const material = new THREE.ShaderMaterial({ vertexShader: HALO_VERT, fragmentShader: HALO_FRAG, transparent: true, depthWrite: false, blending: 2, uniforms: { size: { value: size }, glow: { value: new THREE.Color() }, power: { value: 0 } } });
  const mesh = new THREE.Mesh(corners.clone(), material);
  mesh.frustumCulled = false;
  mesh.raycast = () => {};
  mesh.renderOrder = 3;
  return mesh;
}

/** One model: {object, solid, halo, size, mid}. Its origin is where it is fixed; `mid` is where it is pressed. */
export function makeModel(type, shines) {
  const { build, size, mid, on } = MODELS[type];
  const shape = new Shape();
  build(shape);
  const object = new THREE.Group();
  const solid = new THREE.Mesh(shape.geometry(), modelMaterial());
  object.add(solid);
  const glow = shines ? halo(1.5 + size * 1.6) : null;
  if (glow) {
    glow.position.set(0, mid, on === "wall" ? 0.4 : 0);
    object.add(glow);
  }
  return { object, solid, halo: glow, size, mid, on };
}

/** Fan blades with their motor; turns about its middle. */
export function fanBlades(radius, count, small = false) {
  const s = new Shape();
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const [c, n] = [Math.cos(a), Math.sin(a)];
    const at = (r, w, z) => [c * r - n * w, n * r + c * w, z];
    const [r0, r1, r2] = [radius * 0.24, radius * 0.9, radius];
    const color = small ? "#8b9296" : WOOD;
    for (const z of [0, 0.05]) {
      s.quad([at(r0, -radius * 0.055, z - 0.03), at(r1, -radius * 0.125, z - 0.05), at(r1, radius * 0.125, z + 0.05), at(r0, radius * 0.055, z + 0.03)], [[0, 0, 1]], color);
      s.quad([at(r1, -radius * 0.125, z - 0.05), at(r2, -radius * 0.07, z - 0.03), at(r2, radius * 0.07, z + 0.03), at(r1, radius * 0.125, z + 0.05)], [[0, 0, 1]], color);
    }
    if (!small) s.rod(at(radius * 0.12, 0, 0.02), at(radius * 0.34, 0, 0.04), 0.06, BRASS);
  }
  if (small) s.turn([[0, 0.12], [radius * 0.2, 0.08], [radius * 0.2, -0.05]], METAL);
  else s.turn([[0.05, 1.2], [0.05, 0.42], [0.2, 0.38], [0.44, 0.26], [0.46, -0.04], [0.3, -0.12], [0, -0.14]], BRASS, 0, [0, 0], 18);
  const group = new THREE.Group();
  const mesh = new THREE.Mesh(s.geometry(), modelMaterial());
  group.add(mesh);
  group.userData.material = mesh.material;
  return group;
}

const darker = (c, k = 0.82) => `#${new THREE.Color(c).multiplyScalar(k).getHexString()}`;

/**
 * A door, slider, window or garage door in its opening, from its near edge along x. {object, parts, materials}: `parts`
 * move, see poseLeaf(). `h`: as tall as the cut walls show it. `front`: a door to the outside. `own`: its colour in the plan.
 */
export function makeLeaf(type, w, h, front, own, glass = false) {
  const object = new THREE.Group();
  const materials = [];
  const add = (s, parent = object) => {
    const m = modelMaterial();
    materials.push(m);
    const mesh = new THREE.Mesh(s.geometry(), m);
    parent.add(mesh);
    return mesh;
  };
  const pane = (x, z, pw, ph, parent, y = 0, alpha = 0.3) => {
    const m = modelMaterial(alpha);
    materials.push(m);
    const mesh = new THREE.Mesh(new Shape().box(x + pw / 2, y, z, pw, 0.03, ph, GLASS).geometry(), m);
    mesh.renderOrder = 2;
    parent.add(mesh);
  };
  const parts = [];
  if (type === "door") {
    const s = new Shape();
    const color = own ?? (front ? "#a9a49a" : "#e4e1da");
    const inset = darker(color);
    const half = w / 2 - 0.42;
    if (glass) for (const [x, z, pw, ph] of [[w / 2, 0, w, 1.1], [0.21, 1.1, 0.42, h - 1.1], [w - 0.21, 1.1, 0.42, h - 1.1], [w / 2, h - 0.12, w - 0.84, 0.12]]) s.box(x, 0, z, pw, 0.13, ph, color);
    else s.box(w / 2, 0, 0, w, 0.13, h, color);
    if (half > 0.2 && !glass) for (const x of [0.3, w / 2 + 0.12]) for (const [z, ph] of [[0.35, 1.7], [2.4, h - 2.6]]) if (ph > 0.3) for (const y of [0.065, -0.065]) s.box(x + half / 2, y, z, half, 0.03, ph, inset);
    for (const y of [1, -1]) s.rod([w - 0.26, 0, 2.85], [w - 0.26, y * 0.26, 2.85], 0.045, BRASS).ball(w - 0.26, y * 0.28, 2.85, 0.11, BRASS);
    const leaf = add(s);
    if (glass) pane(0.42, 1.1, w - 0.84, h - 1.22, leaf);
    parts.push(leaf);
  } else if (type === "slider") {
    for (const [x, y] of [[0, -0.07], [w / 2, 0.07]]) {
      const part = new THREE.Group();
      const frame = new Shape(); // the frame alone, with glass in it
      for (const [a, b, c, d] of [[0, 0, 0.16, h], [w / 2 - 0.11, 0, 0.16, h], [0, 0, w / 2 + 0.05, 0.22], [0, h - 0.1, w / 2 + 0.05, 0.1]]) frame.box(a + c / 2, 0, b, c, 0.12, d, WHITE);
      if (!x) for (const side of [1, -1]) frame.box(0.1, side * 0.11, 2.3, 0.08, 0.1, 0.9, METAL);
      add(frame, part);
      pane(0.16, 0.22, w / 2 - 0.27, h - 0.32, part);
      part.position.set(x, 0, y);
      object.add(part);
      parts.push(part);
    }
  } else if (type === "garage") {
    const rows = 3;
    for (let i = 0; i < rows; i++) {
      const tall = h / rows;
      const s = new Shape();
      s.box(w / 2, 0, -tall / 2 + 0.02, w, 0.14, tall - 0.04, own ?? "#d9d5cc");
      const across = Math.max(2, Math.round(w / 2));
      for (let k = 0; k < across; k++) for (const y of [0.08, -0.08]) s.box((k + 0.5) * (w / across), y, -tall / 2 + 0.2, w / across - 0.4, 0.03, tall - 0.4, darker(own ?? "#d9d5cc", 0.86));
      if (!i) for (const y of [0.13, -0.13]) s.box(w / 2, y, -tall / 2 + 0.12, 0.7, 0.08, 0.1, METAL);
      parts.push(add(s));
    }
  } else pane(0, 0, w, h, object, 0, 0.28);
  return { object, parts, materials, w, h };
}

/** Puts the moving parts where they are when it is `open` by that much. `side`: 1 or -1, to where it swings or rolls in. */
export function poseLeaf(leaf, type, open, side) {
  if (type === "door") leaf.parts[0].rotation.y = -side * open * 1.4;
  if (type === "slider") leaf.parts[0].position.x = (leaf.w / 2) * open * 0.94;
  if (type === "garage") {
    const tall = leaf.h / leaf.parts.length;
    leaf.parts.forEach((part, i) => {
      const rise = (i + 0.5) * tall + open * leaf.h; // how far along its track
      const flat = Math.max(0, Math.min(1, (rise - leaf.h + tall / 2) / tall)); // it tips over the bend
      part.position.set(0, Math.min(rise, leaf.h - 0.08), side * Math.max(0, rise - leaf.h));
      part.rotation.x = side * flat * (Math.PI / 2);
    });
  }
}
