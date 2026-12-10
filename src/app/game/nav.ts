import { blocked, Footprint } from './collision';

/**
 * Route-finding for auto-walk (clicking or tapping the floor, the station keys, the HUD chips):
 * a straight line when nothing is in the way, otherwise the shortest way round the furniture.
 */
export interface Point {
  x: number;
  z: number;
}
export interface Area {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const CELL = 0.3;
/** routes keep this much clear of things, so following one never scrapes along a desk */
const MARGIN = 0.04;

/** Whether a circle of radius r can travel in a straight line from a to b. */
export function clearLine(a: Point, b: Point, list: readonly Footprint[], r: number): boolean {
  const len = Math.hypot(b.x - a.x, b.z - a.z);
  const steps = Math.max(1, Math.ceil(len / 0.15));
  for (let i = 0; i <= steps; i++) {
    const k = i / steps;
    if (blocked(list, a.x + (b.x - a.x) * k, a.z + (b.z - a.z) * k, r - 0.02)) return false;
  }
  return true;
}

/**
 * Waypoints from `from` to `to` (not including `from`), or null if there is no way through. If
 * `to` is inside something, the route ends at the nearest place you could actually stand.
 */
export function findPath(
  from: Point,
  to: Point,
  list: readonly Footprint[],
  r: number,
  area: Area,
): Point[] | null {
  if (!blocked(list, to.x, to.z, r - 0.02) && clearLine(from, to, list, r)) return [to];

  const w = Math.ceil((area.maxX - area.minX) / CELL) + 1;
  const h = Math.ceil((area.maxZ - area.minZ) / CELL) + 1;
  const cx = (i: number) => area.minX + (i % w) * CELL;
  const cz = (i: number) => area.minZ + Math.floor(i / w) * CELL;
  const free = new Int8Array(w * h); // 0 unknown, 1 free, -1 blocked
  const isFree = (i: number) =>
    (free[i] ||= blocked(list, cx(i), cz(i), r + MARGIN) ? -1 : 1) === 1;
  const cellOf = (p: Point) => {
    const ix = Math.min(w - 1, Math.max(0, Math.round((p.x - area.minX) / CELL)));
    const iz = Math.min(h - 1, Math.max(0, Math.round((p.z - area.minZ) / CELL)));
    return iz * w + ix;
  };
  /** the nearest free cell to a point, searching outward in rings */
  const nearestFree = (p: Point) => {
    const c = cellOf(p);
    if (isFree(c)) return c;
    const x0 = c % w;
    const z0 = Math.floor(c / w);
    for (let ring = 1; ring < 14; ring++) {
      let best = -1;
      let bestD = Infinity;
      for (let dz = -ring; dz <= ring; dz++)
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const x = x0 + dx;
          const z = z0 + dz;
          if (x < 0 || z < 0 || x >= w || z >= h) continue;
          const i = z * w + x;
          if (!isFree(i)) continue;
          const d = Math.hypot(cx(i) - p.x, cz(i) - p.z);
          if (d < bestD) {
            bestD = d;
            best = i;
          }
        }
      if (best >= 0) return best;
    }
    return -1;
  };

  const start = nearestFree(from);
  const goal = nearestFree(to);
  if (start < 0 || goal < 0) return null;

  // A* over the grid, eight directions, never cutting a corner
  const g = new Float32Array(w * h).fill(Infinity);
  const came = new Int32Array(w * h).fill(-1);
  const closed = new Uint8Array(w * h);
  const heap: number[] = [];
  const f = new Float32Array(w * h);
  const gx = goal % w;
  const gz = Math.floor(goal / w);
  const push = (i: number) => {
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const parent = (k - 1) >> 1;
      if (f[heap[parent]] <= f[heap[k]]) break;
      [heap[parent], heap[k]] = [heap[k], heap[parent]];
      k = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const a = k * 2 + 1;
        const b = a + 1;
        let m = k;
        if (a < heap.length && f[heap[a]] < f[heap[m]]) m = a;
        if (b < heap.length && f[heap[b]] < f[heap[m]]) m = b;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  g[start] = 0;
  f[start] = 0;
  push(start);
  let found = false;
  while (heap.length) {
    const cur = pop();
    if (cur === goal) {
      found = true;
      break;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const x = cur % w;
    const z = Math.floor(cur / w);
    for (let dz = -1; dz <= 1; dz++)
      for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dz) continue;
        const nx = x + dx;
        const nz = z + dz;
        if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
        const n = nz * w + nx;
        if (closed[n] || !isFree(n)) continue;
        if (dx && dz && (!isFree(z * w + nx) || !isFree(nz * w + x))) continue;
        const cost = g[cur] + (dx && dz ? Math.SQRT2 : 1);
        if (cost >= g[n]) continue;
        g[n] = cost;
        came[n] = cur;
        f[n] = cost + Math.hypot(nx - gx, nz - gz);
        push(n);
      }
  }
  if (!found) return null;

  const cells: Point[] = [];
  for (let i = goal; i !== start && i >= 0; i = came[i]) cells.push({ x: cx(i), z: cz(i) });
  cells.reverse();
  // finish exactly where asked, if that spot is somewhere you can stand
  const last = cells[cells.length - 1] ?? from;
  if (!blocked(list, to.x, to.z, r - 0.02) && clearLine(last, to, list, r)) cells.push(to);

  // pull the string tight: skip every waypoint you can walk straight past
  const path: Point[] = [];
  let at = from;
  let i = 0;
  while (i < cells.length) {
    let j = cells.length - 1;
    while (j > i && !clearLine(at, cells[j], list, r)) j--;
    path.push(cells[j]);
    at = cells[j];
    i = j + 1;
  }
  return path;
}
