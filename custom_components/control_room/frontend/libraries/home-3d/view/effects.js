// What moves: ceiling fans at their real speed, machines that run, rain and snow around the house. The falling is worked
// out by the graphics card from one clock, so a frame costs next to nothing here. Nothing is drawn while nothing moves.
import * as THREE from "../vendor/three.js";
import { bounds, inside } from "./plan.js";

const FALL_FROM = 13; // feet
const DROPS = 900;
const FLAKES = 650;

/** A flat ring on the floor, as triangles. */
function ring(inner, outer, parts = 40) {
  const at = [];
  for (let i = 0; i < parts; i++) {
    const [a, b] = [(i / parts) * Math.PI * 2, ((i + 1) / parts) * Math.PI * 2];
    const p = (r, t) => [Math.cos(t) * r, 0, Math.sin(t) * r];
    for (const q of [p(inner, a), p(outer, a), p(outer, b), p(inner, a), p(outer, b), p(inner, b)]) at.push(...q);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
  return g;
}

function blades(radius, count, color) {
  const group = new THREE.Group();
  const material = new THREE.MeshBasicMaterial({ color });
  for (let i = 0; i < count; i++) {
    const g = new THREE.BoxGeometry(radius * 0.86, 0.06, radius * 0.2);
    g.translate(radius * 0.57, 0, 0);
    const blade = new THREE.Mesh(g, material);
    blade.rotation.y = (i / count) * Math.PI * 2;
    group.add(blade);
  }
  group.add(new THREE.Mesh(new THREE.BoxGeometry(radius * 0.26, 0.22, radius * 0.26), material));
  group.userData.material = material;
  return group;
}

const FALL_VERT = (snow) => `
uniform float time; uniform float amount; uniform vec2 wind;
attribute vec2 spot; attribute float phase; attribute vec2 corner;
varying float vSeen; varying vec2 vAt;
void main() {
  vAt = corner;
  float speed = ${snow ? "0.16 + 0.1 * fract(phase * 7.0)" : "1.5 + 0.5 * fract(phase * 7.0)"};
  float h = fract(phase - time * speed) * ${FALL_FROM.toFixed(1)};
  vec3 p = vec3(spot.x, h, spot.y);
  p.xz += wind * (${FALL_FROM.toFixed(1)} - h) * ${snow ? "0.012" : "0.006"};
  ${snow ? "p.x += 0.5 * sin(time * 0.9 + phase * 40.0); p.z += 0.4 * cos(time * 0.7 + phase * 60.0);" : "p.y += corner.y; p.xz -= wind * corner.y * 0.006;"}
  vSeen = step(fract(phase * 13.0), amount) * smoothstep(0.0, 1.0, h) * smoothstep(0.0, 2.0, ${FALL_FROM.toFixed(1)} - h);
  vec4 seen = modelViewMatrix * vec4(p, 1.0);
  ${snow ? "seen.xy += corner * (0.13 + 0.09 * fract(phase * 17.0));" : ""}
  gl_Position = projectionMatrix * seen;
}`;
const FALL_FRAG = (color, alpha, round) => `
varying float vSeen; varying vec2 vAt;
void main() { if (vSeen < 0.02${round ? " || dot(vAt, vAt) > 1.0" : ""}) discard; gl_FragColor = vec4(${color}, ${alpha} * vSeen); }`;

/** Spots on the open ground of an area: never inside the rooms, which have no roof in this picture. */
function spots(area, count) {
  const out = [];
  const { x0, y0, x1, y1 } = area.b;
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count * 8 && out.length < count; i++) {
    const at = [x0 + random() * (x1 - x0), y0 + random() * (y1 - y0)];
    if (!area.rooms.some((room) => inside(at, room.at))) out.push([...at, random()]);
  }
  return out;
}

export class Effects {
  constructor() {
    this.clock = { value: 0 }; // shared with every surface's shader
    this.wind = { value: new THREE.Vector2() };
    this.fans = new Map();
    this.machines = new Map();
    this.falls = [];
    this.weather = null;
  }

  /** `levels`: the view's entries. Rain falls on levels that have something outdoors, and on what stands across the yard. */
  setPlan(levels) {
    this.levels = levels;
    this.falls = [];
    this.fans.clear();
    this.machines.clear();
    for (const { level, group, away } of levels) {
      if (!level.rooms.some((r) => r.outdoor || r.away)) continue;
      const wide = (b, m) => ({ x0: b.x0 - m, y0: b.y0 - m, x1: b.x1 + m, y1: b.y1 + m });
      const near = level.rooms.filter((r) => !r.away);
      this.falls.push({ parent: group, b: wide(bounds(near.flatMap((r) => r.at)), 3), rooms: near.filter((r) => !r.outdoor) });
      for (const room of level.rooms.filter((r) => r.away)) this.falls.push({ parent: away, b: wide(bounds(room.at), 3), rooms: [], share: 0.2 });
    }
  }

  setDevices(devices) {
    for (const { object } of [...this.fans.values(), ...this.machines.values()]) this.drop(object);
    this.fans.clear();
    this.machines.clear();
    for (const { level, group } of this.levels)
      for (const { at, fan } of level.fixtures) {
        if (!fan) continue; // a ceiling fan with an ordinary switch: it is there, but whether it turns nobody knows
        const object = blades(2.1, 5, "#888");
        object.position.set(at[0], 5.2, at[1]);
        group.add(object);
        this.fans.set(`fixture ${at}`, { object, speed: 0 });
      }
    for (const d of devices) {
      const entry = this.levels.find((l) => l.level.id === d.level);
      if (!entry) continue;
      const parent = entry.level.rooms.find((r) => r.id === d.room)?.away ? entry.away : entry.group;
      if (d.kind === "fan") {
        const object = blades(2.1, 5, "#888");
        object.position.set(d.at[0], Math.min(d.at[2] ?? 7, 5.2), d.at[1]);
        parent.add(object);
        this.fans.set(d.entity, { object, speed: 0 });
      }
      if (d.kind === "machine") {
        const object = new THREE.Group();
        object.position.set(d.at[0], 0.16, d.at[1]);
        const material = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
        const wave = new THREE.Mesh(ring(0.88, 1), material);
        object.add(wave);
        let fan = null;
        if (d.blades) {
          const [x, y, z, r = 1] = d.blades;
          fan = blades(r, 4, "#888");
          fan.position.set(x - d.at[0], z - 0.16, y - d.at[1]);
          object.add(fan);
        }
        parent.add(object);
        this.machines.set(d.entity, { object, wave, material, fan, reach: d.reach ?? 2.6 });
      }
    }
  }

  drop(object) {
    object.traverse((o) => {
      o.geometry?.dispose();
      o.material?.dispose();
    });
    object.removeFromParent();
  }

  update({ readings, day, colors, weather, still }) {
    this.still = still;
    this.weather = weather;
    const leaf = new THREE.Color(colors.leaf).multiplyScalar(0.55 + 0.45 * day);
    for (const [id, fan] of this.fans) {
      const r = readings.get(id);
      fan.speed = r?.on ? (r.backwards ? -1 : 1) * (0.35 + 1.1 * r.speed) : 0;
      fan.object.userData.material.color.copy(leaf);
    }
    for (const [id, m] of this.machines) {
      m.running = Boolean(readings.get(id)?.running);
      m.material.color.set(colors.advisory);
      m.wave.visible = m.running;
      if (m.fan) m.fan.userData.material.color.copy(leaf);
    }
    this.wind.value.set(...(weather?.wind ?? [0, 0]));
    for (const area of this.falls) {
      const kinds = { rain: weather?.rain ?? 0, snow: weather?.snow ?? 0 };
      for (const kind of ["rain", "snow"]) {
        const amount = still ? 0 : kinds[kind];
        if (amount && !area[kind]) area[kind] = this.fall(area, kind === "snow");
        if (!area[kind]) continue;
        area[kind].visible = amount > 0;
        area[kind].material.uniforms.amount.value = amount;
      }
    }
    this.pose(0);
  }

  fall(area, snow) {
    const points = spots(area, Math.round((snow ? FLAKES : DROPS) * (area.share ?? 1)));
    const position = [];
    const spot = [];
    const phase = [];
    const corner = [];
    const corners = snow ? [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] : [[0, 0], [0, 0.9]];
    for (const [x, y, p] of points)
      for (const c of corners) {
        position.push(x, 0, y);
        spot.push(x, y);
        phase.push(p);
        corner.push(...c);
      }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute("spot", new THREE.Float32BufferAttribute(spot, 2));
    g.setAttribute("phase", new THREE.Float32BufferAttribute(phase, 1));
    g.setAttribute("corner", new THREE.Float32BufferAttribute(corner, 2));
    const material = new THREE.ShaderMaterial({
      vertexShader: FALL_VERT(snow),
      fragmentShader: snow ? FALL_FRAG("0.93, 0.95, 0.98", "0.85", true) : FALL_FRAG("0.62, 0.74, 0.86", "0.55"),
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { time: this.clock, wind: this.wind, amount: { value: 1 } },
    });
    const mesh = snow ? new THREE.Mesh(g, material) : new THREE.LineSegments(g, material);
    mesh.frustumCulled = false;
    area.parent.add(mesh);
    return mesh;
  }

  /** Is anything in the picture moving by itself? */
  get moving() {
    if (this.still) return false;
    const seen = (o) => {
      for (let p = o; p; p = p.parent) if (!p.visible) return false;
      return true;
    };
    const w = this.weather;
    return (
      (w && (w.rain || w.snow || w.fog || w.storm || w.cloud > 0.2) && this.falls.some((a) => seen(a.parent))) ||
      [...this.fans.values()].some((f) => f.speed && seen(f.object)) ||
      [...this.machines.values()].some((m) => m.running && seen(m.object))
    );
  }

  step(seconds) {
    this.clock.value = (this.clock.value + seconds) % 3600;
    this.pose(seconds);
  }

  pose(seconds) {
    for (const fan of this.fans.values()) fan.object.rotation.y -= fan.speed * seconds * Math.PI * 2;
    for (const m of this.machines.values()) {
      if (!m.running) continue;
      const k = this.still ? 0.6 : (this.clock.value * 0.45) % 1;
      m.wave.scale.setScalar(0.6 + k * (m.reach - 0.6));
      m.material.opacity = this.still ? 0.8 : 0.9 * (1 - k) ** 0.7;
      if (m.fan) m.fan.rotation.y -= seconds * 7;
    }
  }

  /** A flash of lightning now and then, 0 to 1. */
  get flash() {
    if (!this.weather?.storm || this.still) return 0;
    const t = this.clock.value % 11;
    return t < 0.09 ? 0.7 : t > 0.2 && t < 0.42 ? 0.55 * (1 - (t - 0.2) / 0.22) : 0;
  }
}
