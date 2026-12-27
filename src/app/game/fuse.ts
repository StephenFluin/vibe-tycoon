import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Everything here is built from little boxes and balls, each its own mesh with its own material:
 * a desk is a dozen draw calls, a bot is fifteen, and the graphics card is told about every one
 * of them every frame (twice where there are shadows). `fuse` welds the pieces that never move
 * relative to each other into one mesh per kind of material, carrying each piece's colour in its
 * vertices, so that desk becomes one draw call.
 *
 * `moving` lists the things inside `root` that animate on their own (a waving arm, a spinning
 * rotor): each keeps moving, and the pieces attached to it are welded to it instead. Left alone:
 * anything see-through, hidden, textured in its own way, or carrying children or data of its own.
 */
export function fuse(root: THREE.Object3D, moving: THREE.Object3D[] = [], keepData = true) {
  root.updateMatrixWorld(true);
  const movers = new Set(moving);
  const buckets = new Map<string, Bucket>();

  root.traverse((o) => {
    const mesh = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    if (o === root || !mesh.isMesh || movers.has(o) || !weldable(mesh, keepData)) return;
    // whose part is it? the nearest thing above it that moves, or the root
    let owner = o.parent!;
    while (owner !== root && !movers.has(owner)) {
      if (!owner.visible) return;
      owner = owner.parent!;
    }
    const kind = kindOf(mesh);
    const key = owner.uuid + kind.key;
    let b = buckets.get(key);
    if (!b) buckets.set(key, (b = { owner, kind, meshes: [] }));
    b.meshes.push(mesh);
  });

  const toOwner = new THREE.Matrix4();
  for (const { owner, kind, meshes } of buckets.values()) {
    if (meshes.length < 2) continue;
    toOwner.copy(owner.matrixWorld).invert();
    const parts: THREE.BufferGeometry[] = [];
    for (const m of meshes) {
      const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      const g = new THREE.BufferGeometry();
      const count = src.attributes['position'].count;
      if (!src.attributes['normal']) src.computeVertexNormals();
      g.setAttribute('position', src.attributes['position']);
      g.setAttribute('normal', src.attributes['normal']);
      g.setAttribute(
        'uv',
        src.attributes['uv'] ?? new THREE.BufferAttribute(new Float32Array(count * 2), 2),
      );
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toOwner, m.matrixWorld));
      if (kind.tinted) {
        const c = (m.material as THREE.MeshStandardMaterial).color;
        const colors = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) colors.set([c.r, c.g, c.b], i * 3);
        g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      }
      parts.push(g);
      src.dispose();
    }
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    if (!merged) continue;
    const first = meshes[0];
    const welded = new THREE.Mesh(merged, kind.tinted ? kind.make!() : first.material);
    welded.castShadow = first.castShadow;
    welded.receiveShadow = first.receiveShadow;
    welded.matrixAutoUpdate = false;
    owner.add(welded);
    for (const m of meshes) {
      m.removeFromParent();
      m.geometry.dispose();
      if (kind.tinted) m.material.dispose();
    }
  }
}

interface Kind {
  key: string;
  /** the pieces differ only in colour, which moves into the vertices */
  tinted: boolean;
  make?: () => THREE.Material;
}

interface Bucket {
  owner: THREE.Object3D;
  kind: Kind;
  meshes: THREE.Mesh<THREE.BufferGeometry, THREE.Material>[];
}

const plainRender = THREE.Object3D.prototype.onBeforeRender;

function weldable(m: THREE.Mesh, keepData: boolean) {
  const mat = m.material as THREE.Material;
  return (
    m.visible &&
    !(m as unknown as THREE.InstancedMesh).isInstancedMesh &&
    !Array.isArray(m.material) &&
    m.children.length === 0 &&
    m.renderOrder === 0 &&
    m.onBeforeRender === plainRender &&
    !mat.transparent &&
    mat.opacity === 1 &&
    !!m.geometry.attributes['position'] &&
    !m.geometry.morphAttributes['position'] &&
    // a mirrored piece would come out inside-out
    m.matrixWorld.determinant() > 0 &&
    !(keepData && Object.keys(m.userData).length > 0)
  );
}

function kindOf(m: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): Kind {
  const shadows = `|${+m.castShadow}${+m.receiveShadow}`;
  const mat = m.material as THREE.MeshStandardMaterial;
  // a material somebody customised (a texture, a shader tweak) only welds with itself
  const own = { key: `|m${mat.uuid}${shadows}`, tinted: false };
  if (Object.prototype.hasOwnProperty.call(mat, 'onBeforeCompile')) return own;
  if (mat.vertexColors || mat.map || mat.alphaMap || mat.wireframe) return own;
  if (mat.type === 'MeshStandardMaterial') {
    if (mat.emissiveMap || mat.normalMap || mat.roughnessMap || mat.metalnessMap) return own;
    const p = {
      roughness: mat.roughness,
      metalness: mat.metalness,
      flatShading: mat.flatShading,
      emissive: mat.emissive.getHex(),
      emissiveIntensity: mat.emissiveIntensity,
      side: mat.side,
    };
    return {
      key: `|s${JSON.stringify(p)}${shadows}`,
      tinted: true,
      make: () => new THREE.MeshStandardMaterial({ ...p, vertexColors: true }),
    };
  }
  if (mat.type === 'MeshBasicMaterial') {
    return {
      key: `|b${mat.side}${shadows}`,
      tinted: true,
      make: () => new THREE.MeshBasicMaterial({ side: mat.side, vertexColors: true }),
    };
  }
  return own;
}

/**
 * Finds what animates by itself inside something that only offers `update(dt, t)`: runs the
 * clock forward and notes whatever moved, hid, or changed its glow. `seconds` should cover the
 * slowest cycle in there.
 */
export function movingParts(
  root: THREE.Object3D,
  update: (dt: number, t: number) => void,
  seconds = 45,
): THREE.Object3D[] {
  const all: THREE.Object3D[] = [];
  root.traverse((o) => all.push(o));
  const state = (o: THREE.Object3D) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    const p = o.position;
    const q = o.quaternion;
    const s = o.scale;
    let sum =
      p.x +
      p.y * 1.3 +
      p.z * 1.7 +
      q.x * 2.1 +
      q.y * 2.3 +
      q.z * 2.9 +
      q.w * 3.1 +
      s.x * 3.7 +
      s.y * 4.1 +
      s.z * 4.3 +
      (o.visible ? 5.1 : 0);
    if (m && !Array.isArray(m)) {
      sum += m.opacity * 6.1 + (m.emissiveIntensity ?? 0) * 6.7;
      if (m.color) sum += m.color.r * 7.1 + m.color.g * 7.3 + m.color.b * 7.9;
      if (m.emissive) sum += m.emissive.r * 8.3 + m.emissive.g * 8.9 + m.emissive.b * 9.1;
    }
    return sum;
  };
  const before = all.map(state);
  const moved = new Set<THREE.Object3D>();
  const dt = 0.05;
  for (let t = dt; t < seconds; t += dt) {
    update(dt, t);
    all.forEach((o, i) => {
      if (!moved.has(o) && Math.abs(state(o) - before[i]) > 1e-6) moved.add(o);
    });
  }
  return [...moved];
}
