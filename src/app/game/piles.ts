import * as THREE from 'three';
import { circle, Footprint } from './collision';
import { fmt } from './format';
import { damp, label, Label } from './helpers';

/**
 * Grid cells sorted so that the first N always form a tidy cone-shaped heap: a pile can grow
 * or shrink just by changing how many instances are drawn.
 */
function heapCells(max: number): THREE.Vector3[] {
  const cells: { v: THREE.Vector3; key: number }[] = [];
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let k = 0; k < 14; k++)
    for (let i = -15; i <= 15; i++)
      for (let j = -15; j <= 15; j++) {
        cells.push({
          v: new THREE.Vector3(i, k, j),
          key: Math.hypot(i, j) / 1.25 + k + rnd() * 0.35,
        });
      }
  cells.sort((a, b) => a.key - b.key);
  return cells.slice(0, max).map((c) => c.v);
}

/** A heap of identical boxes drawn with one instanced mesh. */
export class Heap {
  readonly mesh: THREE.InstancedMesh;
  private shown = 0;

  /** how far the boxes currently on show reach from the middle of the heap, along the floor */
  get radius() {
    // heapCells fills a cone: n boxes make one about cbrt(n / 1.64) layers tall and 1.25 times as wide
    return this.mesh.count ? Math.cbrt(this.mesh.count / 1.64) * 1.25 * this.size * 1.05 : 0;
  }

  constructor(
    readonly max: number,
    private size: number,
    palette: number[],
    material: THREE.MeshStandardMaterialParameters = {},
  ) {
    this.mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(size, size, size),
      new THREE.MeshStandardMaterial({ roughness: 0.7, flatShading: true, ...material }),
      max,
    );
    const dummy = new THREE.Object3D();
    let seed = 3;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    heapCells(max).forEach((cell, i) => {
      dummy.position.set(
        (cell.x + (rnd() - 0.5) * 0.3) * size * 1.05,
        (cell.y + 0.5) * size,
        (cell.z + (rnd() - 0.5) * 0.3) * size * 1.05,
      );
      dummy.rotation.set(0, (rnd() - 0.5) * 0.9, 0);
      dummy.scale.setScalar(0.86 + rnd() * 0.14);
      dummy.updateMatrix();
      this.mesh.setMatrixAt(i, dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color(palette[Math.floor(rnd() * palette.length)]));
    });
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = true;
  }

  /** Ease toward showing `n` boxes (so piles swell and drain instead of popping). */
  set(n: number, dt: number) {
    // a NaN here would ask WebGL to draw a negative number of boxes, forever
    const target = Number.isFinite(n) ? Math.max(0, Math.min(this.max, n)) : 0;
    this.shown = Math.abs(target - this.shown) < 0.6 ? target : damp(this.shown, target, 7, dt);
    this.mesh.count = Math.round(this.shown);
  }
}

/**
 * A painted square on the floor where a pile lives, so a station's inbox and outbox are somewhere
 * you can see even when there is nothing in them.
 */
function pad(text: 'IN' | 'OUT', color: number): THREE.Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const c = canvas.getContext('2d')!;
  const hex = '#' + color.toString(16).padStart(6, '0');
  c.strokeStyle = hex;
  c.lineWidth = 14;
  c.setLineDash([34, 18]);
  c.beginPath();
  c.roundRect(14, 14, 228, 228, 30);
  c.stroke();
  c.fillStyle = hex;
  c.font = '900 84px ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(text, 128, 134);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.7, 1.7),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = 0.025;
  return mesh;
}

/**
 * A pile of work sitting at a station. One box is one app until the pile gets silly, at which
 * point each box quietly starts standing for ten, a hundred, a thousand…
 */
export class WorkPile {
  readonly group = new THREE.Group();
  private heap: Heap;
  private tag: Label;
  private unit = 1;
  /** a pile is a real heap of boxes: you walk round it, and it gets wider as it grows */
  readonly footprint: Footprint;

  constructor(
    palette: number[],
    x: number,
    z: number,
    private name: string,
    /** which side of its station this pile is: work arrives at an IN tray and leaves from an OUT */
    tray: 'IN' | 'OUT',
  ) {
    this.group.add(pad(tray, palette[0]));
    this.heap = new Heap(220, 0.27, palette);
    this.tag = label('', '#ffffff', '#1b1b2f', 0.55);
    this.tag.sprite.position.y = 2.3;
    this.tag.sprite.visible = false;
    this.group.add(this.heap.mesh, this.tag.sprite);
    this.group.position.set(x, 0, z);
    this.footprint = circle(x, z, 0);
  }

  private tagTimer = 0;

  set(amount: number, dt: number) {
    if (!Number.isFinite(amount)) amount = 0;
    // grow the unit quickly, shrink it reluctantly, so the pile does not flicker between scales
    while (amount / this.unit > this.heap.max) this.unit *= 10;
    while (this.unit > 1 && amount / this.unit < this.heap.max / 25) this.unit /= 10;
    this.heap.set(amount < 0.5 ? 0 : Math.ceil(amount / this.unit), dt);
    // the solid part stops a little short of the loose boxes round the edge
    this.footprint.hx = this.footprint.hz = this.heap.radius * 0.8;
    this.tag.sprite.visible = amount >= 1;
    // the number changes every frame while work flows; the canvas only needs to keep up a few times a second
    this.tagTimer -= dt;
    if (amount >= 1 && this.tagTimer <= 0) {
      this.tagTimer = 0.15;
      this.tag.set(`${fmt(Math.floor(amount))} ${this.name}`);
    }
  }
}

const APP_COLORS = [0xff6b6b, 0xffd43b, 0x69db7c, 0x4dd8ff, 0xb197fc, 0xff8fab, 0xffa94d, 0xffffff];

/**
 * Everything you have ever shipped, as an actual pile outside. Loose apps get boxed into
 * crates of a thousand, crates into containers of a million, containers into monoliths of a
 * billion — so the heap is always literally countable, and always growing.
 */
export class AppMountain {
  readonly group = new THREE.Group();
  private tiers: { heap: Heap; unit: number; tag: Label; name: string; size: number }[] = [];

  constructor() {
    const make = (
      name: string,
      unit: number,
      size: number,
      x: number,
      z: number,
      palette: number[],
      m = {},
    ) => {
      const heap = new Heap(999, size, palette, m);
      heap.mesh.position.set(x, 0, z);
      const tag = label('', '#ffffff', '#1b1b2f', 0.5 + size * 0.9);
      tag.sprite.position.set(x, size * 9.5 + 1.5, z);
      tag.sprite.visible = false;
      this.group.add(heap.mesh, tag.sprite);
      this.tiers.push({ heap, unit, tag, name, size });
    };
    make('apps', 1, 0.34, 23.5, -2, APP_COLORS);
    make('crates of 1K', 1e3, 0.85, 33, -12, [0xd9a066, 0xc98f55, 0xe0b27a, 0xb07d48]);
    make('containers of 1M', 1e6, 2.2, 66, 4, [0xe03131, 0x1c7ed6, 0x2f9e44, 0xf08c00, 0x7048e8], {
      metalness: 0.4,
      roughness: 0.5,
    });
    make('monoliths of 1B', 1e9, 6, 140, -34, [0x2b2440, 0x3b2f63, 0x1b1b2f], {
      metalness: 0.7,
      roughness: 0.25,
      emissive: 0x7c5cff,
      emissiveIntensity: 0.35,
    });
  }

  /** `rate` is apps shipped per second: tiers that would churn too fast to read just stay full-ish. */
  set(apps: number, rate: number, dt: number) {
    this.tiers.forEach((t, i) => {
      const last = i === this.tiers.length - 1;
      const exact = Math.floor(apps / t.unit);
      let n = last ? exact : exact % 1000;
      const churning = !last && rate / t.unit > 120;
      if (churning) n = 700;
      else if (!last && apps >= t.unit * 1000) n = Math.max(n, 40);
      t.heap.set(n, dt);
      t.tag.sprite.visible = exact > 0;
      // float the tag just above wherever the top of the heap currently is
      t.tag.sprite.position.y = t.size * (Math.cbrt(Math.max(1, n) * 0.6) * 1.3 + 2.2) + 0.8;
      if (exact > 0)
        t.tag.set(churning ? `lots of ${t.name}` : `${fmt(Math.min(n, 999))} ${t.name}`);
    });
  }
}
