import * as THREE from 'three';

/** Chunky flat-shaded material: the whole game is built out of these. */
export function mat(color: number, extra: THREE.MeshStandardMaterialParameters = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.8, flatShading: true, ...extra });
}

export function glow(color: number, intensity = 1.2) {
  return mat(color, { emissive: color, emissiveIntensity: intensity });
}

function place<T extends THREE.Object3D>(m: T, x: number, y: number, z: number): T {
  m.position.set(x, y, z);
  if (m instanceof THREE.Mesh) {
    m.castShadow = true;
    m.receiveShadow = true;
  }
  return m;
}

export function box(w: number, h: number, d: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  return place(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m), x, y, z);
}

export function cyl(
  rTop: number,
  rBot: number,
  h: number,
  m: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
  seg = 12,
) {
  return place(new THREE.Mesh(new THREE.CylinderGeometry(rTop, rBot, h, seg), m), x, y, z);
}

export function ball(r: number, m: THREE.Material, x = 0, y = 0, z = 0, detail = 1) {
  return place(new THREE.Mesh(new THREE.IcosahedronGeometry(r, detail), m), x, y, z);
}

export function cone(r: number, h: number, m: THREE.Material, x = 0, y = 0, z = 0, seg = 8) {
  return place(new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), m), x, y, z);
}

export function torus(r: number, tube: number, m: THREE.Material, x = 0, y = 0, z = 0) {
  return place(new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, 18), m), x, y, z);
}

/** Googly eye: white ball with a pupil poking out toward +z. */
export function eye(r: number, x: number, y: number, z: number) {
  const g = new THREE.Group();
  g.add(ball(r, mat(0xffffff), 0, 0, 0, 2));
  g.add(ball(r * 0.5, mat(0x1b1b2f), 0, 0, r * 0.7, 2));
  g.position.set(x, y, z);
  return g;
}

export interface Label {
  sprite: THREE.Sprite;
  set(text: string, bg?: string): void;
}

/** A pill-shaped text sign that always faces the camera. */
export function label(text: string, bg: string, fg = '#1b1b2f', scale = 1): Label {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }),
  );
  sprite.scale.set(3 * scale, scale, 1);
  sprite.renderOrder = 10;
  let current = '';
  const set = (t: string, color = bg) => {
    if (t + color === current) return;
    current = t + color;
    ctx.clearRect(0, 0, 384, 128);
    ctx.font = '900 64px ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
    const w = Math.min(360, ctx.measureText(t).width + 70);
    const x = (384 - w) / 2;
    ctx.fillStyle = '#1b1b2f';
    ctx.beginPath();
    ctx.roundRect(x, 14, w, 104, 52);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(x + 7, 14, w - 14, 92, 46);
    ctx.fill();
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t, 192, 63, 330);
    tex.needsUpdate = true;
  };
  set(text);
  return { sprite, set };
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

/** Frame-rate independent "ease toward target". */
export function damp(current: number, target: number, lambda: number, dt: number) {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}
