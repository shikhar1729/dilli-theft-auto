// The lane graph traffic drives on: one polyline per direction of every drivable
// road, offset to keep left, and linked to the lanes it can continue onto.
import type { Road } from './map';
import { ROAD_TYPE, SegmentIndex, distToSeg, segParam } from './map';
import { offsetPolyline } from './geom';

/** Where a lane can be joined: the lane, the distance along it, and a safe speed for the turn. */
export interface LaneLink { lane: number; s: number; v: number }
/** Vehicles leave the lane at `exit`, a little before its end, to curve through the junction. */
export interface Lane { x: number[]; z: number[]; cum: number[]; len: number; exit: number; next: LaneLink[]; speed: number }

/** Road centrelines that meet do so within this distance (metres). */
const JOIN = 1.5;
/** Room left between the edge of a crossing road and the start of a turn. */
const CLEARANCE = 3;

/** Index of the polyline segment containing distance s. */
export function laneIndexAt(l: { cum: number[] }, s: number) {
  let lo = 0, hi = l.cum.length - 1;
  while (lo < hi - 1) { const m = (lo + hi) >> 1; if (l.cum[m] <= s) lo = m; else hi = m; }
  return lo;
}

/** Unit direction of travel at distance s. */
export function laneDir(l: Lane, s: number): [number, number] {
  const i = laneIndexAt(l, s);
  const dx = l.x[i + 1] - l.x[i], dz = l.z[i + 1] - l.z[i];
  const L = Math.hypot(dx, dz) || 1;
  return [dx / L, dz / L];
}

export function lanePoint(l: Lane, s: number): [number, number] {
  const i = laneIndexAt(l, s);
  const t = Math.max(0, Math.min(1, (s - l.cum[i]) / (l.cum[i + 1] - l.cum[i] || 1)));
  return [l.x[i] + (l.x[i + 1] - l.x[i]) * t, l.z[i] + (l.z[i + 1] - l.z[i]) * t];
}

/** Cumulative length along a polyline. */
function lengths(x: number[], z: number[]) {
  const cum = [0];
  for (let i = 1; i < x.length; i++) cum.push(cum[i - 1] + Math.hypot(x[i] - x[i - 1], z[i] - z[i - 1]));
  return cum;
}

/** A short curved lane that carries a vehicle from distance s on one lane onto a linked lane. */
export function turnLane(from: Lane, s: number, to: Lane, link: LaneLink): Lane {
  const [x0, z0] = lanePoint(from, s), [x3, z3] = lanePoint(to, link.s);
  const [ax, az] = laneDir(from, s), [bx, bz] = laneDir(to, link.s);
  // Bezier handles that approximate an arc: longer the more the turn doubles back.
  const h = Math.hypot(x3 - x0, z3 - z0) * (0.36 + 0.3 * Math.max(0, -(ax * bx + az * bz)));
  const x: number[] = [], z: number[] = [], n = 10;
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    const c0 = u * u * u, c1 = 3 * u * u * t, c2 = 3 * u * t * t, c3 = t * t * t;
    x.push(c0 * x0 + c1 * (x0 + ax * h) + c2 * (x3 - bx * h) + c3 * x3);
    z.push(c0 * z0 + c1 * (z0 + az * h) + c2 * (z3 - bz * h) + c3 * z3);
  }
  const cum = lengths(x, z), len = cum[n];
  return { x, z, cum, len, exit: len, next: [link], speed: link.v };
}

function reversed(p: number[]) {
  const o: number[] = [];
  for (let i = p.length - 2; i >= 0; i -= 2) o.push(p[i], p[i + 1]);
  return o;
}

/** A lane together with the centreline it was offset from (vertex for vertex). */
interface Source { lane: Lane; centre: number[]; half: number; twoWay: boolean }

/** `elevated` tells which roads run on a flyover deck; traffic stays on the ground. */
export function buildLanes(roads: Road[], elevated: (road: number) => boolean): Lane[] {
  const sources: Source[] = [];
  roads.forEach((r, ri) => {
    if (r.t > ROAD_TYPE.minor || elevated(ri)) return;
    if (r.p.length < 4) return;
    const speed = r.t <= 2 ? 13 : r.t === 3 ? 11 : 8;
    const add = (centre: number[], off: number) => {
      const q = off ? offsetPolyline(centre, off) : centre;
      const x: number[] = [], z: number[] = [];
      for (let i = 0; i < q.length; i += 2) { x.push(q[i]); z.push(q[i + 1]); }
      const cum = lengths(x, z), len = cum[cum.length - 1];
      // Short pieces stay in: they are often the link between two junctions.
      if (len < 1) return;
      sources.push({ lane: { x, z, cum, len, exit: len, next: [], speed }, centre, half: r.w / 2, twoWay: r.o !== 1 && r.o !== -1 });
    };
    // Keep left: offset to the left of travel (negative = left).
    if (r.o === 1) add(r.p, r.w > 9 ? -r.w / 4 : 0);
    else if (r.o === -1) add(reversed(r.p), r.w > 9 ? -r.w / 4 : 0);
    else { add(r.p, -r.w / 4); add(reversed(r.p), -r.w / 4); }
  });
  linkLanes(sources);
  const lanes = sources.map((s) => s.lane);
  closeDeadEnds(lanes);
  return lanes;
}

/**
 * Removes links into lanes that lead nowhere (one-way stubs at the map edge), so a
 * vehicle never drives into one. The lanes keep their places, without links.
 */
function closeDeadEnds(lanes: Lane[]) {
  const into: number[][] = lanes.map(() => []);
  lanes.forEach((l, i) => l.next.forEach((n) => into[n.lane].push(i)));
  const dead = lanes.map((_, i) => i).filter((i) => !lanes[i].next.length);
  while (dead.length) {
    const d = dead.pop()!;
    for (const i of into[d]) {
      const l = lanes[i];
      if (!l.next.length) continue;
      l.next = l.next.filter((n) => n.lane !== d);
      if (!l.next.length) dead.push(i);
    }
  }
}

/**
 * Links each lane's end to every lane whose road passes through the same point.
 * At a T-junction the stem ends partway along the through road, so a link can
 * join another lane at any distance, not only at its start.
 */
function linkLanes(sources: Source[]) {
  const index = new SegmentIndex(24);
  const owner: { lane: number; seg: number }[] = [];
  sources.forEach(({ centre }, lane) => {
    for (let i = 0; i + 3 < centre.length; i += 2) {
      index.add(centre[i], centre[i + 1], centre[i + 2], centre[i + 3]);
      owner.push({ lane, seg: i / 2 });
    }
  });
  sources.forEach(({ lane: from, centre, half, twoWay }) => {
    const ex = centre[centre.length - 2], ez = centre[centre.length - 1];
    const [d1x, d1z] = laneDir(from, from.len);
    let widest = half;
    let back: LaneLink | undefined;
    index.query(ex, ez, JOIN, (id) => {
      const ax = index.ax[id], az = index.az[id], bx = index.bx[id], bz = index.bz[id];
      if (distToSeg(ex, ez, ax, az, bx, bz) > JOIN) return;
      const { lane, seg } = owner[id];
      const to = sources[lane].lane;
      const at = to.cum[seg] + (to.cum[seg + 1] - to.cum[seg]) * segParam(ex, ez, ax, az, bx, bz);
      // Nothing left to drive: this is the lane's own far end.
      if (to.len - at < JOIN * 2 && at > 0) return;
      // Join clear of the junction, however much lane is left beyond it.
      const s = at + Math.min(half + CLEARANCE, (to.len - at) * 0.45);
      // The same spot can match through both segments either side of a vertex, or through several cells.
      if (from.next.some((n) => n.lane === lane && Math.abs(n.s - s) < JOIN * 2)) return;
      const [d2x, d2z] = laneDir(to, at);
      const cos = d1x * d2x + d1z * d2z;
      // No immediate U-turns, unless the street turns out to be a dead end.
      if (cos < -0.6) { if (twoWay && at === 0) back ??= { lane, s, v: 3 }; return; }
      widest = Math.max(widest, sources[lane].half);
      from.next.push({ lane, s, v: 4.5 + 8.5 * Math.max(0, cos) ** 2 });
    });
    if (!from.next.length && back) from.next.push(back);
    from.exit = from.len - Math.min(widest + CLEARANCE, from.len * 0.45);
  });
}
