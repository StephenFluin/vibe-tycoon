import * as THREE from 'three';

/**
 * Collision is two-dimensional: everything solid is a footprint on the floor, either a rectangle
 * or a circle, and everything that moves (you, the cat, the yoga ball) is a circle.
 *
 * A thing is solid because the code that builds it says so, with `solid(thing)`. Its footprint is
 * then measured from its own meshes, so there is no second list of boxes to keep in step with the
 * scenery (which is how half the office used to be walk-through).
 */
export interface Footprint {
  x: number;
  z: number;
  /** half-sizes; a round footprint uses hx as its radius */
  hx: number;
  hz: number;
  round: boolean;
}

export interface SolidOptions {
  /** a circle instead of a rectangle: pots, planters, beanbags, anything you should slide around */
  round?: boolean;
  /** grow (or, negative, shrink) the measured footprint by this much on every side */
  pad?: number;
}

/** Only what is below head height gets in your way: a tree's crown or a hanging sign does not. */
const HEAD = 2.0;
const SOLID = 'solid';

/** Marks an object (and everything under it) as something you cannot walk through. */
export function solid<T extends THREE.Object3D>(o: T, options: SolidOptions = {}): T {
  o.userData[SOLID] = options;
  return o;
}

export const rect = (x: number, z: number, hx: number, hz = hx): Footprint => ({
  x,
  z,
  hx,
  hz,
  round: false,
});
export const circle = (x: number, z: number, r: number): Footprint => ({
  x,
  z,
  hx: r,
  hz: r,
  round: true,
});

/** The footprints of everything marked `solid` under `root`, in world coordinates. */
export function footprints(root: THREE.Object3D): Footprint[] {
  root.updateMatrixWorld(true);
  const out: Footprint[] = [];
  const part = new THREE.Box3();
  root.traverse((o) => {
    const options = o.userData[SOLID] as SolidOptions | undefined;
    if (!options) return;
    const all = new THREE.Box3();
    o.traverse((m) => {
      if (!(m as THREE.Mesh).isMesh) return;
      part.setFromObject(m, true);
      if (part.isEmpty() || part.min.y >= HEAD) return;
      all.union(part);
    });
    if (all.isEmpty()) return;
    const pad = options.pad ?? 0;
    const hx = (all.max.x - all.min.x) / 2 + pad;
    const hz = (all.max.z - all.min.z) / 2 + pad;
    const x = (all.min.x + all.max.x) / 2;
    const z = (all.min.z + all.max.z) / 2;
    out.push(options.round ? circle(x, z, Math.max(hx, hz)) : rect(x, z, hx, hz));
  });
  return out;
}

/** Whether a circle of radius r at (x, z) overlaps a footprint. */
export function overlaps(f: Footprint, x: number, z: number, r: number): boolean {
  if (f.hx <= 0) return false;
  if (f.round) return Math.hypot(x - f.x, z - f.z) < f.hx + r;
  return Math.abs(x - f.x) < f.hx + r && Math.abs(z - f.z) < f.hz + r;
}

export function blocked(list: readonly Footprint[], x: number, z: number, r: number): boolean {
  for (const f of list) if (overlaps(f, x, z, r)) return true;
  return false;
}

/**
 * Pushes a circle of radius r at p out of everything in the list, by the shortest way out of each.
 * Returns the direction of the last push (a unit vector pointing away from what was hit) so a
 * bouncing thing can bounce, or null if nothing was touched. The returned object is reused.
 */
export function pushOut(
  p: { x: number; z: number },
  r: number,
  list: readonly Footprint[],
): { x: number; z: number } | null {
  let hit: { x: number; z: number } | null = null;
  for (const f of list) {
    if (!overlaps(f, p.x, p.z, r)) continue;
    if (f.round) {
      let dx = p.x - f.x;
      let dz = p.z - f.z;
      let d = Math.hypot(dx, dz);
      if (d < 1e-6) {
        // dead centre: any way out is as good as another
        dx = 1;
        dz = 0;
        d = 1;
      }
      NORMAL.x = dx / d;
      NORMAL.z = dz / d;
      p.x = f.x + NORMAL.x * (f.hx + r);
      p.z = f.z + NORMAL.z * (f.hx + r);
    } else {
      const left = p.x - (f.x - f.hx - r);
      const right = f.x + f.hx + r - p.x;
      const back = p.z - (f.z - f.hz - r);
      const front = f.z + f.hz + r - p.z;
      const min = Math.min(left, right, back, front);
      NORMAL.x = NORMAL.z = 0;
      if (min === left) {
        p.x = f.x - f.hx - r;
        NORMAL.x = -1;
      } else if (min === right) {
        p.x = f.x + f.hx + r;
        NORMAL.x = 1;
      } else if (min === back) {
        p.z = f.z - f.hz - r;
        NORMAL.z = -1;
      } else {
        p.z = f.z + f.hz + r;
        NORMAL.z = 1;
      }
    }
    hit = NORMAL;
  }
  return hit;
}
const NORMAL = { x: 0, z: 0 };
