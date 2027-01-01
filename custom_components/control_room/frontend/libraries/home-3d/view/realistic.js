// The realistic look: rooms as realistically as a phone can draw them. Their light was worked out beforehand, one picture for each
// lamp and one for daylight; here they are only added up, so lamps still switch, dim and change colour, and drawing costs next to nothing.
//
// The files of a home show its real layout, so they are never part of this library: they come through `open(path)`, which gives a
// Blob (the card asks Control Room's private folder for them, which needs a login). index.json lists what there is:
//   { "rooms": { picture: [room, ...] }, "lamps": { name: { "room": id, "at": [x, y] } }, "open": [room, ...] }
// where `open` names rooms whose floor has a hole in it for stairs.
import * as THREE from "../vendor/three.js";
import { lampsOf, readIndex } from "./pictures.js";

const SCALE = 6; // what white stands for in a picture of what is mirrored
/** A phone gets smaller pictures: `room` for one room, `floor` for a whole floor, `maps` for the surfaces. "" is full size, h_ half, q_ a quarter. */
const LIGHT = matchMedia("(pointer: coarse)").matches || Math.min(screen.width, screen.height) < 700;
const SIZE = LIGHT ? { room: "h_", floor: "q_", maps: "h_" } : { room: "", floor: "h_", maps: "" };
const AT_ONCE = LIGHT ? 2 : 4; // rooms of a floor fetched side by side
const KEEP = LIGHT ? 1 : 3; // rooms kept ready; an older one is let go, so a phone's memory doesn't fill up

// Everything about a point comes with the point, and phones get the plainest code there is: one phone's graphics refused
// textures read while placing points, flat and centroid values, and drew nothing at all.
const MIDDLE = LIGHT ? "" : "centroid ";
const VERT = `
attribute vec4 place; attribute vec4 aim; attribute vec2 surface; attribute vec2 spot; attribute vec4 looks; attribute vec4 mores; attribute vec4 plane;
uniform vec3 lo; uniform vec3 hi; uniform vec3 eye; uniform vec3 lamps[4];
varying vec4 look; varying vec4 more; varying vec3 glow; varying float hung;
${MIDDLE}varying vec3 vPos; ${MIDDLE}varying vec3 vNormal; ${MIDDLE}varying vec2 vUv; ${MIDDLE}varying vec2 vLight;
void main() {
  vPos = mix(lo, hi, place.xyz); vNormal = aim.xyz; vUv = surface; vLight = spot;
  look = looks; more = mores;
  glow = more.z < -0.5 ? vec3(0.0) : more.z < 0.5 ? lamps[0] : more.z < 1.5 ? lamps[1] : more.z < 2.5 ? lamps[2] : lamps[3];
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vPos, 1.0);
  // What hangs on a wall goes with the wall: seen from behind, neither is there
  float on = dot(plane.xyz, plane.xyz); hung = on > 0.5 && plane.y > -0.5 ? 1.0 : 0.0;
  if (on > 0.5 && dot(plane.xyz, eye) < plane.w) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  #ifdef BACKS
  if (more.w > 0.5 && more.w < 1.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // a wall is only there from inside
  #endif
}`;
const frag = (maps) => `
uniform sampler2D light; uniform sampler2D env; ${maps.map((m) => `uniform sampler2D m_${m};`).join(" ")}
uniform vec3 eye; uniform float cut; uniform float exposure; uniform float least; uniform vec3 MID; uniform vec3 LOW; uniform vec3 TOP;
varying vec4 look; varying vec4 more; varying vec3 glow; varying float hung;
${MIDDLE}varying vec3 vPos; ${MIDDLE}varying vec3 vNormal; ${MIDDLE}varying vec2 vUv; ${MIDDLE}varying vec2 vLight;
vec3 around(vec3 d, float lod) { return textureLod(env, vec2(atan(d.x, -d.z) / 6.2831853 + 0.5, asin(clamp(d.y, -1.0, 1.0)) / 3.14159265 + 0.5), lod).rgb; }
// AgX, after Troy Sobotka; this short form is Benjamin Wrensch's
vec3 film(vec3 c) {
  c = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104) * c;
  c = clamp((log2(max(c, 1e-7)) + 12.47393) / 16.5, 0.0, 1.0);
  vec3 a = c * c; vec3 b = a * a;
  c = 15.5 * b * a - 40.14 * b * c + 31.96 * b - 6.868 * a * c + 0.4298 * a + 0.1191 * c - 0.00232;
  float grey = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = pow(max(c, 0.0), vec3(1.04)); c = grey + 1.08 * (c - grey);
  c = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116) * c;
  return clamp(c, 0.0, 1.0);
}
void main() {
  if (vPos.y > cut && (hung > 0.5 || (more.w > 0.5 && more.w < 1.5))) discard; // with the whole floor in view, walls are cut like the others
  #ifdef BACKS
  gl_FragColor = vec4(0.17, 0.15, 0.135, 1.0); // the backs and insides nobody made
  return;
  #endif
  vec3 n = normalize(vNormal); vec3 v = normalize(eye - vPos);
  float gloss = look.a; vec3 tone = look.rgb; float metal = more.x;
  ${LIGHT ? maps.map((m, i) => `vec4 t${i} = texture2D(m_${m}, vUv);`).join(" ") : "vec2 gx = dFdx(vUv), gy = dFdy(vUv);"}
  ${maps.length ? `if (more.y > -0.5) {
    vec4 t = ${maps.map((m, i) => `${i < maps.length - 1 ? `more.y < ${i + 0.5} ? ` : ""}${LIGHT ? `t${i}` : `textureGrad(m_${m}, vUv, gx, gy)`}`).join(" : ")};
    tone *= t.rgb; gloss *= t.a;
  }` : ""}
  vec3 falls = more.w > 1.5 ? vec3(least * 9.0) : texture2D(light, vLight).rgb + least; // where something is cut through, no light was worked out
  float bright = dot(falls, vec3(0.2126, 0.7152, 0.0722));
  // What it mirrors: the room seen from its middle, bent to the walls that are really there
  vec3 r = reflect(-v, n); vec3 far = max((TOP - vPos) / r, (LOW - vPos) / r); vec3 to = normalize(vPos + r * max(min(far.x, min(far.y, far.z)), 0.0) - MID);
  float bend = clamp(length(fwidth(n)) * 0.7, 0.0, 1.0); // a bend smaller than a pixel mirrors a blur, or it would glitter
  float rough = clamp(1.0 - gloss + bend, 0.0, 1.0); vec3 seen = around(to, rough * 6.5 + (metal > 0.5 ? 0.6 : 0.0));
  float open = smoothstep(0.0, 0.5, bright / (dot(around(n, 7.0), vec3(0.2126, 0.7152, 0.0722)) + 0.01)); // corners mirror less
  float edge = pow(1.0 - max(dot(n, v), 0.16), 5.0) * (1.0 - bend);
  vec3 base = mix(vec3(0.04), tone, metal); vec3 shine = base + (max(vec3(gloss), base) - base) * edge;
  vec3 col = tone * falls * (1.0 - metal) + seen * shine * mix(mix(0.35, 0.85, metal), 1.0, open) * smoothstep(0.0, 0.25, gloss) + tone * glow * 2.6;
  gl_FragColor = vec4(film(col * exposure), 1.0);
}`;
const SUM_VERT = `varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SUM = `varying vec2 at; uniform sampler2D a; uniform sampler2D b; uniform sampler2D c; uniform sampler2D d; uniform vec3 by[4];
vec3 of(sampler2D t) { vec3 x = texture2D(t, at).rgb; return x * x * x; }
void main() { gl_FragColor = vec4(of(a) * by[0] + of(b) * by[1] + of(c) * by[2] + of(d) * by[3], 1.0); }`;

const bytes = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** What reads a home's files, each surface only once. */
class Files {
  constructor(open) {
    this.open = open;
    this.surfaces = new Map();
  }

  async json(path) {
    return JSON.parse(await (await this.open(path)).text());
  }

  async picture(path, set = {}) {
    const url = URL.createObjectURL(await this.open(path));
    try {
      const img = new Image();
      await new Promise((ok, no) => {
        img.onload = ok;
        img.onerror = () => no(new Error(`${path} isn't a picture`));
        img.src = url;
      });
      return Object.assign(new THREE.Texture(img), { needsUpdate: true, colorSpace: THREE.NoColorSpace, premultiplyAlpha: false, ...set });
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  surface(name) {
    if (!this.surfaces.has(name)) this.surfaces.set(name, this.picture(`${SIZE.maps}${name}.webp`, wrap));
    return this.surfaces.get(name);
  }

  close() {
    for (const t of this.surfaces.values()) t.then((x) => x.dispose(), () => {});
    this.surfaces.clear();
  }
}
const wrap = { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4, colorSpace: THREE.SRGBColorSpace };
const flat = { generateMipmaps: false, minFilter: THREE.LinearFilter };

/** One room: its shape, its light and what is outside its windows. */
class Room {
  static async open(files, id, size) {
    const d = await files.json(`${id}/room.json`);
    const [maps, lights, envs] = await Promise.all([Promise.all(d.maps.map((m) => files.surface(m))), Promise.all(d.lights.map((n) => files.picture(`${id}/${size}${n}`, flat))), Promise.all(d.envs.map((n) => files.picture(`${id}/${n}`, flat)))]);
    return new Room(id, d, maps, lights, envs);
  }

  constructor(id, d, maps, lights, envs) {
    Object.assign(this, { id, d, lights, envs, scene: new THREE.Scene(), group: new THREE.Group(), used: 0 });
    this.scene.add(this.group);
    d.area ??= (d.top[0] - d.low[0]) * (d.top[2] - d.low[2]);
    const n = d.vertices, raw = bytes(d.shape), from = new DataView(raw.buffer);
    const place = new Uint16Array(n * 4), aim = new Int8Array(n * 4), surface = new Float32Array(n * 2), light = new Uint16Array(n * 2);
    for (let i = 0; i < n; i++) {
      const o = i * 24;
      for (let k = 0; k < 4; k++) (place[i * 4 + k] = from.getUint16(o + k * 2, true)), (aim[i * 4 + k] = from.getInt8(o + 8 + k));
      for (let k = 0; k < 2; k++) (surface[i * 2 + k] = from.getFloat32(o + 12 + k * 4, true)), (light[i * 2 + k] = from.getUint16(o + 20 + k * 2, true));
    }
    const g = (this.shape = new THREE.BufferGeometry()), rest = raw.buffer.slice(n * 24);
    // what it is made of, which lamp it is part of, and the wall it hangs on
    const looks = new Float32Array(n * 4), mores = new Float32Array(n * 4), plane = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const [r, gr, b, gloss, metal, map, lamp, wall] = d.mats[place[i * 4 + 3]], on = aim[i * 4 + 3];
      looks.set([r, gr, b, gloss], i * 4);
      mores.set([metal, map, lamp, wall], i * 4);
      if (on > 0) plane.set([d.planes[on][0], d.planes[on][3], d.planes[on][1], d.planes[on][2]], i * 4);
    }
    for (const [k, a] of Object.entries({ looks, mores, plane })) g.setAttribute(k, new THREE.BufferAttribute(a, 4));
    g.setAttribute("position", new THREE.BufferAttribute(place, 4, true)); // only so three.js can count
    g.setAttribute("place", new THREE.BufferAttribute(place, 4, true));
    g.setAttribute("aim", new THREE.BufferAttribute(aim, 4, true));
    g.setAttribute("surface", new THREE.BufferAttribute(surface, 2));
    g.setAttribute("spot", new THREE.BufferAttribute(light, 2, true));
    g.setIndex(new THREE.BufferAttribute(d.wide ? new Uint32Array(rest) : new Uint16Array(rest), 1));
    const target = (w, h, small) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: small, minFilter: small ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
    this.sums = [{ out: target(lights[0].image.width, lights[0].image.height, false), from: lights }, { out: target(512, 256, true), from: envs }];
    this.sums[1].out.texture.wrapS = THREE.RepeatWrapping;
    const v3 = (a) => new THREE.Vector3(...a);
    this.uniforms = {
      lo: { value: v3(d.lo) }, hi: { value: v3(d.hi) }, eye: { value: new THREE.Vector3() }, cut: { value: 99 }, exposure: { value: 1 }, least: { value: 0 }, MID: { value: v3(d.eye) }, LOW: { value: v3(d.low) }, TOP: { value: v3(d.top) },
      lamps: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) },
      light: { value: this.sums[0].out.texture }, env: { value: this.sums[1].out.texture }, ...Object.fromEntries(d.maps.map((m, i) => [`m_${m}`, { value: maps[i] }])),
    };
    const code = { uniforms: this.uniforms, vertexShader: VERT, fragmentShader: frag(d.maps) };
    // The backs a little further away, so they never show through at an edge
    this.materials = [new THREE.ShaderMaterial(code), new THREE.ShaderMaterial({ ...code, defines: { BACKS: 1 }, side: THREE.BackSide, polygonOffset: true, polygonOffsetFactor: 3, polygonOffsetUnits: 40 })];
    for (const m of this.materials) {
      const mesh = new THREE.Mesh(g, m);
      mesh.frustumCulled = false;
      this.group.add(mesh);
    }
    this.panes();
  }

  /** Outside the windows: a bright or a dark sky, seen from inside only. */
  panes() {
    this.sky = { value: new THREE.Color() };
    if (!this.d.skies.length) return;
    const g = new THREE.BufferGeometry(), index = [];
    this.d.skies.forEach(([p, q, r, , n], i) => {
      const [a, b] = [[q[0] - p[0], q[2] - p[2], q[1] - p[1]], [r[0] - p[0], r[2] - p[2], r[1] - p[1]]];
      const c = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; // which way it looks as listed
      index.push(...(c[0] * n[0] + c[2] * n[1] > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => k + i * 4));
    });
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.d.skies.flatMap((s) => s.slice(0, 4).flatMap(([x, y, z]) => [x, z, y])), 3));
    g.setIndex(index);
    this.group.add(new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { sky: this.sky, cut: this.uniforms.cut }, vertexShader: "varying float h; void main() { h = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying float h; uniform vec3 sky; uniform float cut; void main() { if (h > cut) discard; gl_FragColor = vec4(sky * (0.82 + 0.03 * h), 1.0); }" })));
  }

  close() {
    this.scene.traverse((o) => (o.geometry?.dispose(), o.material?.dispose()));
    for (const { out, from } of this.sums) out.dispose(), from.forEach((t) => t.dispose());
  }
}

export class RealRooms {
  /** `open(path)` gives a file of the home as a Blob; `loading(room|null, n, of)`, `failed(room, error)` and `stopped(text)` say how it goes. */
  static async make(view, open, on) {
    const files = new Files(open);
    return new RealRooms(view, files, readIndex(await files.json("index.json")), on);
  }

  constructor(view, files, index, { loading = () => {}, failed = () => {}, stopped = () => {} } = {}) {
    Object.assign(this, { view, files, index, loading: (...a) => this.on && loading(...a), failed, stopped, on: false, rooms: new Map(), floor: new Map(), trims: new Map(), waiting: new Map(), lamps: new Map(), turn: 0 });
    this.by = [0, 1, 2, 3].map(() => new THREE.Vector3());
    this.sumScene = new THREE.Scene();
    this.sumMaterial = new THREE.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, c: { value: null }, d: { value: null }, by: { value: this.by } }, vertexShader: SUM_VERT, fragmentShader: SUM, depthTest: false, depthWrite: false });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sumMaterial);
    sheet.frustumCulled = false;
    this.sumScene.add(sheet);
    this.sumCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    // What a graphics chip refuses would otherwise only be seen as an empty picture
    view.renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
      const why = [gl.getShaderInfoLog(vertex), gl.getShaderInfoLog(fragment), gl.getProgramInfoLog(program)].filter(Boolean).join(" ").replace(/\s+/g, " ").slice(0, 240);
      this.trouble(`This device's graphics refused it: ${why || "no reason given"}`);
    };
    this.lost = () => this.trouble("The graphics ran out of memory. Reload the page to go on.");
    view.renderer.domElement.addEventListener("webglcontextlost", this.lost);
    this.plain = view.renderer.render.bind(view.renderer);
  }

  /** Draws in the place of the ordinary picture. */
  paint(scene, camera) {
    if (!this.on) return (this.told = null), this.plain(scene, camera);
    if (!this.view.focus.room) return this.house(scene, camera);
    const room = this.now() ?? this.floor.get(this.pictureOf(this.view.focus.room)); // the floor's smaller one until its own is there
    return room ? this.draw(room, camera) : this.plain(scene, camera);
  }

  /** Which picture shows this room, if there is one. */
  pictureOf(room) {
    return Object.keys(this.index.rooms).find((k) => this.index.rooms[k].includes(room)) ?? null;
  }

  /** The lights as they are placed now: which of them works which lamp. */
  follow(placed) {
    this.lamps = lampsOf(this.index, placed);
  }

  /** The house itself was drawn again: the tops of its walls may be elsewhere. */
  replanned() {
    for (const { mesh } of this.trims.values()) mesh.geometry.dispose(), mesh.material.dispose();
    this.trims.clear();
  }

  close() {
    this.on = false;
    this.closed = true;
    this.view.renderer.domElement.removeEventListener("webglcontextlost", this.lost);
    this.view.renderer.debug.onShaderError = null;
    for (const room of [...this.rooms.values(), ...this.floor.values()]) room?.close();
    this.replanned();
    this.files.close();
    this.sumMaterial.dispose();
  }

  /** Back to the ordinary look, and says why. */
  trouble(text) {
    if (!this.on) return;
    this.on = false;
    this.stopped(text);
    this.view.draw();
  }

  /** The room to draw this way: none while it is still loading, or when there is no picture of it. */
  now() {
    const id = this.pictureOf(this.view.focus.room);
    if (!id) return null;
    if (!this.rooms.has(id)) return void this.get(id).catch(() => {});
    return this.rooms.get(id);
  }

  get(id) {
    if (this.rooms.has(id)) return Promise.resolve(this.rooms.get(id));
    if (!this.waiting.has(id)) {
      this.loading(id);
      this.waiting.set(id, Room.open(this.files, id, SIZE.room).then(
        (room) => {
          this.waiting.delete(id);
          if (this.closed) return void room.close();
          room.used = ++this.turn;
          this.rooms.set(id, room);
          for (const old of [...this.rooms.values()].sort((a, b) => a.used - b.used).slice(0, Math.max(0, this.rooms.size - KEEP))) this.rooms.delete(old.id), old.close();
          this.loading(null);
          this.view.draw();
          return room;
        },
        (error) => {
          this.failed(id, error); // stays in `waiting`, so it isn't tried again with every picture drawn
          throw error;
        }));
    }
    return this.waiting.get(id);
  }

  /** How strong each lamp is, from the readings the picture itself uses. */
  weigh(room) {
    const day = room.d.still || this.view.day;
    return room.d.groups.map((id) => {
      if (id === "day") return [0.022 + day * 0.95, 0.026 + day * 0.95, 0.036 + day * 0.95];
      const lights = this.lamps.get(id) ?? [], sum = [0, 0, 0];
      for (const entity of lights) {
        const r = this.view.readings?.get(entity);
        if (!r?.on) continue;
        const c = new THREE.Color().setRGB(...r.color, THREE.SRGBColorSpace), p = 0.1 + 0.9 * (r.brightness ?? 1), most = Math.max(c.r, c.g, c.b);
        [c.r, c.g, c.b].forEach((x, i) => (sum[i] += ((0.5 + (0.5 * x) / most) * p) / lights.length)); // two lights drawn as one lamp share it
      }
      return sum;
    });
  }

  /** Everything in view at once. The rooms take the place of the plain ones together, once all of them are there: one by one it would keep flickering. */
  house(scene, camera) {
    const { view } = this, levels = new Map(view.levels.filter((l) => l.group.visible).map((l) => [l.level.id, l])), want = Object.keys(this.index.rooms).filter((id) => levels.has(view.rooms.get(this.index.rooms[id][0])?.level.level.id));
    const ready = want.every((id) => this.floor.has(id)), have = ready ? want.map((id) => this.floor.get(id)).filter(Boolean) : [], away = [];
    this.want = want;
    this.tell();
    this.fill();
    const plain = new Set(have.flatMap((r) => this.index.rooms[r.id]).map((id) => view.rooms.get(id)?.material));
    scene.traverse((o) => { if (o.visible && plain.has(o.material)) away.push(o); });
    // their doors too: those are part of the realistic rooms
    const mine = new Set(have.flatMap((r) => this.index.rooms[r.id]));
    for (const leaf of view.leaves.values()) if (leaf.rooms.length && leaf.rooms.every((id) => mine.has(id))) for (const o of [leaf.object, leaf.made?.object]) if (o?.visible) away.push(o);
    for (const { object: o } of view.effects.fans.values()) if (o.visible && have.some(({ d }) => o.parent === levels.get(d.level)?.group && o.position.x > d.low[0] && o.position.x < d.top[0] && o.position.z > d.low[2] && o.position.z < d.top[2])) away.push(o);
    for (const o of away) o.visible = false;
    this.plain(scene, camera);
    for (const o of away) o.visible = true;
    const r = view.renderer, was = r.autoClear;
    const all = have.reduce((s, x) => s + this.sum(x) * x.d.area, 0) / Math.max(1, have.reduce((s, x) => s + x.d.area, 0));
    r.autoClear = false;
    for (const room of have) this.draw(room, camera, view.plan.cut, all);
    if (have.length) this.trim(levels, camera);
    r.autoClear = was;
  }

  /** The tops of the cut walls, and the floor in the doorways between two rooms. */
  trim(levels, camera) {
    const { view } = this, day = view.day;
    for (const [id, entry] of levels) {
      if (!Object.values(this.index.rooms).some(([room]) => view.rooms.get(room)?.level === entry)) continue;
      if (!this.trims.has(id)) {
        const cut = view.plan.cut + 0.004, at = [], tone = [];
        for (const { from, to, t, length, openings } of entry.level.walls) {
          const u = [(to[0] - from[0]) / length, (to[1] - from[1]) / length], n = [-u[1], u[0]].map((x) => x * (t / 2 + 0.012)); // a hair wider, or light shows through at the edge
          const [start, end] = [from, to].map((p) => (entry.level.walls.some((w) => (w.from !== from || w.to !== to) && [w.from, w.to].some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.3)) ? t / 2 : 0));
          const strip = (a, b, z, c) => {
            const p = [[a, 1], [b, 1], [b, -1], [a, -1]].map(([l, s]) => [from[0] + u[0] * l + n[0] * s, z, from[1] + u[1] * l + n[1] * s]);
            for (const i of [0, 1, 2, 0, 2, 3]) at.push(...p[i]), tone.push(...c);
          };
          let a = -start;
          strip(a, length + end, 0.002, [0.3, 0.17, 0.08]);
          for (const o of [...openings].sort((p, q) => p.at - q.at)) {
            if (o.type === "window" && o.sill >= cut) continue;
            strip(a, o.at, cut, [0.36, 0.36, 0.35]);
            if (o.type === "window") strip(o.at, o.at + o.w, o.sill, [0.3, 0.17, 0.08]);
            a = o.at + o.w;
          }
          strip(a, length + end, cut, [0.36, 0.36, 0.35]);
        }
        // closets nobody looked into: a floor, or the lawn would show. Stairs go down through some
        for (const room of entry.level.rooms.filter((r) => this.pictureOf(r.id) && !this.index.open.includes(r.id))) {
          const flat = room.at.map(([x, y]) => new THREE.Vector2(x, y));
          for (const i of THREE.ShapeUtils.triangulateShape(flat, []).flat()) at.push(room.at[i][0], -0.012, room.at[i][1]), tone.push(0.3, 0.26, 0.21);
        }
        const g = new THREE.BufferGeometry(), scene = new THREE.Scene(), by = { value: 1 };
        g.setAttribute("position", new THREE.Float32BufferAttribute(at, 3));
        g.setAttribute("tone", new THREE.Float32BufferAttribute(tone, 3));
        const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { by }, vertexShader: "attribute vec3 tone; varying vec3 c; void main() { c = tone; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }", fragmentShader: "varying vec3 c; uniform float by; void main() { gl_FragColor = vec4(pow(c, vec3(0.6)) * by, 1.0); }" }));
        scene.add(mesh);
        this.trims.set(id, { scene, mesh, by });
      }
      const { scene, mesh, by } = this.trims.get(id);
      mesh.position.copy(entry.group.position);
      by.value = 0.45 + 0.55 * day;
      this.plain(scene, camera);
    }
  }

  /** Whether rooms in view are still on their way. */
  get filling() {
    return !this.want || this.want.some((id) => !this.floor.has(id));
  }

  /** How many of the rooms in view are there. */
  tell() {
    const left = this.want.filter((id) => !this.floor.has(id)), text = left.length ? `${this.want.length - left.length + 1}/${this.want.length}` : "";
    if (text === this.told) return;
    this.told = text;
    if (left.length) this.loading(left[0], this.want.length - left.length + 1, this.want.length);
    else this.loading(null);
  }

  /** Fetches the rooms for that, with smaller pictures: from here nobody sees the difference, and a phone's memory does.
   *  First those in view, then the other floors, so those are there when they are asked for. */
  fill() {
    this.busy ??= new Set();
    const next = () => [...this.want, ...Object.keys(this.index.rooms)].find((id) => !this.floor.has(id) && !this.busy.has(id));
    for (let id; this.on && this.busy.size < AT_ONCE && (id = next()); ) {
      this.busy.add(id);
      Room.open(this.files, id, SIZE.floor).then(
        (room) => {
          if (this.closed) return room.close();
          this.floor.set(id, room);
          if (this.on) this.ready(room);
        },
        (error) => {
          if (this.closed) return;
          this.floor.set(id, null);
          this.failed(id, error);
        }).then(() => {
        this.busy.delete(id);
        if (this.closed || !this.on) return;
        this.tell();
        this.fill();
        if (!this.busy.size || this.want.every((k) => this.floor.has(k))) this.view.draw();
      });
    }
  }

  sum(room) {
    return this.weigh(room).reduce((s, v, i) => s + ((v[0] + v[1] + v[2]) / 3) * room.d.energy[i], 0);
  }

  /** Adds up its light for how the lamps are now. */
  light(room, cut, all) {
    const by = this.weigh(room).map((v, i) => v.map((x) => x * room.d.gain[i])), key = [...by.flat(), this.view.day, all, cut].map((x) => x.toFixed(3)).join(), r = this.view.renderer, u = room.uniforms;
    if (key !== room.key) {
      room.key = key;
      for (let i = 0; i < 4; i++) u.lamps.value[i].set(...(by[i] ?? [0, 0, 0])).divideScalar(room.d.gain[i] ?? 1);
      for (const [k, { out, from }] of room.sums.entries()) {
        for (let i = 0; i < 4; i++) this.by[i].set(...(by[i] ?? [0, 0, 0])).multiplyScalar(k ? SCALE : (room.d.top_[i] ?? 1)); // each picture has its own white
        "abcd".split("").forEach((k, i) => (this.sumMaterial.uniforms[k].value = from[i] ?? from[0]));
        r.setRenderTarget(out);
        this.plain(this.sumScene, this.sumCamera);
      }
      r.setRenderTarget(null);
      u.cut.value = cut;
      u.exposure.value = 0.62 / (0.17 + 0.8 * all); // the eye gets used to it, partly
      u.least.value = 0.05 * all + 0.002; // a little light everywhere, or what stands against a wall is black from behind
      const d = this.view.day;
      room.sky.value.setRGB(0.03 + 0.8 * d, 0.04 + 0.86 * d, 0.075 + 0.86 * d, THREE.NoColorSpace);
    }
  }

  draw(room, camera, cut = 99, all = this.sum(room)) {
    if (room.used !== this.turn) room.used = ++this.turn;
    this.light(room, cut, all);
    const u = room.uniforms, at = this.view.levels.find((l) => l.level.id === room.d.level).group.position;
    room.group.position.copy(at);
    u.eye.value.copy(camera.position).sub(at);
    this.plain(room.scene, camera);
    this.ready(room);
  }

  /** Draws it once where nobody sees it: what the graphics have to prepare is done before the room is shown, and it tells whether anything comes out. */
  ready(room) {
    if (room.seen) return;
    room.seen = true; // asked once a room: it makes the page wait
    if (!room.key) this.light(room, 99, this.sum(room));
    if (this.shows(room)) return;
    const gl = this.view.renderer.getContext(), name = gl.getExtension("WEBGL_debug_renderer_info");
    this.trouble(`This device's graphics drew nothing (code ${gl.getError()}, ${gl.getParameter(name ? name.UNMASKED_RENDERER_WEBGL : gl.RENDERER)}).`);
  }

  /** Whether anything at all comes out, looked at from straight above in a tiny picture. */
  shows(room) {
    const r = this.view.renderer, { low, top } = room.d, w = top[0] - low[0], d = top[2] - low[2], at = room.group.position, u = room.uniforms;
    const camera = new THREE.OrthographicCamera(-w / 2, w / 2, d / 2, -d / 2, 0.1, 200), small = new THREE.WebGLRenderTarget(16, 16), eye = u.eye.value.clone(), was = r.autoClear;
    camera.position.set(at.x + (low[0] + top[0]) / 2, at.y + 100, at.z + (low[2] + top[2]) / 2);
    camera.up.set(0, 0, -1);
    camera.lookAt(camera.position.x, 0, camera.position.z);
    u.eye.value.copy(camera.position).sub(at);
    r.autoClear = true;
    const alpha = r.getClearAlpha();
    r.setClearAlpha(0);
    r.setRenderTarget(small);
    this.plain(room.scene, camera);
    const px = new Uint8Array(16 * 16 * 4);
    r.readRenderTargetPixels(small, 0, 0, 16, 16, px);
    r.setRenderTarget(null);
    r.setClearAlpha(alpha);
    r.autoClear = was;
    u.eye.value.copy(eye);
    small.dispose();
    this.covered = px.filter((x, i) => i % 4 === 3 && x > 0).length;
    return this.covered > 25; // of 256
  }
}
