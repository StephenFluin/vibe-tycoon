import * as THREE from 'three';
import { VENUES } from './content';
import { BotKind, Game } from './game';
import { ball, box, cone, cyl, disposeTree, mat } from './helpers';
import { PlayerRig } from './player';
import {
  BOT_PALETTES,
  BotPalette,
  cloud,
  coderBot,
  droneBot,
  investor,
  Prop,
  roombaCat,
  testerBot,
} from './props';

/** how long the walk past the camera takes, in seconds, however many are walking */
const WALK = 34;
/** the path a banner takes up ahead of its HQ's bots, and the space after each block of one kind */
const BANNER_ROOM = 7;
const BLOCK_GAP = 3;

/** the marching order within an HQ: builder, hover height, where a party hat sits, what to call them */
const ROSTER: {
  kind: BotKind;
  make: (p: BotPalette) => Prop;
  y: number;
  hatY: number;
  one: string;
  many: string;
}[] = [
  { kind: 'coder', make: coderBot, y: 0, hatY: 1.28, one: 'code monkey', many: 'code monkeys' },
  { kind: 'tester', make: testerBot, y: 0, hatY: 1.0, one: 'test gremlin', many: 'test gremlins' },
  { kind: 'drone', make: droneBot, y: 3, hatY: 0.3, one: 'drone', many: 'drones' },
];

/** The banner carried ahead of an HQ's bots: its name and the head-count, on two poles. */
function banner(title: string, roster: string): THREE.Group {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff8e7';
  g.fillRect(0, 0, 1024, 256);
  g.strokeStyle = '#e8590c';
  g.lineWidth = 14;
  g.strokeRect(7, 7, 1010, 242);
  g.textAlign = 'center';
  g.fillStyle = '#1b1b2f';
  g.font = '800 104px system-ui, sans-serif';
  g.fillText(title, 512, 128, 960);
  g.fillStyle = '#5c5f77';
  g.font = '600 52px system-ui, sans-serif';
  g.fillText(roster, 512, 208, 960);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const cloth = new THREE.Mesh(
    new THREE.PlaneGeometry(4.4, 1.1),
    new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide }),
  );
  cloth.position.y = 5.2;
  const pole = mat(0x6d4c2f);
  const sign = new THREE.Group();
  sign.add(
    cloth,
    cyl(0.05, 0.05, 5.8, pole, -2.25, 2.9, 0, 6),
    cyl(0.05, 0.05, 5.8, pole, 2.25, 2.9, 0, 6),
  );
  return sign;
}

/**
 * A block of identical marchers in the credits, drawn with instancing: one draw call per body part
 * however many you bought, so the parade can be exactly your head-count.
 */
interface Herd {
  root: THREE.Group;
  parts: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 }[];
  hats: { mesh: THREE.InstancedMesh; local: THREE.Matrix4; who: number[] } | null;
  n: number;
  /** x of the front rank before any travel; ranks step back from here */
  x0: number;
  /** hover height for drones, 0 for walkers */
  y: number;
  /** how many march side by side, how far apart the ranks are, and how far apart the files */
  cols: number;
  gap: number;
  lane: number;
  scale: Float32Array;
  bob: Float32Array;
}

/**
 * The end-of-game credits. Somewhere green, far from the office: a meadow by a waterfall.
 * Everyone you ever hired walks past the camera once, in ranks, you at the back.
 */
export class Parade {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  /** how long the walk takes, in seconds */
  readonly duration: number;
  /** true once the last marcher has walked out of frame */
  done = false;
  private marchers: { prop: Prop; y: number; bob: number }[];
  private herds: Herd[];
  /** how far everyone has walked so far */
  private travel = 0;
  /** x of the last marcher at the start: when it has crossed the frame, the parade is over */
  private tail: number;
  private speed: number;
  private falls: THREE.Texture;
  private mist: THREE.BufferGeometry;

  constructor(game: Game, aspect: number) {
    const scene = new THREE.Scene();
    // the morning after the last ship: a low sun, a peach haze, long shadows
    scene.background = new THREE.Color(0xa9d6f5);
    scene.fog = new THREE.Fog(0xf6ddc9, 60, 220);
    scene.add(new THREE.HemisphereLight(0xffe4cc, 0x4f8a3a, 1.3));
    const sun = new THREE.DirectionalLight(0xffc98a, 2.4);
    sun.position.set(-40, 14, 18);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -30,
      right: 30,
      top: 30,
      bottom: -30,
      near: 1,
      far: 100,
    });
    scene.add(sun);

    // meadow
    const grassTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.fillStyle = '#5fae4c';
      g.fillRect(0, 0, 128, 128);
      for (let k = 0; k < 500; k++) {
        g.fillStyle = ['#56a344', '#6abb56', '#4e9a3d', '#79c463'][k % 4];
        g.fillRect(Math.random() * 128, Math.random() * 128, 2, 3);
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(60, 60);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(400, 400),
      new THREE.MeshStandardMaterial({ map: grassTex, roughness: 1 }),
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    // the path they walk along, worn into the grass
    const path = box(400, 0.04, 3.2, mat(0xb08d57), 0, 0.02, 0);
    path.castShadow = false;
    scene.add(path);

    // the cliff and the waterfall behind the path
    const rock = mat(0x6f6a7a, { roughness: 1 });
    scene.add(
      box(44, 20, 12, rock, 2, 10, -30),
      box(22, 26, 10, rock, -22, 13, -34),
      box(26, 15, 10, rock, 30, 7.5, -33),
    );
    for (let k = 0; k < 14; k++) {
      const r = ball(
        1 + Math.random() * 1.6,
        rock,
        -16 + k * 2.6 + Math.random(),
        0.5,
        -22 + Math.random() * 2,
        1,
      );
      r.scale.y = 0.6;
      scene.add(r);
    }
    const foam = document.createElement('canvas');
    foam.width = 64;
    foam.height = 256;
    const fc = foam.getContext('2d')!;
    fc.fillStyle = '#9fd8ff';
    fc.fillRect(0, 0, 64, 256);
    for (let k = 0; k < 90; k++) {
      fc.fillStyle = k % 3 ? 'rgba(255,255,255,0.85)' : 'rgba(205,240,255,0.9)';
      fc.fillRect(
        Math.random() * 64,
        Math.random() * 256,
        2 + Math.random() * 4,
        8 + Math.random() * 30,
      );
    }
    const foamTex = new THREE.CanvasTexture(foam);
    foamTex.wrapT = THREE.RepeatWrapping;
    foamTex.colorSpace = THREE.SRGBColorSpace;
    const falls = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 20),
      new THREE.MeshStandardMaterial({
        map: foamTex,
        transparent: true,
        opacity: 0.92,
        roughness: 0.2,
      }),
    );
    falls.position.set(4, 10, -23.9);
    scene.add(falls);
    // the plunge pool and the stream it feeds, off to the right
    const water = new THREE.MeshStandardMaterial({
      color: 0x4dabf7,
      transparent: true,
      opacity: 0.85,
      roughness: 0.15,
      metalness: 0.2,
    });
    const pool = new THREE.Mesh(new THREE.CircleGeometry(7, 24), water);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(4, 0.05, -19);
    scene.add(pool);
    const stream = box(60, 0.08, 3, water, 36, 0.04, -12);
    stream.rotation.y = -0.18;
    stream.castShadow = false;
    scene.add(stream);
    // mist at the bottom of the falls
    const mistGeo = new THREE.BufferGeometry();
    const mistPts = new Float32Array(160 * 3);
    for (let k = 0; k < 160; k++)
      mistPts.set([1 + Math.random() * 6, Math.random() * 6, -22 + Math.random() * 5], k * 3);
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPts, 3));
    const mist = new THREE.Points(
      mistGeo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 0.9,
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
      }),
    );
    scene.add(mist);

    // the forest, on both sides and up the slopes, never on the path
    const trunk = mat(0x6d4c2f);
    const leafMats = [0x2f9e44, 0x37b24d, 0x2b8a3e, 0x51a351].map((c) => mat(c));
    for (let k = 0; k < 160; k++) {
      const x = -120 + Math.random() * 240;
      const z = Math.random() < 0.55 ? 5 + Math.random() * 16 : -8 - Math.random() * 12;
      if (Math.abs(x - 4) < 9 && z < -10) continue; // leave the falls visible
      if (Math.abs(x) < 10 && z > 3) continue; // and nothing between the camera and the path
      const h = 3 + Math.random() * 4;
      const t = new THREE.Group();
      t.add(cyl(0.25, 0.35, h * 0.4, trunk, 0, h * 0.2, 0, 6));
      const leaf = leafMats[k % 4];
      t.add(
        cone(h * 0.45, h * 0.9, leaf, 0, h * 0.75, 0, 7),
        cone(h * 0.35, h * 0.7, leaf, 0, h * 1.15, 0, 7),
      );
      t.position.set(x, 0, z);
      t.rotation.y = Math.random() * 6;
      scene.add(t);
    }
    // far mountains and a few clouds
    for (let k = 0; k < 9; k++) {
      const m = cone(
        28 + Math.random() * 18,
        40 + Math.random() * 30,
        mat(k % 2 ? 0x8a9bb0 : 0x7d8ea3),
        -150 + k * 38,
        10,
        -110 - Math.random() * 40,
        6,
      );
      m.castShadow = false;
      scene.add(m);
    }
    for (let k = 0; k < 10; k++) {
      const c = cloud();
      c.position.set(-100 + k * 24, 28 + Math.random() * 12, -70 - Math.random() * 60);
      c.scale.setScalar(2 + Math.random() * 2);
      scene.add(c);
    }

    // the parade: every bot you ever bought, HQ by HQ in the order you moved through them, each
    // block in the colours that HQ's bots wore, behind a banner naming the place. Each kind is one
    // instanced herd, so a thousand monkeys cost the same draw calls as one.
    const group = new THREE.Group();
    const marchers: { prop: Prop; y: number; bob: number }[] = [];
    const herds: Herd[] = [];
    const stages = game.hired
      .map((bought, venue) => ({
        venue,
        blocks: ROSTER.map((r) => ({ ...r, n: Math.floor(bought[r.kind]) })).filter((r) => r.n > 0),
      }))
      .filter((stage) => stage.blocks.length);
    // a bigger roster marches more abreast and closer together, so the pace stays a walk
    const lengthAt = (abreast: number, gap: number) =>
      stages.reduce(
        (sum, stage) =>
          sum +
          BANNER_ROOM +
          stage.blocks.reduce((l, r) => l + (Math.ceil(r.n / abreast) - 1) * gap + BLOCK_GAP, 0),
        0,
      );
    let abreast = 5;
    while (abreast < 12 && lengthAt(abreast, 1.5) > WALK * 4.5) abreast++;
    const gap = lengthAt(abreast, 1.5) > WALK * 4.5 ? 1.1 : 1.5;
    const lane = abreast > 7 ? 0.9 : 1.1;
    let x = -14;
    for (const stage of stages) {
      const palette = BOT_PALETTES[stage.venue % BOT_PALETTES.length];
      const sign = banner(
        VENUES[stage.venue].name,
        stage.blocks.map((r) => `${r.n} ${r.n === 1 ? r.one : r.many}`).join('  ·  '),
      );
      sign.position.x = x - BANNER_ROOM / 2 + 1;
      group.add(sign);
      marchers.push({ prop: { group: sign, update: () => {} }, y: 0, bob: 0 });
      x -= BANNER_ROOM;
      for (const r of stage.blocks) {
        const herd = this.buildHerd(r.make, palette, r.n, r.y, r.hatY, x, abreast, gap, lane);
        group.add(herd.root);
        herds.push(herd);
        x -= (Math.ceil(r.n / abreast) - 1) * gap + BLOCK_GAP;
      }
    }
    x -= 2;
    const place = (make: () => Prop, y: number, scale = 1) => {
      const prop = make();
      prop.group.position.set(x, y, 0);
      prop.group.rotation.y = Math.PI / 2;
      prop.group.scale.setScalar(scale);
      group.add(prop.group);
      marchers.push({ prop, y, bob: Math.random() * 6 });
      return prop;
    };
    // the cat, the investor if you ever met one, and you
    place(roombaCat, 0, 1.3);
    x -= 3;
    if (game.stats.investors > 0) {
      place(investor, 0);
      x -= 3;
    }
    const you = new PlayerRig();
    you.setImplants(game.implants);
    you.root.position.set(x, 0, 0);
    you.root.rotation.y = Math.PI / 2;
    group.add(you.root);
    marchers.push({
      prop: { group: you.root, update: (dt) => you.update(dt, 'walk', 0) },
      y: 0,
      bob: 0,
    });
    scene.add(group);

    // the marchers are many and small: the trees and cliff throw the shadows, they do not
    group.traverse((o) => (o.castShadow = false));
    const camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 500);
    camera.position.set(0, 2.4, 11);
    camera.lookAt(0, 1.6, -4);

    // everyone passes the camera once, and the walk always lasts the same half a minute: a short
    // roster strolls, a long one hurries (the last marcher leaves the frame at x = 16)
    const speed = (16 - x) / WALK;
    this.scene = scene;
    this.camera = camera;
    this.marchers = marchers;
    this.herds = herds;
    this.tail = x;
    this.speed = speed;
    this.falls = foamTex;
    this.mist = mistGeo;
    this.duration = WALK;
  }

  update(dt: number, t: number) {
    this.travel += this.speed * dt;
    for (const h of this.herds) this.marchHerd(h, this.travel, t);
    for (const m of this.marchers) {
      const g = m.prop.group;
      g.position.x += this.speed * dt;
      if (m.y > 0) g.position.y = m.y + Math.sin(t * 2 + m.bob) * 0.25;
      m.prop.update(dt, t, 1);
    }
    this.done = this.tail + this.travel > 16;
    this.falls.offset.y += dt * 0.9;
    const pos = this.mist.attributes['position'] as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      let y = pos.getY(k) + dt * (0.8 + (k % 4) * 0.3);
      if (y > 7) y = 0;
      pos.setY(k, y);
    }
    pos.needsUpdate = true;
  }

  dispose() {
    disposeTree(this.scene);
  }

  /**
   * One kind of bot from one HQ, n of them, as instanced meshes. The prototype prop is built once
   * in that HQ's colours and each of its parts becomes an InstancedMesh.
   */
  private buildHerd(
    make: (p: BotPalette) => Prop,
    palette: BotPalette,
    n: number,
    y: number,
    hatY: number,
    x0: number,
    abreast: number,
    gap: number,
    lane: number,
  ): Herd {
    const HATS = [0xff6b6b, 0xffd43b, 0x4dabf7, 0xcc5de8, 0x51cf66];
    const root = new THREE.Group();
    const proto = make(palette);
    proto.group.updateMatrixWorld(true);
    const parts: Herd['parts'] = [];
    const color = new THREE.Color();
    proto.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mesh = new THREE.InstancedMesh(m.geometry, m.material, n);
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      parts.push({ mesh, local: m.matrixWorld.clone() });
      root.add(mesh);
    });
    // about a third of them found a party hat
    const who: number[] = [];
    for (let i = 0; i < n; i++) if (Math.random() < 0.35) who.push(i);
    let hats: Herd['hats'] = null;
    if (who.length) {
      const mesh = new THREE.InstancedMesh(
        new THREE.ConeGeometry(0.13, 0.34, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
        who.length,
      );
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      who.forEach((i, k) => mesh.setColorAt(k, color.setHex(HATS[i % HATS.length])));
      const local = new THREE.Matrix4()
        .makeTranslation(0.12, hatY, 0)
        .multiply(new THREE.Matrix4().makeRotationZ(-0.35))
        .multiply(new THREE.Matrix4().makeTranslation(0, 0.17, 0));
      hats = { mesh, local, who };
      root.add(mesh);
    }
    const scale = new Float32Array(n);
    const bob = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      scale[i] = 0.9 + Math.random() * 0.25;
      bob[i] = Math.random() * 6;
    }
    const cols = Math.min(abreast, n);
    const herd: Herd = { root, parts, hats, n, x0, y, cols, gap, lane, scale, bob };
    this.marchHerd(herd, 0, 0);
    return herd;
  }

  private readonly herdMatrix = new THREE.Matrix4();
  private readonly herdBase = new THREE.Matrix4();
  private readonly herdPos = new THREE.Vector3();
  private readonly herdScale = new THREE.Vector3();
  private readonly herdQuat = new THREE.Quaternion();
  private readonly herdEuler = new THREE.Euler();

  /** Places every instance of a herd for this frame: in ranks, a bob or a hop, a little sway. */
  private marchHerd(h: Herd, travel: number, t: number) {
    const {
      herdMatrix: m,
      herdBase: base,
      herdPos: p,
      herdScale: s,
      herdQuat: q,
      herdEuler: e,
    } = this;
    let hat = 0;
    for (let i = 0; i < h.n; i++) {
      const col = i % h.cols;
      const row = Math.floor(i / h.cols);
      const x = h.x0 - row * h.gap + travel;
      const y =
        h.y > 0
          ? h.y + (col % 2) * 0.6 + Math.sin(t * 2 + h.bob[i]) * 0.25
          : Math.abs(Math.sin(t * 5 + h.bob[i])) * 0.05;
      p.set(x, y, (col - (h.cols - 1) / 2) * h.lane);
      s.setScalar(h.scale[i]);
      e.set(0, Math.PI / 2, Math.sin(t * 2.5 + h.bob[i]) * 0.05);
      q.setFromEuler(e);
      base.compose(p, q, s);
      for (const part of h.parts) part.mesh.setMatrixAt(i, m.multiplyMatrices(base, part.local));
      if (h.hats && h.hats.who[hat] === i) {
        h.hats.mesh.setMatrixAt(hat, m.multiplyMatrices(base, h.hats.local));
        hat++;
      }
    }
    for (const part of h.parts) {
      part.mesh.instanceMatrix.needsUpdate = true;
      if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
    }
    if (h.hats) {
      h.hats.mesh.instanceMatrix.needsUpdate = true;
      if (h.hats.mesh.instanceColor) h.hats.mesh.instanceColor.needsUpdate = true;
    }
  }
}
