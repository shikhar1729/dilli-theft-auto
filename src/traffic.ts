// Delhi traffic: autos, buses, hatchbacks and taxis keeping left (India drives on
// the left), plus a few unbothered cows. Vehicles live near the player only.
import * as THREE from 'three';
import type { MapData, RoadNetwork } from './map';
import { terrainHeight } from './terrain';
import { buildLanes, laneDir, laneIndexAt, lanePoint, turnLane, Lane, LaneLink } from './lanes';
import { buildTraffic, TrafficKind } from './vehicles/models';
import type { Obstacle } from './physics';
import { bakeVertexColored } from './geom';

interface Vehicle {
  /** The lane being driven, or the curve through a junction while `turning`. */
  path: Lane; turning: boolean;
  /** Where to go at the end of the path, chosen on joining it. */
  link: LaneLink | undefined;
  s: number; v: number; vmax: number; kind: TrafficKind; obj: THREE.Group;
  x: number; z: number; yaw: number; vx: number; vz: number; stop: number; honked: number; len: number;
  lastHit: number; touch: number;
  /** Seconds spent blocked by other traffic; negative while pushing through. */
  wait: number;
}
interface Cow { x: number; z: number; yaw: number; nudge: number }

const KINDS: { kind: TrafficKind; w: number; colors: string[] }[] = [
  { kind: 'auto', w: 0.34, colors: ['#1f8a3a'] },
  { kind: 'hatch', w: 0.26, colors: ['#f2f2f0', '#c8ccd0', '#b3242a', '#2a4f8a', '#3a3a3c', '#e6e2d8'] },
  { kind: 'sedan', w: 0.2, colors: ['#f2f2f0', '#9aa0a6', '#1e2a44', '#5a1f1f'] },
  { kind: 'taxi', w: 0.08, colors: ['#18181a'] },
  { kind: 'bus', w: 0.12, colors: ['#c0392b', '#2e8b3e'] },
];

export class Traffic {
  readonly group = new THREE.Group();
  private lanes: Lane[] = [];
  private vehicles: Vehicle[] = [];
  private cows: Cow[] = [];
  private pool = new Map<string, THREE.Group[]>();
  target = 36;
  radius = 380;
  onHonk: (x: number, z: number) => void = () => {};
  onMoo: () => void = () => {};

  private cowMesh: THREE.InstancedMesh | null = null;

  constructor(map: MapData, roads: RoadNetwork) {
    this.group.name = 'traffic';
    this.lanes = buildLanes(map.roads, (road) => roads.deck.has(road));
    // Cows on verges, mostly in East Delhi and the older northern lanes (placed by the map build).
    for (let i = 0; i < map.cows.length; i += 3) this.cows.push({ x: map.cows[i], z: map.cows[i + 1], yaw: map.cows[i + 2], nudge: 0 });
    if (this.cows.length) {
      const geo = bakeVertexColored(cowMesh())!;
      this.cowMesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), this.cows.length);
      this.cowMesh.castShadow = true;
      this.cows.forEach((c, i) => this.placeCow(c, i));
      this.cowMesh.computeBoundingSphere();
      this.group.add(this.cowMesh);
    }
  }

  private placeCow(c: Cow, i: number) {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(c.x, terrainHeight(c.x, c.z), c.z),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(0, c.yaw, c.nudge > 0 ? Math.sin(c.nudge * 30) * 0.05 * c.nudge : 0)),
      new THREE.Vector3(1, 1, 1),
    );
    this.cowMesh!.setMatrixAt(i, m);
    this.cowMesh!.instanceMatrix.needsUpdate = true;
  }

  private take(kind: TrafficKind, color: string) {
    const k = kind + color;
    const list = this.pool.get(k);
    const obj = list?.pop() ?? buildTraffic(kind, color);
    obj.visible = true;
    this.group.add(obj);
    return obj;
  }
  private release(v: Vehicle) {
    this.group.remove(v.obj);
    const k = v.kind + (v.obj.userData.color as string);
    if (!this.pool.has(k)) this.pool.set(k, []);
    this.pool.get(k)!.push(v.obj);
  }

  clear() {
    for (const v of this.vehicles) this.release(v);
    this.vehicles = [];
  }

  private spawn(fx: number, fz: number, rnd: () => number, avoid?: (x: number, z: number) => boolean) {
    for (let t = 0; t < 30; t++) {
      const l = this.lanes[Math.floor(rnd() * this.lanes.length)];
      if (!l.next.length) continue;
      const s = rnd() * l.len;
      const i = laneIndexAt(l, s);
      const d = Math.hypot(l.x[i] - fx, l.z[i] - fz);
      if (d < 110 || d > this.radius) continue;
      if (avoid?.(l.x[i], l.z[i])) continue;
      if (this.vehicles.some((v) => Math.hypot(v.x - l.x[i], v.z - l.z[i]) < 14)) continue;
      let r = rnd() * KINDS.reduce((a, k) => a + k.w, 0);
      let K = KINDS[0];
      for (const k of KINDS) { r -= k.w; if (r <= 0) { K = k; break; } }
      if (K.kind === 'bus' && l.speed < 11) K = KINDS[1];
      const color = K.colors[Math.floor(rnd() * K.colors.length)];
      const obj = this.take(K.kind, color);
      obj.userData.color = color;
      const vmax = l.speed * (K.kind === 'auto' ? 0.85 : K.kind === 'bus' ? 0.8 : 1) * (0.85 + rnd() * 0.3);
      this.vehicles.push({ path: l, turning: false, link: pickLink(l, rnd), s, v: vmax * 0.8, vmax, kind: K.kind, obj, x: l.x[i], z: l.z[i], yaw: 0, vx: 0, vz: 0, stop: 0, honked: 0, len: K.kind === 'bus' ? 11.5 : K.kind === 'auto' ? 2.8 : 4.3, lastHit: -1e9, touch: 0, wait: 0 });
      return;
    }
  }

  /** Moves a vehicle that has run off its path onto the next one. Returns false when there is none. */
  private advance(v: Vehicle, rnd: () => number) {
    // Short lanes can put several junctions within one step.
    for (let n = 0; n < 4 && v.s >= v.path.exit; n++) {
      if (!v.link) return false;
      const to = this.lanes[v.link.lane];
      if (v.turning) {
        v.s = v.link.s + (v.s - v.path.len);
        v.path = to;
        v.link = pickLink(to, rnd);
      } else {
        v.path = turnLane(v.path, Math.min(v.s, v.path.len), to, v.link);
        v.s = 0;
      }
      v.turning = !v.turning;
    }
    return true;
  }

  update(dt: number, focusX: number, focusZ: number, player: { x: number; z: number; vx: number; vz: number } | null, rnd = Math.random, avoid?: (x: number, z: number) => boolean) {
    // Population control.
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      if (Math.hypot(v.x - focusX, v.z - focusZ) > this.radius + 60) { this.release(v); this.vehicles.splice(i, 1); }
    }
    let spawns = 0;
    while (this.vehicles.length < this.target && spawns++ < 3) this.spawn(focusX, focusZ, rnd, avoid);

    const now = performance.now();
    for (let i = this.vehicles.length - 1; i >= 0; i--) {
      const v = this.vehicles[i];
      // A vehicle pinned against the player for a while gives up and leaves (no deadlocks).
      v.touch = now - v.lastHit < 250 ? v.touch + dt : 0;
      if (v.touch > 1.8) { this.release(v); this.vehicles.splice(i, 1); continue; }
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      // Look ahead for the player and other traffic.
      let gap = Infinity;
      const check = (x: number, z: number, len: number) => {
        const dx = x - v.x, dz = z - v.z;
        const ahead = dx * fx + dz * fz;
        const side = Math.abs(dx * -fz + dz * fx);
        if (ahead > 0 && side < 2.6) gap = Math.min(gap, ahead - len / 2 - v.len / 2);
      };
      if (player) check(player.x, player.z, 4.3);
      const playerGap = gap;
      for (const o of this.vehicles) {
        if (o === v || Math.abs(o.x - v.x) > 30 || Math.abs(o.z - v.z) > 30) continue;
        const along = fx * -Math.sin(o.yaw) + fz * -Math.cos(o.yaw);
        // Oncoming vehicles keep to their own lane, even on streets too narrow to tell.
        if (along < -0.5) continue;
        // After a stand-off at a junction, squeeze past cross traffic but never through the queue ahead.
        if (v.wait < 0 && along < 0.7) continue;
        check(o.x, o.z, o.len);
      }
      if (v.wait < 0) v.wait = Math.min(0, v.wait + dt);
      else if (v.v < 0.3 && gap < 4 && gap < playerGap) { v.wait += dt; if (v.wait > 2 + v.vmax * 0.1) v.wait = -3; }
      else v.wait = 0;
      let target = v.vmax;
      // Slow down for the turn ahead, and stay slow through it.
      if (v.turning) target = Math.min(target, v.path.speed);
      else if (v.link) target = Math.min(target, Math.sqrt(v.link.v ** 2 + 6 * Math.max(0, v.path.exit - v.s)));
      if (gap < 18) target = Math.min(target, Math.max(0, (gap - 3) * 0.8));
      if (v.stop > 0) { v.stop -= dt; target = 0; }
      v.v += Math.max(-9 * dt, Math.min(3 * dt, target - v.v));
      // Honk when blocked by the player, Delhi style.
      v.honked -= dt;
      if (player && gap < 8 && v.honked <= 0 && Math.hypot(player.x - v.x, player.z - v.z) < 40) { v.honked = 3 + Math.random() * 4; this.onHonk(v.x, v.z); }
      v.s += v.v * dt;
      if (!this.advance(v, rnd)) { this.release(v); this.vehicles.splice(i, 1); continue; }
      const [nx, nz] = lanePoint(v.path, v.s);
      const [dx, dz] = laneDir(v.path, v.s);
      const yaw = Math.atan2(-dx, -dz);
      let dy = yaw - v.yaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      v.yaw += dy * Math.min(1, dt * 6);
      v.vx = (nx - v.x) / Math.max(dt, 1e-3); v.vz = (nz - v.z) / Math.max(dt, 1e-3);
      v.x = nx; v.z = nz;
      v.obj.position.set(nx, terrainHeight(nx, nz), nz);
      v.obj.rotation.y = v.yaw;
      for (const w of v.obj.userData.wheels as THREE.Object3D[]) w.rotation.x -= (v.v * dt) / 0.34;
    }
    this.cows.forEach((c, i) => { if (c.nudge > 0) { c.nudge = Math.max(0, c.nudge - dt); this.placeCow(c, i); } });
  }

  obstacles = (x: number, z: number, r: number): Obstacle[] => {
    const out: Obstacle[] = [];
    for (const v of this.vehicles) {
      if (Math.abs(v.x - x) > r + 8 || Math.abs(v.z - z) > r + 8) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const n = v.kind === 'bus' ? 4 : 2;
      const rad = v.kind === 'bus' ? 1.35 : v.kind === 'auto' ? 0.75 : 1.0;
      for (let k = 0; k < n; k++) {
        const off = (k / (n - 1) - 0.5) * (v.len - rad * 2);
        out.push({
          x: v.x + fx * off, z: v.z + fz * off, r: rad, vx: v.vx, vz: v.vz,
          hit: (impact) => { v.lastHit = performance.now(); v.stop = Math.max(v.stop, 1.5 + impact * 0.1); v.v *= 0.3; if (v.honked <= 0) { v.honked = 2; this.onHonk(v.x, v.z); } },
        });
      }
    }
    for (const c of this.cows) {
      if (Math.abs(c.x - x) > r + 4 || Math.abs(c.z - z) > r + 4) continue;
      const fx = -Math.sin(c.yaw), fz = -Math.cos(c.yaw);
      for (const off of [-0.7, 0.7]) out.push({ x: c.x + fx * off, z: c.z + fz * off, r: 0.75, vx: 0, vz: 0, hit: () => { if (c.nudge <= 0) this.onMoo(); c.nudge = 0.6; } });
    }
    return out;
  };

  get count() { return this.vehicles.length; }
  positions() { return this.vehicles.map((v) => ({ x: v.x, z: v.z, kind: v.kind })); }
}

function pickLink(l: Lane, rnd: () => number): LaneLink | undefined {
  return l.next[Math.floor(rnd() * l.next.length)];
}

function cowMesh() {
  const g = new THREE.Group();
  const white = new THREE.MeshLambertMaterial({ color: 0xf1ede4 });
  const grey = new THREE.MeshLambertMaterial({ color: 0x8c857a });
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 1.7), white);
  body.position.y = 1.05; body.castShadow = true;
  g.add(body);
  const head = new THREE.Group();
  head.position.set(0, 1.25, -0.95);
  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.4, 0.55), white);
  skull.position.z = -0.15; skull.castShadow = true;
  head.add(skull);
  for (const s of [-1, 1]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 6), grey);
    horn.position.set(s * 0.15, 0.3, -0.05); horn.rotation.z = -s * 0.4;
    head.add(horn);
  }
  g.add(head);
  const hump = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), white);
  hump.position.set(0, 1.45, -0.55); g.add(hump);
  for (const [x, z] of [[-0.25, -0.65], [0.25, -0.65], [-0.25, 0.65], [0.25, 0.65]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.75, 0.14), white);
    leg.position.set(x, 0.38, z); leg.castShadow = true; g.add(leg);
  }
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.6, 0.05), grey);
  tail.position.set(0, 1.0, 0.88); g.add(tail);
  return g;
}
