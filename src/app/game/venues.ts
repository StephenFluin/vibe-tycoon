import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { footprints, Footprint, solid } from './collision';
import { BULB_SPOT } from './content';
import { fuse, movingParts } from './fuse';
import { lightShaft, sssFx, surfaceFx } from './fx';
import { ball, box, cone, cyl, glow, label, mat, torus } from './helpers';

/** Inside faces of the room every venue shares (stations never move; the building around them does). */
export const ROOM = { x: 17.5, zBack: -11.8, zFront: 8.3 };
const ROOM_DEPTH = ROOM.zFront - ROOM.zBack;
const ROOM_MID_Z = (ROOM.zFront + ROOM.zBack) / 2;
/** The launch pad sits under a hole in every roof, so apps have somewhere to go. */
const ROOF_HOLE = { x0: 7, x1: 13, z0: -6.5, z1: 0.5 };

export interface VenueScene {
  group: THREE.Group;
  update(dt: number, t: number): void;
  /** the C-grade office: whether its bad tube is currently flickering */
  setFlicker?(on: boolean): void;
  /** how far below the office floor the outside ground is */
  elevation: number;
  /** height band the clouds drift in, relative to the office floor */
  clouds: [number, number];
  /** `from` is where the key light shines from, relative to the office floor's centre */
  light: {
    hemi: number;
    sky: number;
    ground: number;
    sun: number;
    sunColor: number;
    from: [number, number, number];
    /** only places with real daylight get cast shadows; under a roof full of lamps there is no sun */
    shadows: boolean;
  };
  /** colour of the ground outside */
  outside: number;
  /** furniture you (and the ball, and the cat) cannot walk through: whatever was built `solid` */
  colliders: Footprint[];
  /** elevated venues ship onto a giant deck instead of the driveway: a freight yard, or a sky-deck */
  dock: false | 'yard' | 'sky' | 'tron';
}

/** what each venue builder returns; `buildVenue` measures the solid things afterwards */
type Venue = Omit<VenueScene, 'colliders'>;

type Side = 'back' | 'front' | 'left' | 'right';
interface Opening {
  a: number;
  b: number;
  sill?: number;
  head?: number;
  glass?: boolean;
}

// ------------------------------------------------------------------ building kit

function canvasTexture(
  size: number,
  draw: (c: CanvasRenderingContext2D, s: number) => void,
  rx = 1,
  ry = 1,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(rx, ry);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function speckle(c: CanvasRenderingContext2D, s: number, n: number, colors: string[]) {
  for (let i = 0; i < n; i++) {
    c.fillStyle = colors[i % colors.length];
    c.fillRect(Math.random() * s, Math.random() * s, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
}

function surface(tex: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) {
  return surfaceFx(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, ...extra }));
}

function quiet<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => (c.castShadow = false));
  return o;
}

function floor(g: THREE.Group, m: THREE.Material) {
  const f = box(ROOM.x * 2 + 0.8, 0.4, ROOM_DEPTH + 0.8, m, 0, -0.2, ROOM_MID_Z);
  f.castShadow = false;
  g.add(f);
}

const GLASS = new THREE.MeshStandardMaterial({
  color: 0xbfe3ff,
  transparent: true,
  opacity: 0.16,
  roughness: 0.05,
  metalness: 0.3,
  depthWrite: false,
});

/** A wall with holes in it. Openings are measured along the wall; glass ones get panes and mullions. */
function wall(
  g: THREE.Group,
  side: Side,
  h: number,
  m: THREE.Material,
  openings: Opening[] = [],
  frame = 0x2b2f4a,
) {
  const alongX = side === 'back' || side === 'front';
  const from = alongX ? -ROOM.x : ROOM.zBack;
  const to = alongX ? ROOM.x : ROOM.zFront;
  const at =
    side === 'back'
      ? ROOM.zBack - 0.2
      : side === 'front'
        ? ROOM.zFront + 0.2
        : side === 'left'
          ? -ROOM.x - 0.2
          : ROOM.x + 0.2;
  const piece = (a: number, b: number, y0: number, y1: number, pm: THREE.Material, thick = 0.4) => {
    if (b - a < 0.01 || y1 - y0 < 0.01) return;
    const mid = (a + b) / 2;
    const p = alongX
      ? box(b - a, y1 - y0, thick, pm, mid, (y0 + y1) / 2, at)
      : box(thick, y1 - y0, b - a, pm, at, (y0 + y1) / 2, mid);
    p.castShadow = false;
    g.add(p);
  };
  let cursor = from;
  for (const o of [...openings].sort((p, q) => p.a - q.a)) {
    const sill = o.sill ?? 0;
    const head = Math.min(o.head ?? h, h);
    piece(cursor, o.a, 0, h, m);
    piece(o.a, o.b, 0, sill, m);
    piece(o.a, o.b, head, h, m);
    if (o.glass) {
      piece(o.a, o.b, sill, head, GLASS, 0.06);
      const bars = Math.max(1, Math.round((o.b - o.a) / 2.6));
      for (let i = 0; i <= bars; i++) {
        const x = o.a + ((o.b - o.a) * i) / bars;
        piece(x - 0.06, x + 0.06, sill, head, mat(frame), 0.14);
      }
      piece(o.a, o.b, sill, sill + 0.1, mat(frame), 0.16);
      piece(o.a, o.b, head - 0.1, head, mat(frame), 0.16);
    }
    cursor = o.b;
  }
  piece(cursor, to, 0, h, m);
}

function ceiling(g: THREE.Group, h: number, m: THREE.Material) {
  const slab = (x0: number, x1: number, z0: number, z1: number) => {
    const s = box(x1 - x0, 0.3, z1 - z0, m, (x0 + x1) / 2, h + 0.15, (z0 + z1) / 2);
    s.castShadow = s.receiveShadow = false;
    g.add(s);
  };
  const H = ROOF_HOLE;
  slab(-ROOM.x - 0.4, H.x0, ROOM.zBack - 0.4, ROOM.zFront + 0.4);
  slab(H.x1, ROOM.x + 0.4, ROOM.zBack - 0.4, ROOM.zFront + 0.4);
  slab(H.x0, H.x1, ROOM.zBack - 0.4, H.z0);
  slab(H.x0, H.x1, H.z1, ROOM.zFront + 0.4);
}

/** Flat sign with text on it (posters, neon, logos). */
function sign(
  text: string[],
  w: number,
  h: number,
  bg: string | null,
  fg: string,
  font = 'bold 44px sans-serif',
  neon = false,
) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const c = canvas.getContext('2d')!;
  if (bg) {
    c.fillStyle = bg;
    c.fillRect(0, 0, canvas.width, canvas.height);
  }
  c.font = font;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = fg;
  if (neon) {
    c.shadowColor = fg;
    c.shadowBlur = 24;
  }
  text.forEach((line, i) =>
    c.fillText(line, 256, (canvas.height * (i + 1)) / (text.length + 1), 490),
  );
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: !bg, side: THREE.DoubleSide }),
  );
}

function lamp(
  g: THREE.Group,
  x: number,
  y: number,
  z: number,
  color: number,
  intensity: number,
  distance = 24,
) {
  const l = new THREE.PointLight(color, intensity, distance, 1.6);
  l.position.set(x, y, z);
  lightShaft(l, y);
  g.add(l);
  return l;
}

function plant(x: number, z: number, scale = 1, droopy = false) {
  const p = new THREE.Group();
  // the pot is what you bump into; the leaves brush past
  p.add(solid(cyl(0.4, 0.3, 0.6, mat(0xe8590c), 0, 0.3, 0, 8), { round: true, pad: 0.1 }));
  for (let i = 0; i < 6; i++) {
    const leaf = cone(
      0.2,
      1.3,
      sssFx(mat(droopy ? 0x8a9a5b : 0x2f9e44), 0xc8f25a),
      Math.sin(i * 1.1) * 0.25,
      1.1,
      Math.cos(i * 1.1) * 0.25,
      5,
    );
    const lean = droopy ? 1.1 : 0.4;
    leaf.rotation.set(Math.cos(i * 1.1) * lean, 0, -Math.sin(i * 1.1) * lean);
    p.add(leaf);
  }
  p.position.set(x, 0, z);
  p.scale.setScalar(scale);
  return p;
}

// ------------------------------------------------------------------ 0: mom's garage

function garage(): Venue {
  const g = new THREE.Group();
  const H = 5.6;
  floor(
    g,
    surface(
      canvasTexture(
        256,
        (c, s) => {
          c.fillStyle = '#8f8a84';
          c.fillRect(0, 0, s, s);
          speckle(c, s, 900, ['#7d7872', '#9c9791', '#86817b']);
          c.strokeStyle = '#6f6a64';
          c.lineWidth = 2;
          c.beginPath();
          c.moveTo(20, 0);
          c.lineTo(90, 110);
          c.lineTo(70, 256);
          c.moveTo(256, 60);
          c.lineTo(170, 150);
          c.stroke();
        },
        3,
        2,
      ),
    ),
  );
  const blocks = surface(
    canvasTexture(
      128,
      (c, s) => {
        c.fillStyle = '#b9b2a8';
        c.fillRect(0, 0, s, s);
        speckle(c, s, 300, ['#aaa399', '#c4bdb3']);
        c.strokeStyle = '#8e877d';
        c.lineWidth = 3;
        for (let y = 0; y <= s; y += 32) {
          c.beginPath();
          c.moveTo(0, y);
          c.lineTo(s, y);
          c.stroke();
          for (let x = (y / 32) % 2 ? 0 : 32; x <= s; x += 64) {
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(x, y + 32);
            c.stroke();
          }
        }
      },
      9,
      3,
    ),
  );
  wall(g, 'back', H, blocks, [{ a: -4, b: 0, sill: 3.0, head: 4.2, glass: true }]);
  wall(g, 'left', H, blocks);
  wall(g, 'front', H, blocks);
  // the garage door is the whole point of a garage
  wall(g, 'right', H, blocks, [{ a: -7.5, b: 3.5, head: 4.4 }]);
  g.add(quiet(box(0.5, 1.0, 11.4, mat(0xe9e4da), ROOM.x + 0.1, 4.9, -2)));
  for (let i = 0; i < 4; i++)
    g.add(quiet(box(0.52, 0.04, 11.4, mat(0xb8b2a6), ROOM.x + 0.1, 4.5 + i * 0.25, -2)));
  ceiling(g, H, mat(0xa98a63));
  for (let x = -15; x <= 15; x += 3)
    g.add(quiet(box(0.3, 0.45, ROOM_DEPTH, mat(0x8a6a45), x, H - 0.2, ROOM_MID_Z)));

  // bare bulbs on wires
  const bulbs = [
    [-7, -1],
    [3, 1],
  ].map(([x, z]) => {
    const b = new THREE.Group();
    b.add(
      quiet(cyl(0.015, 0.015, 1.1, mat(0x1b1b2f), 0, 0.55, 0, 4)),
      quiet(ball(0.14, glow(0xffd98a, 3), 0, 0, 0, 1)),
    );
    b.position.set(x, H - 1.25, z);
    g.add(b);
    return { b, light: lamp(g, x, H - 1.3, z, 0xffc070, 34) };
  });
  // fairy lights along the back wall, because somebody tried to make it cosy
  const fairy = [0xff6b6b, 0xffd43b, 0x69db7c, 0x4dd8ff, 0xe599f7];
  for (let i = 0; i < 24; i++) {
    const x = -16 + i * 1.4;
    g.add(
      quiet(
        ball(
          0.07,
          glow(fairy[i % 5], 2.5),
          x,
          H - 0.75 - Math.sin((i % 4) * 0.8) * 0.25,
          ROOM.zBack + 0.15,
          0,
        ),
      ),
    );
  }

  // pegboard of tools nobody uses
  const peg = new THREE.Group();
  peg.add(box(0.1, 2.2, 5, mat(0xc9a66b)));
  const tools = [0xff6b6b, 0x4dabf7, 0xffd43b, 0x868e96, 0x69db7c, 0xff8fab];
  tools.forEach((c, i) =>
    peg.add(box(0.12, 0.3 + (i % 3) * 0.35, 0.22, mat(c), 0.08, 0.5 - (i % 2) * 0.7, -2 + i * 0.8)),
  );
  peg.position.set(-ROOM.x + 0.1, 2.6, 2);
  g.add(quiet(peg));
  // shelves of mystery boxes
  const shelves = solid(new THREE.Group());
  g.add(shelves);
  for (let s = 0; s < 3; s++) {
    shelves.add(box(6, 0.1, 1, mat(0x8a6a45), -12, 1 + s * 1.3, ROOM.zFront - 0.6));
    for (let i = 0; i < 5; i++) {
      shelves.add(
        box(
          0.8 + (i % 2) * 0.3,
          0.6 + ((i + s) % 3) * 0.2,
          0.7,
          mat([0xc9a66b, 0xd9b98a, 0xb08d57][(i + s) % 3]),
          -14.4 + i * 1.2,
          1.4 + s * 1.3,
          ROOM.zFront - 0.6,
        ),
      );
    }
  }
  // a bike
  const bike = new THREE.Group();
  for (const x of [-0.7, 0.7]) {
    const w = torus(0.5, 0.05, mat(0x1b1b2f), x, 0.55, 0);
    bike.add(w);
  }
  bike.add(
    box(1.4, 0.07, 0.07, mat(0xff4d6d), 0, 0.8, 0),
    box(0.07, 0.6, 0.07, mat(0xff4d6d), 0.5, 1.05, 0),
    box(0.5, 0.06, 0.06, mat(0x1b1b2f), 0.5, 1.35, 0),
    box(0.3, 0.08, 0.16, mat(0x1b1b2f), -0.35, 1.05, 0),
  );
  bike.position.set(2, 0, ROOM.zFront - 0.7);
  bike.rotation.x = -0.15;
  g.add(solid(bike, { pad: 0.15 }));
  // a sagging sofa
  const sofa = new THREE.Group();
  sofa.add(
    box(3.4, 0.6, 1.3, mat(0x7a5c8a), 0, 0.45, 0),
    box(3.4, 0.9, 0.35, mat(0x6a4e78), 0, 1.0, 0.5),
    box(0.35, 0.9, 1.3, mat(0x6a4e78), -1.7, 0.75, 0),
    box(0.35, 0.9, 1.3, mat(0x6a4e78), 1.7, 0.75, 0),
  );
  sofa.position.set(8, 0, ROOM.zFront - 1.1);
  sofa.rotation.y = Math.PI;
  g.add(solid(sofa));
  const poster = sign(
    ['LIVE', 'LAUGH', 'DEPLOY'],
    2.2,
    2.8,
    '#ffe8cc',
    '#e8590c',
    'bold 70px "Comic Sans MS", cursive, sans-serif',
  );
  poster.position.set(-4, 3.1, ROOM.zFront - 0.02);
  poster.rotation.y = Math.PI;
  g.add(poster);
  // door into the house
  g.add(
    quiet(box(1.5, 3.2, 0.1, mat(0xf1e4c9), 13.5, 1.6, ROOM.zFront - 0.03)),
    quiet(ball(0.09, mat(0xffd43b, { metalness: 0.8 }), 12.95, 1.6, ROOM.zFront - 0.12, 0)),
  );

  // a shaft of afternoon light through the door, with dust in it
  const shaft = new THREE.Mesh(
    new THREE.BoxGeometry(9, 0.05, 10),
    new THREE.MeshBasicMaterial({
      color: 0xffe2a8,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
    }),
  );
  shaft.position.set(13.2, 0.03, -2);
  g.add(shaft);
  const dustGeo = new THREE.BufferGeometry();
  const dust = new Float32Array(220 * 3);
  for (let i = 0; i < 220; i++)
    dust.set(
      [-16 + Math.random() * 33, 0.3 + Math.random() * 4.8, -11 + Math.random() * 19],
      i * 3,
    );
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
  const motes = new THREE.Points(
    dustGeo,
    new THREE.PointsMaterial({ color: 0xffe8c0, size: 0.05, transparent: true, opacity: 0.7 }),
  );
  g.add(motes);

  // outside: a driveway down to the street, and a whole cul-de-sac of neighbours
  const out = new THREE.Group();
  const STREET_X = 48;
  const asphalt = mat(0x4a4f58);
  const curb = mat(0xb8b2a6);
  // the street runs north-south past the end of the driveway
  out.add(box(10, 0.12, 320, asphalt, STREET_X, -0.22, 0));
  for (let z = -156; z < 160; z += 8)
    out.add(box(0.25, 0.14, 3.5, mat(0xffd43b), STREET_X, -0.2, z));
  out.add(
    box(1.6, 0.16, 320, curb, STREET_X - 5.8, -0.2, 0),
    box(1.6, 0.16, 320, curb, STREET_X + 5.8, -0.2, 0),
  );
  // our driveway: garage door to the street, with the mailbox at the end
  out.add(
    box(STREET_X - 6 - ROOM.x, 0.1, 9, mat(0x9c978f), (ROOM.x + STREET_X - 6) / 2, -0.21, -2),
  );
  out.add(
    box(0.12, 1.1, 0.12, mat(0x8a6a45), STREET_X - 7.5, 0.5, 4.2),
    box(0.7, 0.45, 0.4, mat(0xff4d6d), STREET_X - 7.5, 1.2, 4.2),
  );
  out.add(box(2.2, 0.12, 3, mat(0x1b1b2f), STREET_X - 7.5, 0.6, 7.5)); // the recycling bin, forever full
  const house = (x: number, z: number, c: number, r: number, facing: number) => {
    const h = new THREE.Group();
    const roof = cone(6.2, 3.6, mat(r), 0, 6.6, 0, 4);
    roof.rotation.y = Math.PI / 4;
    h.add(
      box(8, 5, 8, mat(c), 0, 2.4, 0),
      roof,
      box(1.4, 2.6, 0.1, mat(0x8a6a45), 0, 1.2, 4.05),
      box(1.6, 1.4, 0.1, glow(0xffe8a8, 0.6), -2.4, 3, 4.05),
      box(1.6, 1.4, 0.1, glow(0xffe8a8, 0.3), 2.4, 3, 4.05),
      cyl(0.3, 0.3, 1.6, mat(0x8a6a45), 2.6, 5.6, -2, 6),
      // its own driveway, all the way from the front door to the street
      box(3, 0.06, 15, mat(0x9c978f), 2.5, -0.1, 11.5),
      box(12, 0.02, 12, mat(0x7bc96f), 0, -0.14, 2),
    );
    h.position.set(x, 0, z);
    h.rotation.y = facing;
    return h;
  };
  // our side of the street (houses face east, toward it), then the far side (facing west)
  const palette: [number, number][] = [
    [0xfff3bf, 0xc0566b],
    [0xd0ebff, 0x495057],
    [0xffe3ec, 0x5f3dc4],
    [0xd3f9d8, 0x8a6a45],
    [0xffe8cc, 0x2b8a3e],
    [0xe5dbff, 0x9c4734],
    [0xfff0f6, 0x343a40],
    [0xe3fafc, 0xa8503a],
  ];
  let k = 0;
  for (const z of [-36, -62, -88, 30, 56, 82]) {
    const [c, r] = palette[k++ % palette.length];
    out.add(house(STREET_X - 20, z, c, r, -Math.PI / 2));
  }
  for (const z of [-80, -54, -28, 36, 62, 88]) {
    const [c, r] = palette[k++ % palette.length];
    out.add(house(STREET_X + 20, z, c, r, Math.PI / 2));
  }
  // the house whose yard the app mountain is slowly taking over
  out.add(house(STREET_X + 36, 4, 0xfff3bf, 0xc0566b, Math.PI / 2));
  // street lamps and a parked car
  for (const z of [-60, -20, 20, 60]) {
    out.add(
      cyl(0.12, 0.15, 6, mat(0x495057), STREET_X - 6.6, 3, z, 6),
      box(1.4, 0.25, 0.5, mat(0x495057), STREET_X - 6, 6.1, z),
    );
    out.add(box(0.9, 0.1, 0.4, glow(0xfff3bf, 2), STREET_X - 5.8, 5.95, z));
  }
  out.add(
    box(2, 0.9, 4.4, mat(0x1c7ed6), STREET_X + 3.4, 0.55, -14),
    box(1.8, 0.7, 2.2, mat(0x1b1b2f), STREET_X + 3.4, 1.3, -14.2),
  );
  for (const z of [-15.4, -12.6])
    for (const x of [STREET_X + 2.4, STREET_X + 4.4])
      out.add(cyl(0.38, 0.38, 0.3, mat(0x1b1b2f), x, 0.38, z, 10).rotateZ(Math.PI / 2));
  out.add(cyl(0.25, 0.3, 0.9, mat(0xff4d6d), STREET_X - 7, 0.45, 16, 8)); // hydrant
  for (const [x, z] of [
    [34, 14],
    [30, -14],
    [-30, 6],
    [-26, -22],
    [20, -34],
    [70, -40],
    [72, 44],
    [26, 44],
    [26, -44],
  ]) {
    out.add(cyl(0.4, 0.5, 3, mat(0x8a6a45), x, 1.4, z, 6), cone(3, 6, mat(0x37b24d), x, 5.8, z, 7));
  }
  g.add(quiet(out));

  return {
    group: g,
    elevation: 0,
    clouds: [34, 70],
    // afternoon sun slanting in through the garage door
    light: {
      hemi: 0.6,
      sky: 0xffe8c8,
      ground: 0x6b5a4a,
      sun: 0.9,
      sunColor: 0xffc98a,
      from: [16, 18, 4],
      shadows: false,
    },
    outside: 0x7bc96f,
    dock: false,
    update(dt, t) {
      bulbs.forEach(({ b, light }, i) => {
        b.rotation.z = Math.sin(t * 0.9 + i * 2) * 0.06;
        // the left bulb is on its way out
        // the left bulb is on its way out: a two-second fit every forty seconds
        const fit = t % 40 < 2;
        light.intensity =
          34 * (i === 0 && fit && Math.sin(t * 13) * Math.sin(t * 3.1) > 0.82 ? 0.35 : 1);
      });
      const p = dustGeo.attributes['position'] as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        let y = p.getY(i) + dt * 0.05 * (1 + (i % 3));
        if (y > 5.2) y = 0.3;
        p.setY(i, y);
        p.setX(i, p.getX(i) + Math.sin(t * 0.4 + i) * dt * 0.05);
      }
      p.needsUpdate = true;
    },
  };
}

// ------------------------------------------------------------------ 1: c-grade office

function officeC(): Venue {
  const g = new THREE.Group();
  const H = 5.5;
  floor(
    g,
    surface(
      canvasTexture(
        128,
        (c, s) => {
          for (let y = 0; y < 2; y++)
            for (let x = 0; x < 2; x++) {
              c.fillStyle = (x + y) % 2 ? '#6c7a89' : '#75838f';
              c.fillRect(x * 64, y * 64, 64, 64);
            }
          speckle(c, s, 700, ['#64717e', '#7f8c98', '#5e6a76']);
        },
        9,
        5,
      ),
    ),
  );
  const beige = mat(0xe6dcc3, { flatShading: false });
  const windows: Opening[] = [-13, -6, 1, 8].map((a) => ({
    a,
    b: a + 4.5,
    sill: 1.6,
    head: 3.9,
    glass: true,
  }));
  wall(g, 'back', H, beige, windows, 0xcfc6ad);
  wall(g, 'left', H, beige);
  wall(g, 'front', H, beige);
  // a loading bay: the one thing this office has going for it
  wall(g, 'right', H, beige, [{ a: -7.5, b: 2.5, head: 4.2 }]);
  g.add(quiet(box(0.5, 0.9, 10.4, mat(0x9aa5b1), ROOM.x + 0.1, 4.75, -2.5)));
  // sad brown stripe at chair-rail height
  g.add(
    quiet(box(ROOM.x * 2, 0.25, 0.05, mat(0x9c8a6a), 0, 1.3, ROOM.zFront - 0.03)),
    quiet(box(0.05, 0.25, ROOM_DEPTH, mat(0x9c8a6a), -ROOM.x + 0.03, 1.3, ROOM_MID_Z)),
  );
  // half-closed blinds
  for (const w of windows)
    for (let i = 0; i < 9; i++)
      g.add(
        quiet(
          box(4.4, 0.05, 0.14, mat(0xf1f3f5), (w.a + w.b) / 2, 3.85 - i * 0.2, ROOM.zBack + 0.12),
        ),
      );

  ceiling(
    g,
    H,
    surface(
      canvasTexture(
        64,
        (c, s) => {
          c.fillStyle = '#eceae4';
          c.fillRect(0, 0, s, s);
          speckle(c, s, 120, ['#dedbd3', '#d2cfc6']);
          c.strokeStyle = '#b9b6ad';
          c.lineWidth = 3;
          c.strokeRect(0, 0, s, s);
        },
        17,
        10,
      ),
    ),
  );
  // fluorescent panels: two fine, one haunted
  const tubes = [
    [-9, -2],
    [1, 1],
    [BULB_SPOT.x, BULB_SPOT.z - 1.4],
  ].map(([x, z]) => {
    const m = glow(0xf4fff0, 2.2);
    g.add(quiet(box(3.2, 0.08, 1.2, m, x, H - 0.05, z)));
    return { m, light: lamp(g, x, H - 0.4, z, 0xeaffea, 30, 26) };
  });
  // facilities: a stepladder and a box of spare tubes, under the bad one
  const ladder = new THREE.Group();
  for (const sx of [-0.45, 0.45]) {
    ladder.add(
      box(0.08, 2.6, 0.08, mat(0xadb5bd), sx, 1.3, 0.35),
      box(0.08, 2.6, 0.08, mat(0xadb5bd), sx, 1.3, -0.35),
    );
  }
  for (let i = 0; i < 5; i++) ladder.add(box(1, 0.06, 0.3, mat(0xced4da), 0, 0.45 + i * 0.5, 0.35));
  ladder.add(box(1, 0.06, 0.8, mat(0xff6b6b), 0, 2.6, 0));
  ladder.rotation.x = 0.18;
  ladder.position.set(BULB_SPOT.x - 1.5, 0, BULB_SPOT.z - 0.4);
  g.add(solid(ladder));
  const tubeBox = new THREE.Group();
  tubeBox.add(box(1.4, 0.3, 0.4, mat(0xd9b98a), 0, 0.15, 0));
  for (let i = 0; i < 3; i++)
    tubeBox.add(
      cyl(0.05, 0.05, 1.3, glow(0xf4fff0, 0.4), 0, 0.33, -0.12 + i * 0.12, 6).rotateZ(Math.PI / 2),
    );
  // against the front wall, clear of the pizza boxes that follow the founder everywhere
  tubeBox.position.set(BULB_SPOT.x + 0.9, 0, BULB_SPOT.z + 1.2);
  g.add(solid(tubeBox));
  // the sign hangs over the ladder, off to the side, so it is not in your face when you look up
  const bulbSign = label('CHANGE BULB', '#ffd43b', '#1b1b2f', 0.6);
  bulbSign.sprite.position.set(BULB_SPOT.x - 1.6, 3.1, BULB_SPOT.z - 0.6);
  g.add(bulbSign.sprite);

  // a missing ceiling tile with wires hanging out
  g.add(quiet(box(2, 0.06, 2, mat(0x2b2f4a), 5, H + 0.02, 4)));
  for (let i = 0; i < 3; i++)
    g.add(
      quiet(
        cyl(
          0.02,
          0.02,
          0.8 + i * 0.3,
          mat([0xff6b6b, 0xffd43b, 0x4dabf7][i]),
          4.6 + i * 0.4,
          H - 0.4 - i * 0.15,
          4,
          4,
        ),
      ),
    );

  // water cooler
  const cooler = new THREE.Group();
  cooler.add(
    box(0.7, 1.3, 0.7, mat(0xf1f3f5), 0, 0.65, 0),
    cyl(
      0.3,
      0.3,
      0.8,
      new THREE.MeshStandardMaterial({ color: 0x74c0fc, transparent: true, opacity: 0.55 }),
      0,
      1.75,
      0,
      10,
    ),
  );
  const bubble = ball(0.06, mat(0xffffff), 0, 1.5, 0, 0);
  cooler.add(bubble);
  cooler.position.set(14.5, 0, ROOM.zFront - 1);
  g.add(solid(cooler));
  // filing cabinets
  const cabinets = solid(new THREE.Group());
  g.add(cabinets);
  for (let i = 0; i < 4; i++) {
    cabinets.add(box(1, 2.4, 0.9, mat(0x9aa5b1), 5 + i * 1.1, 1.2, ROOM.zFront - 0.6));
    for (let d = 0; d < 3; d++)
      cabinets.add(
        quiet(box(0.4, 0.06, 0.05, mat(0x495057), 5 + i * 1.1, 0.5 + d * 0.75, ROOM.zFront - 1.07)),
      );
  }
  g.add(plant(16.2, -10.6, 1, true));
  const cat = sign(
    ['HANG IN', 'THERE', '(it gets worse)'],
    2.4,
    3,
    '#ffd8a8',
    '#5c3d2e',
    'bold 62px sans-serif',
  );
  cat.position.set(-ROOM.x + 0.02, 3.2, 3);
  cat.rotation.y = Math.PI / 2;
  g.add(cat);
  const synergy = sign(['SYNERGY'], 4, 1.2, '#1b1b2f', '#e9ecef', 'bold 90px Georgia, serif');
  synergy.position.set(-6, 3.6, ROOM.zFront - 0.02);
  synergy.rotation.y = Math.PI;
  g.add(synergy);
  // wall clock, stopped
  g.add(
    quiet(cyl(0.5, 0.5, 0.08, mat(0xffffff), 10, 4, ROOM.zFront - 0.05, 16)).rotateX(Math.PI / 2),
  );

  // outside: a parking lot, a pylon sign and several beige cars
  const out = new THREE.Group();
  out.add(box(60, 0.1, 60, mat(0x4c525c), ROOM.x + 30, -0.2, -6));
  for (let i = 0; i < 9; i++) out.add(box(0.15, 0.02, 5, mat(0xf1f3f5), 24 + i * 3, -0.13, 12));
  [0xc9b99a, 0xadb5bd, 0x8c2f39, 0xc9b99a, 0x495057].forEach((c, i) => {
    out.add(
      box(2.2, 0.9, 4.4, mat(c), 25.5 + i * 6, 0.55, 12),
      box(2, 0.7, 2.2, mat(0x343a40), 25.5 + i * 6, 1.3, 11.8),
    );
  });
  out.add(cyl(0.2, 0.2, 7, mat(0x868e96), 30, 3.5, -22, 6));
  const pylon = sign(
    ['OFFICE', 'PARK', 'suites avail.'],
    5,
    3.4,
    '#f1f3f5',
    '#c92a2a',
    'bold 80px sans-serif',
  );
  pylon.position.set(30, 8, -22);
  pylon.rotation.y = -0.9;
  out.add(pylon);
  out.add(box(40, 7, 14, mat(0xd8cdb8), -8, 3.3, -34), box(30, 9, 14, mat(0xcfc6ad), -46, 4.3, 4));
  g.add(quiet(out));

  let flickering = true;
  return {
    group: g,
    elevation: 0,
    clouds: [34, 70],
    // fluorescent panels: straight down, soft, slightly green
    light: {
      hemi: 0.85,
      sky: 0xeef7ea,
      ground: 0x7b8076,
      sun: 0.75,
      sunColor: 0xe8f0ff,
      from: [2, 26, 3],
      shadows: false,
    },
    outside: 0x6f7b62,
    dock: false,
    setFlicker(on) {
      flickering = on;
      bulbSign.sprite.visible = on;
    },
    update(_dt, t) {
      // a three-second fit every thirty seconds, until someone changes the tube
      const fit = t % 30 < 3;
      const flick = flickering && fit && Math.sin(t * 31) * Math.sin(t * 2.3) > 0.55 ? 0.25 : 1;
      tubes[2].light.intensity = 30 * flick;
      tubes[2].m.emissiveIntensity = 2.2 * flick;
      const k = (t * 0.5) % 1;
      bubble.position.y = 1.45 + k * 0.6;
      bubble.scale.setScalar(k < 0.9 ? 1 : 0.01);
    },
  };
}

// ------------------------------------------------------------------ 2: b-grade loft

function loftB(): Venue {
  const g = new THREE.Group();
  const H = 7;
  floor(
    g,
    surface(
      canvasTexture(
        256,
        (c, s) => {
          for (let x = 0; x < 8; x++) {
            c.fillStyle = ['#a9744f', '#b07d57', '#9d6a47', '#b88560'][x % 4];
            c.fillRect(x * 32, 0, 32, s);
            c.fillStyle = 'rgba(60,35,20,0.5)';
            c.fillRect(x * 32, 0, 2, s);
            c.fillRect(x * 32, ((x * 97) % 200) + 20, 32, 2);
          }
          speckle(c, s, 300, ['rgba(70,40,20,0.25)']);
        },
        5,
        3,
      ),
      { roughness: 0.55 },
    ),
  );
  const brick = surface(
    canvasTexture(
      128,
      (c, s) => {
        c.fillStyle = '#c9b8a6';
        c.fillRect(0, 0, s, s);
        for (let y = 0; y < 8; y++)
          for (let x = -1; x < 4; x++) {
            c.fillStyle = ['#a8503a', '#b55a41', '#9c4734', '#bf6549'][(x * 3 + y * 5 + 8) % 4];
            c.fillRect(x * 32 + (y % 2) * 16 + 1, y * 16 + 1, 30, 14);
          }
      },
      10,
      5,
    ),
  );
  const tall: Opening[] = [-14.5, -8, -1.5, 5, 11.5].map((a) => ({
    a,
    b: a + 4.2,
    sill: 0.9,
    head: 6,
    glass: true,
  }));
  wall(g, 'back', H, brick, tall);
  wall(g, 'left', H, brick);
  wall(g, 'front', H, brick);
  wall(g, 'right', H, brick, [
    { a: -11, b: -8, sill: 0.9, head: 6, glass: true },
    { a: -7, b: 3, head: 5.2 },
    { a: 4, b: 7.6, sill: 0.9, head: 6, glass: true },
  ]);
  ceiling(g, H, mat(0x3a3f4f));
  // exposed ducts and pipes: the "B" stands for "bring a hard hat"
  for (const [z, r, c] of [
    [-4, 0.45, 0xadb5bd],
    [3, 0.3, 0x868e96],
  ] as const) {
    const d = cyl(r, r, ROOM.x * 2, mat(c, { metalness: 0.6, roughness: 0.4 }), -3, H - 0.8, z, 10);
    d.rotation.z = Math.PI / 2;
    g.add(quiet(d));
  }
  const pipe = cyl(0.1, 0.1, ROOM_DEPTH, mat(0xc0566b), -14, H - 0.5, ROOM_MID_Z, 6);
  pipe.rotation.x = Math.PI / 2;
  g.add(quiet(pipe));
  // pendant lamps
  const pendants = [
    [-10, 0],
    [-2, -2],
    [4, 3],
    [-6, 5],
  ].map(([x, z]) => {
    g.add(
      quiet(cyl(0.015, 0.015, 1.6, mat(0x1b1b2f), x, H - 0.8, z, 4)),
      quiet(cone(0.5, 0.5, mat(0x1b1b2f), x, H - 1.75, z, 10)),
      quiet(ball(0.16, glow(0xffd98a, 3), x, H - 1.95, z, 1)),
    );
    return lamp(g, x, H - 2.1, z, 0xffcf8a, 24, 22);
  });
  const neon = sign(
    ['SHIP IT'],
    6,
    1.7,
    null,
    '#ff6ba8',
    'bold 150px "Brush Script MT", cursive, sans-serif',
    true,
  );
  neon.position.set(-5, 4.4, ROOM.zFront - 0.05);
  neon.rotation.y = Math.PI;
  g.add(neon);
  const neonLight = lamp(g, -5, 4.2, ROOM.zFront - 1.2, 0xff6ba8, 16, 16);
  // ping-pong table (mandatory)
  const pong = new THREE.Group();
  pong.add(
    box(4.4, 0.12, 2.4, mat(0x2b8a3e), 0, 1.25, 0),
    box(4.4, 0.02, 0.06, mat(0xffffff), 0, 1.32, 0),
    box(0.04, 0.3, 2.5, mat(0xf1f3f5), 0, 1.45, 0),
  );
  for (const sx of [-1.8, 1.8])
    for (const sz of [-0.9, 0.9]) pong.add(box(0.12, 1.2, 0.12, mat(0x1b1b2f), sx, 0.6, sz));
  pong.position.set(7, 0, 5.4);
  g.add(solid(pong));
  // bookshelf nobody reads
  const shelf = new THREE.Group();
  shelf.add(box(5, 4, 0.5, mat(0x5c3d2e), 0, 2, 0));
  const spines = [0xff6b6b, 0xffd43b, 0x69db7c, 0x4dd8ff, 0xb197fc, 0xff8fab, 0xf1f3f5];
  for (let r = 0; r < 4; r++)
    for (let i = 0; i < 16; i++)
      shelf.add(
        box(
          0.2,
          0.6 + ((i * 7 + r) % 3) * 0.1,
          0.3,
          mat(spines[(i + r * 3) % 7]),
          -2.2 + i * 0.29,
          0.6 + r * 0.95,
          -0.2,
        ),
      );
  shelf.position.set(13.5, 0, ROOM.zFront - 0.4);
  g.add(solid(quiet(shelf)));
  g.add(plant(-16, 7, 1.5), plant(16, 7, 1.3), plant(-16.2, -10.4, 1.2));
  // beanbags
  for (const [x, z, c] of [
    [-13, 5.5, 0xffd43b],
    [-11.2, 6.6, 0x63e6be],
  ] as const) {
    const b = ball(0.95, mat(c), x, 0.5, z, 1);
    b.scale.y = 0.6;
    g.add(solid(b, { round: true }));
  }

  // outside: other brick buildings, a water tower, fire escapes
  const out = new THREE.Group();
  for (const [x, z, w, h, c] of [
    [-10, -34, 26, 30, 0x9c4734],
    [22, -40, 20, 44, 0xb55a41],
    [-48, -8, 18, 36, 0x8a5a44],
    [-44, 24, 22, 24, 0xa8503a],
  ] as const) {
    out.add(box(w, h, 16, mat(c), x, h / 2 - 10, z));
    for (let wy = 0; wy < Math.floor(h / 5); wy++)
      for (let wx = 0; wx < Math.floor(w / 4); wx++) {
        if ((wx + wy * 3) % 4 === 0) continue;
        out.add(
          box(
            1.6,
            2.2,
            0.2,
            glow(0xffe8a8, (wx * 7 + wy) % 3 ? 0.15 : 0.9),
            x - w / 2 + 2.2 + wx * 4,
            -8 + wy * 5 + 1.5,
            z + 8.1,
          ),
        );
      }
  }
  out.add(
    cyl(3, 3, 5, mat(0x8a6a45), -10, 23.5, -34, 10),
    cone(3.4, 2.4, mat(0x5c3d2e), -10, 27, -34, 10),
  );
  g.add(quiet(out));

  return {
    group: g,
    elevation: 10,
    clouds: [40, 80],
    // warm light through the tall back windows
    light: {
      hemi: 0.95,
      sky: 0xfff0dd,
      ground: 0x8a6a55,
      sun: 1.35,
      sunColor: 0xffe2b8,
      from: [5, 16, -16],
      shadows: false,
    },
    outside: 0x4a4f5c,
    dock: 'yard',
    update(_dt, t) {
      neonLight.intensity = 16 * (0.85 + Math.sin(t * 3) * 0.15);
      pendants.forEach((p, i) => (p.intensity = 24 * (0.95 + Math.sin(t * 1.3 + i) * 0.05)));
    },
  };
}

// ------------------------------------------------------------------ 3: a-grade campus

function campusA(): Venue {
  const g = new THREE.Group();
  const H = 8.4;
  floor(
    g,
    surface(
      canvasTexture(
        128,
        (c, s) => {
          c.fillStyle = '#f4f6fb';
          c.fillRect(0, 0, s, s);
          c.strokeStyle = '#dde3f0';
          c.lineWidth = 2;
          c.strokeRect(0, 0, s, s);
        },
        9,
        5,
      ),
      { roughness: 0.25, metalness: 0.15 },
    ),
  );
  const white = mat(0xfafbff, { flatShading: false });
  const glassAll = (a: number, b: number): Opening[] => [
    { a, b, sill: 0, head: H - 0.5, glass: true },
  ];
  wall(g, 'back', H, white, glassAll(-ROOM.x + 0.5, ROOM.x - 0.5), 0xdfe6ee);
  wall(g, 'left', H, white, glassAll(ROOM.zBack + 0.5, ROOM.zFront - 0.5), 0xdfe6ee);
  wall(
    g,
    'right',
    H,
    white,
    [
      { a: ROOM.zBack + 0.5, b: -7.5, sill: 0, head: H - 0.5, glass: true },
      { a: -7, b: 3, head: 6 },
      { a: 3.5, b: ROOM.zFront - 0.5, sill: 0, head: H - 0.5, glass: true },
    ],
    0xdfe6ee,
  );
  // the front wall is alive
  wall(g, 'front', H, mat(0x2b8a3e));
  for (let i = 0; i < 90; i++) {
    const leaf = cone(
      0.35,
      0.9,
      mat([0x2f9e44, 0x37b24d, 0x51cf66, 0x2b8a3e][i % 4]),
      -16.5 + ((i * 7.3) % 33),
      0.6 + ((i * 3.1) % 7),
      ROOM.zFront - 0.15,
      5,
    );
    leaf.rotation.x = -Math.PI / 2 + ((i % 5) - 2) * 0.2;
    g.add(quiet(leaf));
  }
  const logo = sign(
    ['VIBE'],
    7,
    2.4,
    null,
    '#ffffff',
    '900 200px ui-rounded, "Arial Rounded MT Bold", sans-serif',
    true,
  );
  logo.position.set(0, 5.4, ROOM.zFront - 0.5);
  logo.rotation.y = Math.PI;
  g.add(logo);
  ceiling(g, H, mat(0xffffff, { flatShading: false }));
  // halo lights
  const rings = [
    [-8, -1, 1.6],
    [1, 2, 2.2],
    [-3, 5.5, 1.3],
  ].map(([x, z, r]) => {
    const ring = torus(r, 0.07, glow(0xffffff, 3), x, H - 1.6, z);
    ring.rotation.x = Math.PI / 2;
    g.add(quiet(ring));
    lamp(g, x, H - 1.8, z, 0xffffff, 26, 26);
    return ring;
  });
  // indoor tree in a planter you could swim in
  const tree = new THREE.Group();
  tree.add(
    cyl(1.5, 1.2, 0.9, mat(0xffffff), 0, 0.45, 0, 12),
    cyl(0.22, 0.3, 3.4, mat(0x8a6a45), 0, 2.4, 0, 6),
  );
  for (const [x, y, z, r] of [
    [0, 5, 0, 1.6],
    [0.9, 4.4, 0.3, 1.1],
    [-0.8, 4.6, -0.4, 1.2],
    [0.2, 5.8, 0.5, 1],
  ])
    tree.add(ball(r, mat(0x40c057), x, y, z, 1));
  tree.position.set(11.4, 0, 5.8);
  g.add(solid(tree, { round: true }));
  // glass meeting pod, permanently booked
  const pod = new THREE.Group();
  pod.add(
    quiet(box(4.4, 3.2, 3.6, GLASS, 0, 1.6, 0)),
    box(4.6, 0.12, 3.8, mat(0xffffff), 0, 3.26, 0),
    box(2.2, 0.1, 1.1, mat(0xf1f3f5), 0, 1, 0),
    cyl(0.08, 0.08, 1, mat(0xadb5bd), 0, 0.5, 0, 6),
  );
  for (const sx of [-0.7, 0.7])
    pod.add(ball(0.32, mat(sx < 0 ? 0xff8fab : 0x4dd8ff), sx, 0.5, 1, 1));
  pod.position.set(-13.5, 0, 5.6);
  g.add(solid(pod));
  const booked = sign(
    ['BOOKED', 'until 2031'],
    1.6,
    0.8,
    '#ff6b6b',
    '#ffffff',
    'bold 90px sans-serif',
  );
  booked.position.set(-11.2, 2.2, 5.6);
  booked.rotation.y = Math.PI / 2;
  g.add(booked);
  // kombucha tap
  g.add(
    solid(box(2.6, 1.1, 0.9, mat(0xffffff), 5, 0.55, ROOM.zFront - 1.2)),
    cyl(0.05, 0.05, 0.6, mat(0xffd43b, { metalness: 0.8 }), 4.4, 1.4, ROOM.zFront - 1.2, 6),
    cyl(0.05, 0.05, 0.6, mat(0xffd43b, { metalness: 0.8 }), 5.6, 1.4, ROOM.zFront - 1.2, 6),
  );
  // tasteful, meaningless sculpture
  const knot = new THREE.Mesh(
    new THREE.TorusKnotGeometry(0.8, 0.22, 60, 8),
    mat(0xffd43b, { metalness: 0.9, roughness: 0.2, flatShading: false }),
  );
  knot.position.set(15, 2.2, -9.5);
  knot.castShadow = true;
  g.add(solid(box(1.2, 1.2, 1.2, mat(0xffffff), 15, 0.6, -9.5)), knot);
  g.add(plant(-16, -10.6, 1.4), plant(16.2, -10.4, 1.2));

  return {
    group: g,
    elevation: 62,
    clouds: [30, 70],
    // daylight from the glass on the right, high up
    light: {
      hemi: 1.4,
      sky: 0xffffff,
      ground: 0xcfd8ff,
      sun: 1.9,
      sunColor: 0xffffff,
      from: [16, 22, -6],
      shadows: true,
    },
    outside: 0x3a3f4f,
    dock: 'sky',
    update(dt, t) {
      knot.rotation.y += dt * 0.4;
      rings.forEach((r, i) => (r.position.y = H - 1.6 + Math.sin(t * 0.8 + i * 2) * 0.12));
    },
  };
}

// ------------------------------------------------------------------ 4: vibe tower

function tower(): Venue {
  const g = new THREE.Group();
  floor(
    g,
    surface(
      canvasTexture(
        256,
        (c, s) => {
          c.fillStyle = '#1c1830';
          c.fillRect(0, 0, s, s);
          for (let i = 0; i < 14; i++) {
            c.strokeStyle = `rgba(${150 + i * 6},${130 + i * 4},220,0.18)`;
            c.lineWidth = 1 + (i % 3);
            c.beginPath();
            c.moveTo(Math.random() * s, 0);
            c.bezierCurveTo(
              Math.random() * s,
              s / 3,
              Math.random() * s,
              (2 * s) / 3,
              Math.random() * s,
              s,
            );
            c.stroke();
          }
          c.strokeStyle = '#ffd43b';
          c.lineWidth = 3;
          c.strokeRect(1.5, 1.5, s - 3, s - 3);
        },
        5,
        3,
      ),
      { roughness: 0.2, metalness: 0.4 },
    ),
  );
  // no walls up here, just a glass railing between you and a very long think
  const rail = new THREE.MeshStandardMaterial({
    color: 0x9fd8ff,
    transparent: true,
    opacity: 0.22,
    roughness: 0.05,
    depthWrite: false,
  });
  const edge = glow(0x4dd8ff, 2);
  const railing = (x: number, z: number, w: number, d: number) => {
    g.add(
      quiet(box(w, 1.25, d, rail, x, 0.62, z)),
      quiet(box(w, 0.06, d, edge, x, 1.28, z)),
      quiet(box(w + 0.1, 0.08, d + 0.1, glow(0xe599f7, 1.6), x, 0.02, z)),
    );
  };
  railing(0, ROOM.zBack - 0.1, ROOM.x * 2, 0.08);
  railing(0, ROOM.zFront + 0.1, ROOM.x * 2, 0.08);
  railing(-ROOM.x - 0.1, ROOM_MID_Z, 0.08, ROOM_DEPTH);
  // the shipping side is open: there is a dock out there the size of a small country
  railing(ROOM.x + 0.1, (ROOM.zBack - 8) / 2, 0.08, -8 - ROOM.zBack);
  railing(ROOM.x + 0.1, (ROOM.zFront + 4) / 2, 0.08, ROOM.zFront - 4);

  // four pylons holding up a halo, because why not
  const pylons: THREE.Mesh[] = [];
  for (const sx of [-1, 1])
    for (const sz of [ROOM.zBack + 0.8, ROOM.zFront - 0.8]) {
      g.add(
        solid(
          box(
            0.7,
            11,
            0.7,
            mat(0x2b2440, { metalness: 0.6, roughness: 0.3 }),
            sx * (ROOM.x - 0.8),
            5.5,
            sz,
          ),
          { pad: 0.1 },
        ),
      );
      const strip = quiet(
        box(
          0.1,
          10.6,
          0.72,
          glow(sx < 0 ? 0x4dd8ff : 0xff6ba8, 2.2),
          sx * (ROOM.x - 1.16),
          5.5,
          sz,
        ),
      );
      pylons.push(strip);
      g.add(strip);
    }
  const halo = torus(15, 0.18, glow(0xffffff, 2.5), 0, 11.2, ROOM_MID_Z);
  halo.rotation.x = Math.PI / 2;
  halo.scale.set(1.12, 0.62, 1);
  g.add(quiet(halo));
  lamp(g, -9, 6, 0, 0x4dd8ff, 60, 34);
  lamp(g, 9, 6, 2, 0xff6ba8, 60, 34);
  // antenna spire with the obligatory blinking light
  g.add(
    solid(
      quiet(cyl(0.12, 0.5, 22, mat(0xadb5bd, { metalness: 0.7 }), -15.6, 11, ROOM.zBack + 1, 6)),
      { round: true },
    ),
  );
  const beacon = ball(0.35, glow(0xff4d6d, 4), -15.6, 22.3, ROOM.zBack + 1, 1);
  g.add(quiet(beacon));
  // holographic globe of everywhere your apps are installed (everywhere)
  const globe = new THREE.Group();
  globe.add(
    quiet(
      new THREE.Mesh(
        new THREE.IcosahedronGeometry(1.5, 2),
        new THREE.MeshBasicMaterial({
          color: 0x4dd8ff,
          wireframe: true,
          transparent: true,
          opacity: 0.7,
        }),
      ),
    ),
  );
  const orbit = torus(2.1, 0.03, glow(0xffd43b, 2));
  orbit.rotation.x = 1.2;
  globe.add(quiet(orbit));
  globe.position.set(-13, 3, 5);
  g.add(globe, solid(cyl(1, 1.3, 0.5, mat(0x2b2440), -13, 0.25, 5, 12), { round: true }));
  // a tasteful infinity pool
  g.add(
    quiet(
      box(
        7,
        0.06,
        3,
        new THREE.MeshStandardMaterial({
          color: 0x3bc9db,
          emissive: 0x1098ad,
          emissiveIntensity: 0.6,
          roughness: 0.1,
          transparent: true,
          opacity: 0.85,
        }),
        -6,
        0.03,
        6.2,
      ),
    ),
  );
  const searchlights = [-1, 1].map((s) => {
    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(2.2, 60, 12, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xcfe8ff,
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    beam.geometry.translate(0, -30, 0);
    beam.rotation.x = Math.PI;
    const holder = new THREE.Group();
    holder.position.set(s * 16, 0.5, ROOM.zFront - 1);
    holder.add(beam);
    g.add(holder);
    return holder;
  });

  // the tips of lesser skyscrapers poking out of the clouds
  const out = new THREE.Group();
  for (const [x, z, top, w] of [
    [-60, -70, -6, 12],
    [40, -110, 10, 16],
    [-110, 20, -14, 14],
    [-40, 90, -2, 10],
    [90, 100, 4, 14],
    [-150, -90, 16, 18],
  ] as const) {
    out.add(
      box(w, 120, w, mat(0x0b0d1a, { metalness: 0.6, roughness: 0.3 }), x, top - 60, z),
      box(0.5, 9, 0.5, mat(0xadb5bd), x, top + 4.5, z),
      ball(0.6, glow(0xff4d6d, 3), x, top + 9.3, z, 0),
    );
    // neon edges and rings: the grid never sleeps
    const edge = glow(x % 20 ? 0x4dd8ff : 0xff8c42, 2.5);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1])
        out.add(box(0.3, 120, 0.3, edge, x + (sx * w) / 2, top - 60, z + (sz * w) / 2));
    for (let i = 0; i < 8; i++)
      out.add(box(w + 0.2, 0.35, w + 0.2, glow(0x4dd8ff, 1.4), x, top - 3 - i * 12, z));
  }
  g.add(quiet(out));

  return {
    group: g,
    elevation: 190,
    clouds: [-34, -8],
    // a low, purple sun: long shadows across the deck
    light: {
      hemi: 1.0,
      sky: 0xcbd0ff,
      ground: 0x6a4bd8,
      sun: 1.2,
      sunColor: 0xd8d0ff,
      from: [-18, 9, -14],
      shadows: true,
    },
    outside: 0x12101f,
    dock: 'tron',
    update(dt, t) {
      beacon.scale.setScalar(Math.sin(t * 2.2) > 0.3 ? 1.25 : 0.6);
      globe.rotation.y += dt * 0.5;
      halo.rotation.z += dt * 0.1;
      pylons.forEach(
        (p, i) =>
          ((p.material as THREE.MeshStandardMaterial).emissiveIntensity =
            1.8 + Math.sin(t * 2 + i * 1.6) * 0.8),
      );
      searchlights.forEach((s, i) => {
        s.rotation.z = Math.sin(t * 0.35 + i * 2) * 0.5;
        s.rotation.x = Math.cos(t * 0.27 + i) * 0.35;
      });
    },
  };
}

export function buildVenue(level: number): VenueScene {
  const venue = [garage, officeC, loftB, campusA, tower][Math.min(level, 4)]();
  // measure the furniture first, then weld everything that stands still into a few meshes
  const colliders = footprints(venue.group);
  venue.setFlicker?.(true);
  const moving = movingParts(venue.group, (dt, t) => venue.update(dt, t));
  fuse(venue.group, moving, false);
  return { ...venue, colliders };
}

// ------------------------------------------------------------------ the city outside

/** A ring of buildings around the office, far enough away to never be in the way. */
export function city(): THREE.Group {
  const g = new THREE.Group();
  const windows = canvasTexture(64, (c, s) => {
    c.fillStyle = '#000';
    c.fillRect(0, 0, s, s);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 4; x++) {
        if (Math.random() < 0.35) continue;
        c.fillStyle = Math.random() < 0.8 ? '#ffe8a8' : '#9fe8ff';
        c.fillRect(x * 16 + 4, y * 8 + 2, 8, 4);
      }
  });
  const palette = [0x495057, 0x5c5f77, 0x6b7a8f, 0x7a6f8f, 0x54657a];
  const towers: THREE.BufferGeometry[] = [];
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 90; i++) {
    const a = rnd() * Math.PI * 2;
    const r = 80 + rnd() * 190;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // keep the loading dock side clear so the app mountain has somewhere to be
    if (x > 10 && x < 190 && z > -80 && z < 60) continue;
    const w = 10 + rnd() * 16;
    const h = 20 + rnd() * rnd() * 190;
    // one material and one mesh for the whole skyline: each tower's window count goes into its
    // texture coordinates, its paint into its vertices
    const box = new THREE.BoxGeometry(w, h, w).toNonIndexed();
    const uv = box.attributes['uv'] as THREE.BufferAttribute;
    const [rx, ry] = [Math.round(w / 5), Math.round(h / 6)];
    for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * rx, uv.getY(k) * ry);
    const paint = new THREE.Color(palette[i % 5]);
    const colors = new Float32Array(uv.count * 3);
    for (let k = 0; k < uv.count; k++) colors.set([paint.r, paint.g, paint.b], k * 3);
    box.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    box.translate(x, h / 2, z);
    towers.push(box);
  }
  const skyline = new THREE.Mesh(
    mergeGeometries(towers),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.8,
      emissive: 0xffffff,
      emissiveMap: windows,
      emissiveIntensity: 0.55,
    }),
  );
  for (const t of towers) t.dispose();
  // it surrounds the office, so some of it is always in view
  skyline.frustumCulled = false;
  g.add(skyline);
  return g;
}

/**
 * The loading dock outside the elevated offices: a big concrete deck where shipped apps pile
 * up, dressed with the things loading docks have so it does not read as a grey void.
 */
export function loadingDock(style: 'yard' | 'sky' | 'tron'): THREE.Group {
  const g = new THREE.Group();
  const tron = style === 'tron';
  const sky = style === 'sky' || tron;
  const neon = tron ? 0x4dd8ff : 0xffd43b;
  const neon2 = tron ? 0xff8c42 : 0xff6ba8;
  const W = 160;
  const D = 110;
  const cx = ROOM.x + 0.4 + W / 2;
  const cz = -12;
  const concrete = surface(
    canvasTexture(
      256,
      (c, s) => {
        c.fillStyle = '#6b7280';
        c.fillRect(0, 0, s, s);
        speckle(c, s, 900, ['#626a78', '#737b89', '#5c6472']);
        // panel seams
        c.strokeStyle = '#4b525f';
        c.lineWidth = 4;
        c.strokeRect(2, 2, s - 4, s - 4);
        c.beginPath();
        c.moveTo(s / 2, 0);
        c.lineTo(s / 2, s);
        c.moveTo(0, s / 2);
        c.lineTo(s, s / 2);
        c.stroke();
      },
      W / 8,
      D / 8,
    ),
  );
  const skydeck = surface(
    canvasTexture(
      256,
      (c, s) => {
        c.fillStyle = '#2f3447';
        c.fillRect(0, 0, s, s);
        speckle(c, s, 300, ['#2a2f41', '#363b50']);
        c.strokeStyle = '#4a5068';
        c.lineWidth = 3;
        c.strokeRect(1.5, 1.5, s - 3, s - 3);
      },
      W / 10,
      D / 10,
    ),
    { roughness: 0.35, metalness: 0.2 },
  );
  // the tower's deck is straight out of the grid: black glass with glowing seams
  const gridTex = canvasTexture(
    256,
    (c, s) => {
      c.fillStyle = '#000';
      c.fillRect(0, 0, s, s);
      c.strokeStyle = '#4dd8ff';
      c.lineWidth = 4;
      c.strokeRect(2, 2, s - 4, s - 4);
      c.strokeStyle = '#1f6f8a';
      c.lineWidth = 2;
      for (let i = 1; i < 4; i++) {
        c.beginPath();
        c.moveTo((s * i) / 4, 0);
        c.lineTo((s * i) / 4, s);
        c.moveTo(0, (s * i) / 4);
        c.lineTo(s, (s * i) / 4);
        c.stroke();
      }
    },
    W / 12,
    D / 12,
  );
  const trondeck = new THREE.MeshStandardMaterial({
    color: 0x0b0d1a,
    roughness: 0.15,
    metalness: 0.6,
    emissive: 0xffffff,
    emissiveMap: gridTex,
    emissiveIntensity: 0.9,
  });
  const deck = box(W, 0.6, D, tron ? trondeck : sky ? skydeck : concrete, cx, -0.42, cz);
  deck.castShadow = false;
  g.add(deck);
  // hazard stripe lip all the way round, and a rail so nobody walks off
  const lip = sky ? glow(neon, tron ? 2.2 : 1.2) : mat(0xffd43b);
  const rail = sky
    ? new THREE.MeshStandardMaterial({
        color: 0x9fd8ff,
        transparent: true,
        opacity: 0.25,
        roughness: 0.05,
        depthWrite: false,
      })
    : glow(0xffd43b, 0.3);
  for (const [x, z, w, d] of [
    [cx, cz - D / 2, W, 1.2],
    [cx, cz + D / 2, W, 1.2],
    [cx + W / 2, cz, 1.2, D],
  ] as const) {
    g.add(quiet(box(w, 0.62, d, lip, x, -0.42, z)));
    g.add(
      quiet(box(w > d ? w : 0.1, sky ? 1.2 : 0.08, w > d ? 0.1 : d, rail, x, sky ? 0.6 : 1.0, z)),
    );
    if (sky) continue;
    for (let i = 0; i < (w > d ? w : d) / 8; i++) {
      g.add(
        quiet(
          box(
            0.1,
            1.0,
            0.1,
            mat(0x343a55),
            w > d ? x - w / 2 + 4 + i * 8 : x,
            0.5,
            w > d ? z : z - d / 2 + 4 + i * 8,
          ),
        ),
      );
    }
  }
  // painted lanes leading out to each heap
  const paint = mat(0xffe066, { flatShading: false });
  for (const [x1, z1] of [
    [23.5, -2],
    [33, -12],
    [66, 4],
    [140, -34],
  ] as const) {
    const len = Math.hypot(x1 - (ROOM.x + 1), z1 - 2);
    const lane = box(len, 0.02, 0.5, paint, (ROOM.x + 1 + x1) / 2, -0.1, (2 + z1) / 2);
    lane.rotation.y = -Math.atan2(z1 - 2, x1 - (ROOM.x + 1));
    g.add(quiet(lane));
  }
  if (sky) {
    // a sky-deck: helipads for the drones, runway lights, nothing you would need a forklift for
    for (const [x, z] of [
      [40, 24],
      [100, -40],
    ] as const) {
      g.add(quiet(cyl(9, 9, 0.08, mat(0x1b1b2f), x, -0.08, z, 24)));
      const ring = torus(8.2, 0.25, glow(tron ? neon2 : 0xffd43b, tron ? 2.5 : 1.5), x, -0.04, z);
      ring.rotation.x = Math.PI / 2;
      g.add(quiet(ring));
      const h = sign(['H'], 8, 8, null, tron ? '#ff8c42' : '#ffd43b', '900 420px sans-serif');
      h.rotation.x = -Math.PI / 2;
      h.position.set(x, 0.02, z);
      g.add(h);
    }
    for (let i = 0; i < 18; i++) {
      g.add(quiet(ball(0.25, glow(i % 2 ? neon : neon2, 2.5), 24 + i * 8, 0.1, 12, 0)));
      g.add(quiet(ball(0.25, glow(i % 2 ? neon : neon2, 2.5), 24 + i * 8, 0.1, -20, 0)));
    }
    if (tron) {
      // light-cycle trails left across the deck by something that is definitely not street legal
      const trail = (pts: [number, number][], color: number) => {
        for (let i = 1; i < pts.length; i++) {
          const [x0, z0] = pts[i - 1];
          const [x1, z1] = pts[i];
          const len = Math.hypot(x1 - x0, z1 - z0);
          const seg = box(len, 0.5, 0.18, glow(color, 3), (x0 + x1) / 2, 0.25, (z0 + z1) / 2);
          seg.rotation.y = -Math.atan2(z1 - z0, x1 - x0);
          g.add(quiet(seg));
        }
      };
      trail(
        [
          [22, 36],
          [70, 36],
          [70, -30],
          [130, -30],
          [130, 20],
        ],
        0x4dd8ff,
      );
      trail(
        [
          [160, -60],
          [110, -60],
          [110, 44],
          [48, 44],
          [48, 2],
        ],
        0xff8c42,
      );
      // and a couple of recognizers hovering over the far edge, keeping an eye on things
      for (const [x, z, y] of [
        [120, -40, 22],
        [60, 50, 28],
      ] as const) {
        const r = new THREE.Group();
        r.add(
          box(10, 1.2, 1.4, mat(0x0b0d1a), 0, 0, 0),
          box(1.4, 7, 1.4, mat(0x0b0d1a), -4.3, -3.5, 0),
          box(1.4, 7, 1.4, mat(0x0b0d1a), 4.3, -3.5, 0),
        );
        r.add(
          quiet(box(10.2, 0.15, 1.5, glow(0x4dd8ff, 3), 0, 0.6, 0)),
          quiet(box(1.5, 7.2, 0.15, glow(0x4dd8ff, 3), -4.3, -3.5, 0.75)),
          quiet(box(1.5, 7.2, 0.15, glow(0x4dd8ff, 3), 4.3, -3.5, 0.75)),
        );
        r.position.set(x, y, z);
        r.rotation.y = 0.6;
        g.add(r);
      }
    }
    // a couple of antennas and an air handler, because every roof has them
    g.add(
      box(6, 3, 4, mat(0x495057), 150, 1.5, 30),
      cyl(0.15, 0.2, 14, mat(0xadb5bd), 160, 7, -50, 6),
      ball(0.4, glow(0xff4d6d, 3), 160, 14.3, -50, 0),
    );
    return g;
  }

  // container stacks along the back
  const colors = [0xe03131, 0x1c7ed6, 0x2f9e44, 0xf08c00, 0x7048e8, 0x868e96];
  let n = 0;
  for (const [x, z, rows] of [
    [40, cz - D / 2 + 8, 3],
    [58, cz - D / 2 + 9, 2],
    [95, cz - D / 2 + 8, 4],
    [120, cz + D / 2 - 9, 2],
    [150, cz + D / 2 - 10, 3],
  ] as const) {
    for (let r = 0; r < rows; r++)
      for (let k = 0; k < 2; k++) {
        const c = box(
          12,
          2.6,
          2.5,
          mat(colors[n++ % colors.length], { metalness: 0.3, roughness: 0.6 }),
          x + (r % 2) * 1.5,
          1.3 + r * 2.6,
          z + k * 3,
        );
        c.rotation.y = (n % 3) * 0.04;
        g.add(c);
      }
  }
  // a gantry crane over the containers heap
  const steel = mat(0xffd43b, { metalness: 0.5, roughness: 0.4 });
  for (const z of [-14, 22])
    g.add(box(1.2, 26, 1.2, steel, 66, 13, z), box(1.2, 26, 1.2, steel, 86, 13, z));
  g.add(
    box(22, 1.4, 1.4, steel, 76, 26.5, -14),
    box(22, 1.4, 1.4, steel, 76, 26.5, 22),
    box(1.4, 1.4, 38, steel, 76, 26.5, 4),
  );
  g.add(
    quiet(cyl(0.05, 0.05, 12, mat(0x1b1b2f), 76, 20, 4, 4)),
    box(3, 1.2, 3, mat(0x343a55), 76, 14, 4),
  );
  // lamp posts along the main lane
  for (let i = 0; i < 6; i++) {
    const x = 28 + i * 24;
    g.add(
      quiet(cyl(0.18, 0.22, 9, mat(0x495057), x, 4.5, 18, 6)),
      quiet(box(2.4, 0.3, 0.8, mat(0x495057), x + 1, 9, 18)),
    );
    g.add(quiet(box(1.6, 0.12, 0.5, glow(0xfff3bf, 2.5), x + 1.3, 8.8, 18)));
  }
  // cones, because someone is always working on something
  for (let i = 0; i < 7; i++)
    g.add(quiet(cone(0.35, 0.9, mat(0xff6b35), 22 + i * 1.6, 0.45, 12 + Math.sin(i) * 1.5, 8)));
  // a forklift that has been "about to move" for years
  const fork = new THREE.Group();
  fork.add(
    box(2.2, 1.2, 1.4, mat(0xffd43b), 0, 0.9, 0),
    box(1.2, 1.2, 1.2, mat(0x1b1b2f), -0.3, 2.0, 0),
    box(0.15, 3.2, 1.3, mat(0x343a55), 1.3, 1.7, 0),
    box(1.4, 0.08, 0.25, mat(0x868e96), 2.0, 0.2, -0.4),
    box(1.4, 0.08, 0.25, mat(0x868e96), 2.0, 0.2, 0.4),
  );
  for (const sx of [-0.7, 0.7])
    for (const sz of [-0.8, 0.8])
      fork.add(cyl(0.4, 0.4, 0.3, mat(0x1b1b2f), sx, 0.4, sz, 10).rotateX(Math.PI / 2));
  fork.position.set(36, 0, 14);
  fork.rotation.y = 0.7;
  g.add(fork);
  return g;
}
