import * as THREE from 'three';
import {
  ACHIEVEMENTS,
  BASE_WALK_SPEED,
  BULB_SPOT,
  COFFEE_SPOT,
  FixedStationId,
  MODELS,
  ProducerId,
  STATIONS,
  Stage,
  StationDef,
  StationId,
  VENUES,
} from './content';
import { Footprint, footprints, pushOut, rect } from './collision';
import { fmt, money } from './format';
import { Game, GameEvent } from './game';
import {
  ball,
  box,
  clamp,
  cone,
  cyl,
  damp,
  disposeTree,
  glow,
  label,
  Label,
  mat,
  torus,
} from './helpers';
import { LaptopModel } from './laptop';
import { findPath, Point } from './nav';
import { AppMountain, WorkPile } from './piles';
import { PlayerRig, Pose } from './player';
import {
  clutter,
  cloud,
  codeDesk,
  BOT_PALETTES,
  BotPalette,
  coderBot,
  CoffeeProp,
  coffeeMachine,
  droneBot,
  fire,
  gpuRack,
  investor,
  LabProp,
  modelLab,
  Prop,
  RackProp,
  roombaCat,
  shipPad,
  testBench,
  testerBot,
} from './props';
import { Sfx } from './sfx';
import { buildVenue, city, loadingDock, ROOM, VenueScene } from './venues';
import { Viewmodel } from './viewmodel';

/** Every rebindable key, as a KeyboardEvent.code. */
export interface Binds {
  forward: string;
  back: string;
  left: string;
  right: string;
  mash: string;
  shop: string;
  trophies: string;
  mouseLook: string;
  console: string;
  settings: string;
}
export const DEFAULT_BINDS: Binds = {
  forward: 'KeyW',
  back: 'KeyS',
  left: 'KeyA',
  right: 'KeyD',
  mash: 'Space',
  shop: 'Tab',
  trophies: 'KeyT',
  mouseLook: 'KeyM',
  console: 'Backquote',
  settings: 'KeyO',
};
export const BIND_LABELS: Record<keyof Binds, string> = {
  forward: 'Walk forward',
  back: 'Walk back',
  left: 'Strafe left',
  right: 'Strafe right',
  mash: 'Mash / work harder',
  shop: 'Open the shop',
  trophies: 'Trophy case',
  mouseLook: 'Toggle mouse-look',
  console: 'Cheat console',
  settings: 'Settings',
};

export interface WorldHooks {
  onEvent(e: GameEvent): void;
  /** called a few times a second so the HUD can refresh */
  onRefresh(): void;
  /** the mouse was just captured: the HUD should get its menus out of the way */
  onLocked(): void;
}

interface StationRig {
  def: StationDef;
  prop: Prop;
  spot: THREE.Vector3;
  ring: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  sign: Label;
  hit: THREE.Mesh;
  fire?: Prop;
}

type BotKind = 'coder' | 'tester' | 'drone';
interface Slot {
  prop: Prop;
  grow: number;
  /** where it stands, if it stands anywhere (drones do not) */
  footprint?: Footprint;
}

const SIGN_COLORS: Record<FixedStationId, string> = {
  code: '#63e6be',
  test: '#ffd43b',
  lab: '#e599f7',
  ship: '#ff8fab',
};
const SKY = [
  0x9ad8ff, 0x9ad8ff, 0xffd6a5, 0xffb4c6, 0xc9a7ff, 0x8a6cf0, 0x3c2a8c, 0x1a1147, 0x090520,
];
const APP_COLORS = [0xff6b6b, 0xffd43b, 0x69db7c, 0x4dd8ff, 0xb197fc, 0xff8fab, 0xffa94d, 0xffffff];
const MAX_BOTS_SHOWN = 12;
const MAX_RACKS_SHOWN = 14;
const PARTICLES = 240;
// the room's walls, less a shoulder: the same gap on every side, windows included
const BOUNDS = { x: ROOM.x - 0.25, zMin: ROOM.zBack + 0.3, zMax: ROOM.zFront - 0.3 };
const WALKABLE = { minX: -BOUNDS.x, maxX: BOUNDS.x, minZ: BOUNDS.zMin, maxZ: BOUNDS.zMax };
const YOGA_R = 0.75;
const WALL_LINES = [
  'Your fear of falling behind drives you back to work.',
  'Outside is for people whose apps are already shipped.',
  'You could leave. The backlog would still be here.',
  'The fresh air is not going to prompt itself. Back inside.',
  'Something in you knows the next upgrade is close.',
  'Touching grass is a post-launch activity.',
  'The sun has no changelog. You turn back.',
  'Your legs try to leave; your KPIs disagree.',
  'You remember you have not shipped anything in nearly a minute.',
  'There is a standup out there somewhere. Safer inside.',
  'The cat is watching. It would tell the investors.',
  'Nature has no Wi-Fi tier. Not even 802.11a.',
  'You step outside, feel a feeling, and retreat.',
  'Grass is just a lawn that nobody has monetised yet.',
  'The door reads EXIT. Your calendar reads NO.',
  'Outside, birds are singing. Not one of them has a roadmap.',
  'A gentle breeze whispers: "the inbox".',
  'Somewhere out there, someone is shipping faster than you.',
  'Vitamin D is a nice-to-have. Apps are a must-have.',
  'You could go for a walk. The backlog could not.',
  'Your work-life balance throws a 404.',
];
const MEOWS = ['meow', 'mrrp?', 'prrrt', '…', 'MEOW.', '*judges you*'];

const EYE_HEIGHT = 1.95;
const PLAYER_RADIUS = 0.45;
const TURN_SPEED = 2.4;
/**
 * WKWebView (Tauri on macOS) has no Pointer Lock API. There, and anywhere the real thing is
 * unavailable, the game runs a "soft lock": hide the cursor, keep it grabbed and centred through
 * the Tauri window API, and read mouse deltas itself.
 */
const SOFT_LOCK = (() => {
  try {
    if (localStorage.getItem('vibe-softlock') === '1') return true;
  } catch {}
  return '__TAURI_INTERNALS__' in window;
})();
type TauriWindow = {
  setCursorGrab(on: boolean): Promise<void>;
  setCursorVisible(on: boolean): Promise<void>;
  setCursorPosition(p: unknown): Promise<void>;
};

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
  scale: Float32Array;
  bob: Float32Array;
}

const DRAG_LOOK = 0.005;
const LOCKED_LOOK = 0.0022;
const MAX_PITCH = 1.25;
/** horizontal field of view, in degrees */
const H_FOV = 100;

function wrapAngle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Everything three.js: the office seen through the player's own eyes, their hands, the bots,
 * and the per-frame loop that drives the game.
 */
export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.1, 600);
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private raf = 0;
  private last = 0;
  private lastFrameError = 0;
  private t = 0;
  private refreshIn = 0;
  private disposers: (() => void)[] = [];

  // the player: a position, a head, a pair of hands, and a body only the body-cam can see
  private pos = new THREE.Vector3(0, 0, 4.2);
  private yaw = 0;
  private pitch = -0.05;
  private target: THREE.Vector3 | null = null;
  /** the way to `target` round the furniture: the next waypoint is first */
  private route: Point[] = [];
  private replanIn = 0;
  private targetStation: StationRig | null = null;
  /** while auto-walking, turn the head toward where we're going (until the player looks around) */
  private steer = false;
  private lookAssist: { yaw: number; pitch: number; left: number } | null = null;
  private stuckFor = 0;
  private walkBlend = 0;
  private bobPhase = 0;
  private hover = 0;
  private fovBase = 68;
  private pose: Pose = 'idle';
  /** keystrokes owed by the background typing sound while working at a station */
  private typingDebt = 0;
  private wallBumpCooldown = 0;
  private keys = new Set<string>();
  private drag: { x: number; y: number; moved: number; touch: boolean } | null = null;
  private locked = false;
  private hands = new Viewmodel();
  private laptop = new LaptopModel();
  private rig = new PlayerRig();
  private bodyScene = new THREE.Scene();
  private bodyCam = new THREE.PerspectiveCamera(32, 0.8, 0.1, 30);
  private bodyRect: { x: number; y: number; w: number; h: number } | null = null;
  private implantKey = '';
  private marker: THREE.Mesh;
  /**
   * Everything solid right now. Rebuilt by `refreshColliders` from: the things that never move
   * (stations, coffee machine, the founder's clutter), the venue's furniture, the racks, the bots
   * standing at their posts, and the piles of work (whose footprints grow and shrink in place).
   */
  private colliders: Footprint[] = [];
  private fixedColliders: Footprint[] = [];

  private stations: StationRig[] = [];
  private lab!: LabProp;
  private bots: Record<BotKind, Slot[]> = { coder: [], tester: [], drone: [] };
  private racks: { prop: RackProp; grow: number; footprint: Footprint }[] = [];
  private countLabels!: Record<ProducerId, Label>;
  private vcProp: Prop;
  private coffee: CoffeeProp;
  private cat: Prop;
  private catTarget = new THREE.Vector3(4, 0, 3);
  private catHop = 0;
  private catCooldown = 0;
  private auraRing: THREE.Mesh;
  /** floor ring under the C-grade office's bad light */
  private bulbRing: THREE.Mesh;
  private bulbWalk = false;
  /** the yoga ball: kick it around by walking into it */
  private yoga: THREE.Mesh;
  private yogaVel = new THREE.Vector3();
  private yogaHop = 0;
  private playerVel = new THREE.Vector3();

  private hemi = new THREE.HemisphereLight(0xffffff, 0xb9a6ff, 1.5);
  private sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
  private venue: VenueScene | null = null;
  private city = city();
  private ground: THREE.Mesh;
  private dockSlab: THREE.Group;
  private dockStyle: string = '';
  private curtain = document.createElement('div');
  private piles = {
    desk: new WorkPile([0x69db7c, 0x51cf66, 0x8ce99a], -7.0, -1.2, 'apps'),
    inbox: new WorkPile([0x69db7c, 0x51cf66, 0x8ce99a], -6.3, -3.9, 'to test'),
    outbox: new WorkPile([0xffd43b, 0xfcc419, 0xffe066], -0.7, -3.9, 'tested'),
    dock: new WorkPile([0xffd43b, 0xfcc419, 0xffe066], 6.5, -2.4, 'to ship'),
  };
  private mountain = new AppMountain();

  private clouds: THREE.Group[] = [];
  private stars!: THREE.Points;
  private dyson!: THREE.Mesh;
  private orbital = new THREE.Group();
  private sky = new THREE.Color(SKY[0]);

  private particles: THREE.InstancedMesh;
  private pPos = new Float32Array(PARTICLES * 3);
  private pVel = new Float32Array(PARTICLES * 3);
  private pLife = new Float32Array(PARTICLES);
  private pNext = 0;
  private spawnDebt = 0;
  private appsSeen = 0;
  private cashFloatIn = 0;
  private dummy = new THREE.Object3D();

  // DOM bits the world owns (they need per-frame updates, so Angular stays out of it)
  private floaters = document.createElement('div');
  private bodyFrame = document.createElement('div');
  /** while the cheat console has the keyboard, the world ignores it */
  typing = false;
  /** the soft lock, when pointer lock is not available: where the cursor was last seen */
  private soft: { x: number; y: number; warping: boolean; hidAt: number } | null = null;
  private tauri?: Promise<{
    win: TauriWindow;
    LogicalPosition: new (x: number, y: number) => unknown;
  } | null>;
  /** set by the app while a modal is waiting for a key (rebinding) or is open: no walking behind it */
  suspended = false;
  /** the end-of-game parade: the camera is ours, the player's is not */
  private parade: {
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    group: THREE.Group;
    marchers: { prop: Prop; y: number; bob: number }[];
    herds: Herd[];
    /** how far everyone has walked so far */
    travel: number;
    /** x of the last marcher at the start: when it has crossed the frame, the parade is over */
    tail: number;
    speed: number;
    falls: THREE.Texture;
    mist: THREE.BufferGeometry;
    done: boolean;
  } | null = null;
  private paradeBurst = 0;
  /** which keys do what; the settings menu can change them */
  binds: Binds = { ...DEFAULT_BINDS };

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLElement,
    private game: Game,
    private sfx: Sfx,
    private hooks: WorldHooks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.info.autoReset = false;
    // if the GPU drops the context (tab switch, resize storm), let three restore it instead of going black
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('[vibe] WebGL context lost; waiting for it to come back');
    });
    canvas.addEventListener('webglcontextrestored', () =>
      console.warn('[vibe] WebGL context restored'),
    );
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    // variance shadow maps give soft-edged shadows instead of hard stencils
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    // three passes per frame (world, hands, body-cam), so clearing is done by hand
    this.renderer.autoClear = false;
    this.camera.rotation.order = 'YXZ';

    const sun = this.sun;
    sun.position.set(9, 20, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 4096);
    Object.assign(sun.shadow.camera, {
      left: -22,
      right: 22,
      top: 18,
      bottom: -18,
      near: 1,
      far: 60,
    });
    sun.shadow.bias = -0.0002;
    sun.shadow.normalBias = 0.02;
    sun.shadow.radius = 2;
    sun.shadow.blurSamples = 8;
    const founderClutter = clutter();
    this.scene.add(this.hemi, sun, sun.target, founderClutter);
    this.fixedColliders.push(...footprints(founderClutter));

    // the world outside the office: ground, a city, and somewhere for shipped apps to pile up
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1200, 1200),
      new THREE.MeshStandardMaterial({ color: 0x7bc96f, roughness: 1 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.dockSlab = new THREE.Group();
    this.mountain.group.position.y = -0.14;
    this.scene.add(this.ground, this.city, this.dockSlab, this.mountain.group);
    for (const pile of Object.values(this.piles)) this.scene.add(pile.group);
    this.hands.scene.add(this.laptop.group);

    this.buildSky();
    this.buildStations();
    this.buildLabels();
    this.buildOverlay();

    this.marker = new THREE.Mesh(
      new THREE.RingGeometry(0.25, 0.4, 20),
      new THREE.MeshBasicMaterial({ color: 0x1b1b2f, transparent: true, opacity: 0.5 }),
    );
    this.marker.rotation.x = -Math.PI / 2;
    this.marker.position.y = 0.03;
    this.marker.visible = false;
    this.scene.add(this.marker);

    this.auraRing = new THREE.Mesh(
      new THREE.RingGeometry(1.5, 1.7, 32),
      new THREE.MeshBasicMaterial({ color: 0x4dd8ff, transparent: true, opacity: 0.6 }),
    );
    this.auraRing.rotation.x = -Math.PI / 2;
    this.auraRing.position.y = 0.04;
    this.scene.add(this.auraRing);

    this.bulbRing = new THREE.Mesh(
      new THREE.RingGeometry(0.62, 0.82, 28),
      new THREE.MeshBasicMaterial({ color: 0xffd43b, transparent: true, opacity: 0.8 }),
    );
    this.bulbRing.rotation.x = -Math.PI / 2;
    this.bulbRing.position.set(BULB_SPOT.x, 0.02, BULB_SPOT.z);
    this.scene.add(this.bulbRing);

    this.yoga = new THREE.Mesh(
      new THREE.IcosahedronGeometry(YOGA_R, 2),
      new THREE.MeshStandardMaterial({ color: 0xff8fab, roughness: 0.6, flatShading: true }),
    );
    this.yoga.castShadow = true;
    this.yoga.position.set(13.5, YOGA_R, 2.5);
    this.scene.add(this.yoga);

    this.vcProp = investor();
    this.vcProp.group.visible = false;
    this.scene.add(this.vcProp.group);

    this.coffee = coffeeMachine();
    this.coffee.group.position.set(COFFEE_SPOT.x, 0, COFFEE_SPOT.z);
    this.coffee.group.rotation.y = 0.9;
    this.scene.add(this.coffee.group);
    this.fixedColliders.push(...footprints(this.coffee.group));

    this.cat = roombaCat();
    this.cat.group.position.set(6, 0, 4);
    this.scene.add(this.cat.group);

    this.particles = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.34, 0.34, 0.1),
      new THREE.MeshBasicMaterial(),
      PARTICLES,
    );
    this.particles.frustumCulled = false;
    for (let i = 0; i < PARTICLES; i++) {
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
      this.particles.setColorAt(i, new THREE.Color(0xffffff));
    }
    this.scene.add(this.particles);

    // the body-cam: the same rig that used to walk around, now on a little turntable
    this.bodyScene.add(new THREE.HemisphereLight(0xffffff, 0x8a7cff, 1.8));
    const fill = new THREE.DirectionalLight(0xffffff, 1.8);
    fill.position.set(2, 4, 5);
    this.bodyScene.add(fill, this.rig.root);
    this.bodyCam.position.set(0, 1.9, 7.4);
    this.bodyCam.lookAt(0, 1.45, 0);

    this.lab.setTier(game.tier);
    this.setVenue(game.venue);
    this.sky.setHex(SKY[Math.min(game.tier, SKY.length - 1)]);
    this.appsSeen = game.apps;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement!);
    this.resize();
    this.bindInput();
  }

  // ---------------------------------------------------------------- construction

  private buildSky() {
    // clouds all the way around, above and below the island
    for (let i = 0; i < 18; i++) {
      const c = cloud();
      c.userData['angle'] = (i / 18) * Math.PI * 2 + Math.random() * 0.25;
      c.userData['radius'] = 60 + Math.random() * 60;
      c.userData['height'] = Math.random();
      c.scale.setScalar(2 + Math.random() * 2.5);
      this.clouds.push(c);
      this.scene.add(c);
    }
    const geo = new THREE.BufferGeometry();
    const pts = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(220 + Math.random() * 60);
      pts.set([v.x, v.y, v.z], i * 3);
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pts, 3));
    this.stars = new THREE.Points(
      geo,
      new THREE.PointsMaterial({
        color: 0xffffff,
        size: 2.2,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0,
      }),
    );
    this.scene.add(this.stars);

    const sun = new THREE.Mesh(
      new THREE.IcosahedronGeometry(9, 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066 }),
    );
    sun.position.set(-46, 34, -90);
    this.scene.add(sun);
    this.dyson = new THREE.Mesh(
      new THREE.IcosahedronGeometry(12.5, 1),
      new THREE.MeshBasicMaterial({ color: 0x4dd8ff, wireframe: true }),
    );
    this.dyson.position.copy(sun.position);
    this.dyson.visible = false;
    this.scene.add(this.dyson);

    // a ring of server satellites orbiting the whole office
    const ring = torus(40, 0.14, new THREE.MeshBasicMaterial({ color: 0xb197fc }));
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    this.orbital.add(ring);
    for (let i = 0; i < 20; i++) {
      const a = (i / 20) * Math.PI * 2;
      const sat = new THREE.Group();
      sat.add(
        box(1.6, 1, 1, mat(0x343a55)),
        box(3.4, 0.06, 0.8, glow(0x4dd8ff, 0.8)),
        ball(0.16, glow(0x69db7c, 2), 0, 0.55, 0, 0),
      );
      sat.traverse((o) => (o.castShadow = false));
      sat.position.set(Math.cos(a) * 40, 0, Math.sin(a) * 40);
      sat.rotation.y = -a;
      this.orbital.add(sat);
    }
    this.orbital.position.set(0, 9, -2);
    this.orbital.rotation.z = 0.24;
    this.orbital.visible = false;
    this.scene.add(this.orbital);
  }

  private buildStations() {
    const makers: Record<FixedStationId, () => Prop> = {
      code: codeDesk,
      test: testBench,
      lab: modelLab,
      ship: shipPad,
    };
    const footprints: Record<FixedStationId, [number, number, number]> = {
      // half-width, depth behind, depth in front
      code: [1.75, 0.9, 0.85],
      test: [1.75, 0.9, 0.85],
      lab: [1.6, 1.6, 1.6],
      ship: [2.0, 2.0, 2.2],
    };
    for (const def of STATIONS) {
      const prop = makers[def.id]();
      prop.group.position.set(def.x, 0, def.z);
      this.scene.add(prop.group);
      if (def.id === 'lab') this.lab = prop as LabProp;
      const [hw, back, front] = footprints[def.id];
      // a station's footprint is tuned by hand: it decides how close you stand to work at it
      this.fixedColliders.push(rect(def.x, def.z + (front - back) / 2, hw, (front + back) / 2));

      const sign = label(def.label, SIGN_COLORS[def.id], '#1b1b2f', 1.15);
      sign.sprite.position.set(def.x, def.id === 'ship' ? 5.0 : 4.3, def.z);
      this.scene.add(sign.sprite);

      const spot = new THREE.Vector3(def.x, 0, def.z + def.spot);
      const ringMat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.7,
      });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.62, 0.82, 28), ringMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.set(spot.x, 0.02, spot.z);
      this.scene.add(ring);

      const hit = new THREE.Mesh(
        new THREE.BoxGeometry(4, 4.5, 3.6),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.set(def.x, 2.2, def.z + 0.4);
      this.scene.add(hit);

      const rigEntry: StationRig = { def, prop, spot, ring, ringMat, sign, hit };
      if (def.id !== 'lab') {
        rigEntry.fire = fire();
        rigEntry.fire.group.position.set(def.x, 0, def.z);
        rigEntry.fire.group.visible = false;
        this.scene.add(rigEntry.fire.group);
      }
      this.stations.push(rigEntry);
    }
  }

  private buildLabels() {
    const make = (x: number, y: number, z: number, color: string) => {
      const l = label('', color, '#1b1b2f', 0.75);
      l.sprite.position.set(x, y, z);
      l.sprite.visible = false;
      this.scene.add(l.sprite);
      return l;
    };
    this.countLabels = {
      coder: make(-15, 2.7, -3.6, '#63e6be'),
      tester: make(-7.2, 2.7, -7.2, '#ffc078'),
      drone: make(10, 6.4, -3, '#fcc2d7'),
      rack: make(-10.5, 3.4, -10.2, '#d0bfff'),
    };
  }

  private buildOverlay() {
    const vision = document.createElement('div');
    vision.className = 'vision';
    this.bodyFrame.className = 'bodycam';
    this.bodyFrame.innerHTML = '<span>BODY CAM</span>';
    this.floaters.className = 'floaters';
    this.curtain.className = 'curtain';
    this.overlay.append(vision, this.bodyFrame, this.floaters, this.curtain);
  }

  /** Swap the building around the stations (and the light, and the view) for another one. */
  private setVenue(level: number) {
    // a new HQ hires its own staff, in its own colours: forget the old ones
    for (const kind of ['coder', 'tester', 'drone'] as BotKind[]) {
      for (const slot of this.bots[kind]) {
        this.scene.remove(slot.prop.group);
        disposeTree(slot.prop.group);
      }
      this.bots[kind] = [];
    }
    if (this.venue) {
      this.scene.remove(this.venue.group);
      disposeTree(this.venue.group);
    }
    const v = (this.venue = buildVenue(level));
    this.scene.add(v.group);
    this.refreshColliders();
    this.hemi.intensity = v.light.hemi;
    this.hemi.color.setHex(v.light.sky);
    this.hemi.groundColor.setHex(v.light.ground);
    this.sun.intensity = v.light.sun;
    this.sun.color.setHex(v.light.sunColor);
    this.sun.position.set(...v.light.from);
    this.sun.castShadow = v.light.shadows;
    this.sun.target.position.set(0, 0, -2);
    this.sun.target.updateMatrixWorld();
    this.ground.position.y = -v.elevation - 0.3;
    (this.ground.material as THREE.MeshStandardMaterial).color.setHex(v.outside);
    this.city.position.y = -v.elevation - 0.3;
    // the deck outside depends on how high up you are
    if ((v.dock || '') !== this.dockStyle) {
      this.scene.remove(this.dockSlab);
      disposeTree(this.dockSlab);
      this.dockStyle = v.dock || '';
      this.dockSlab = v.dock ? loadingDock(v.dock) : new THREE.Group();
      this.scene.add(this.dockSlab);
    }
    for (const c of this.clouds) {
      c.position.y = v.clouds[0] + (v.clouds[1] - v.clouds[0]) * (c.userData['height'] as number);
    }
  }

  private refreshColliders() {
    this.colliders = [
      ...this.fixedColliders,
      ...(this.venue?.colliders ?? []),
      ...Object.values(this.piles).map((p) => p.footprint),
      ...this.racks.map((r) => r.footprint),
      ...[...this.bots.coder, ...this.bots.tester].flatMap((b) => b.footprint ?? []),
    ];
  }

  /** Moving day: fade to black, swap the scenery, walk in the front door of the new place. */
  private moveTo(level: number) {
    const v = VENUES[level];
    this.curtain.innerHTML = '';
    const small = document.createElement('small');
    small.textContent = `Welcome to ${v.name}`;
    this.curtain.append('📦 MOVING DAY', small);
    this.curtain.classList.remove('on');
    void this.curtain.offsetWidth;
    this.curtain.classList.add('on');
    setTimeout(() => {
      this.setVenue(level);
      this.pos.set(0, 0, 5);
      this.yaw = 0;
      this.pitch = 0;
      this.target = null;
      this.burstAhead(60);
    }, 600);
  }

  private botHome(kind: BotKind, i: number, out: THREE.Vector3) {
    // monkeys line the wall beside the code desk; gremlins flank the test bench
    if (kind === 'coder') out.set(-15.8 + (i % 2) * 1.5, 0, -7.4 + Math.floor(i / 2) * 1.45);
    else if (kind === 'tester') {
      const side = i % 2 ? 1 : -1;
      const n = Math.floor(i / 2);
      out.set(-3.5 + side * (3.1 + (n % 2) * 1.2), 0, -7.9 + Math.floor(n / 2) * 1.2);
    } else {
      const a = (i / MAX_BOTS_SHOWN) * Math.PI * 2 + this.t * 0.45;
      const r = 2.1 + (i % 2) * 0.8;
      out.set(
        10 + Math.cos(a) * r,
        3.9 + (i % 3) * 0.4 + Math.sin(this.t * 2 + i) * 0.12,
        -3 + Math.sin(a) * r,
      );
    }
    return out;
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const on = <K extends keyof DocumentEventMap>(
      type: K,
      fn: (e: DocumentEventMap[K]) => void,
      target: EventTarget = window,
    ) => {
      target.addEventListener(type, fn as EventListener);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
    };
    on('keydown', (e) => {
      // typing into the cheat console is not walking
      if (this.typing || this.suspended || (e.target as HTMLElement | null)?.tagName === 'INPUT')
        return;
      const b = this.binds;
      // while an answer is up for judgement, left/right are thumbs down/up, not turning
      if (this.game.card) {
        const down = e.code === 'ArrowLeft' || e.code === b.left;
        const up = e.code === 'ArrowRight' || e.code === b.right;
        if (down || up) {
          e.preventDefault();
          if (!e.repeat) this.judge(up);
          return;
        }
      }
      const arrows = e.code.startsWith('Arrow');
      if (arrows || [b.forward, b.back, b.left, b.right].includes(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      } else if (e.code === b.mash) {
        e.preventDefault();
        if (!e.repeat) this.tap();
      } else if (e.code === b.mouseLook && !e.repeat) {
        this.toggleMouseLook();
      } else if (e.code.startsWith('Digit')) {
        const st = STATIONS[Number(e.code.slice(5)) - 1];
        if (st) this.goTo(st.id);
      }
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => {
      this.keys.clear();
      // the window lost focus: the OS cursor must come back
      if (this.soft) this.releaseMouse();
    });
    // a soft lock lets go on Esc (keyup, so the app's own Esc handling still sees it as locked)
    on('keyup', (e) => {
      if (e.code === 'Escape' && this.soft) this.releaseMouse();
    });
    on(
      'pointerlockchange',
      () => {
        this.locked = document.pointerLockElement === this.canvas;
        this.overlay.dataset['locked'] = String(this.locked);
        if (this.locked) this.hooks.onLocked();
        this.hooks.onRefresh();
      },
      document,
    );

    on(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        if (this.locked) {
          // a click while looking around uses whatever is in the centre of the view
          this.clickAt(0, 0);
          return;
        }
        if (e.pointerType === 'mouse') {
          // a mouse click into the world grabs the mouse: look around, WASD to walk, Esc to let go
          this.grabMouse();
          return;
        }
        this.drag = { x: e.clientX, y: e.clientY, moved: 0, touch: true };
        this.canvas.setPointerCapture(e.pointerId);
      },
      this.canvas,
    );
    on(
      'pointermove',
      (e) => {
        if (this.soft) {
          this.softMove(e);
        } else if (this.locked) {
          this.look(-e.movementX * LOCKED_LOOK, -e.movementY * LOCKED_LOOK);
        } else if (this.drag) {
          const dx = e.clientX - this.drag.x;
          const dy = e.clientY - this.drag.y;
          this.drag.x = e.clientX;
          this.drag.y = e.clientY;
          this.drag.moved += Math.abs(dx) + Math.abs(dy);
          // a mouse turns your head; a finger grabs the world and drags it
          const dir = this.drag.touch ? 1 : -1;
          if (this.drag.moved > 6) this.look(dir * dx * DRAG_LOOK, dir * dy * DRAG_LOOK);
        }
      },
      this.canvas,
    );
    on(
      'pointerup',
      (e) => {
        const drag = this.drag;
        this.drag = null;
        if (!drag || drag.moved > 6) return;
        const r = this.canvas.getBoundingClientRect();
        this.clickAt(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        );
      },
      this.canvas,
    );
    on('pointercancel', () => (this.drag = null), this.canvas);
  }

  /** The player moved their own head: stop steering it for them. */
  private look(dYaw: number, dPitch: number) {
    this.yaw = wrapAngle(this.yaw + dYaw);
    this.pitch = clamp(this.pitch + dPitch, -MAX_PITCH, MAX_PITCH);
    this.steer = false;
    this.lookAssist = null;
  }

  /** A click at normalized screen coords: stations are walked to (or mashed), floor is walked on. */
  private clickAt(nx: number, ny: number) {
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const hits = this.raycaster.intersectObjects(this.stations.map((s) => s.hit));
    if (hits.length) {
      const st = this.stations.find((s) => s.hit === hits[0].object)!;
      if (this.game.station === st.def.id) this.tap();
      else this.goTo(st.def.id);
      return;
    }
    if (this.game.station && this.locked) {
      this.tap();
      return;
    }
    const ground = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ground)) {
      if (ground.distanceTo(this.pos) > 60) return;
      ground.x = clamp(ground.x, -BOUNDS.x, BOUNDS.x);
      ground.z = clamp(ground.z, BOUNDS.zMin, BOUNDS.zMax);
      this.walkTo(ground, null);
    }
  }

  private walkTo(point: THREE.Vector3, station: StationRig | null) {
    const route = findPath(this.pos, point, this.colliders, PLAYER_RADIUS, WALKABLE);
    if (!route) return;
    this.route = route;
    // a click on a desk ends up beside the desk
    const end = route[route.length - 1];
    this.target = point.set(end.x, 0, end.z);
    this.targetStation = station;
    this.steer = true;
    this.lookAssist = null;
    this.stuckFor = 0;
    this.replanIn = 0.5;
  }

  /** Auto-walk to a station (HUD chips, number keys and clicks use this). */
  goTo(id: StationId) {
    if (id === 'bulb') {
      this.walkTo(new THREE.Vector3(BULB_SPOT.x, 0, BULB_SPOT.z), null);
      this.bulbWalk = true;
      return;
    }
    const st = this.stations.find((s) => s.def.id === id)!;
    this.walkTo(st.spot.clone(), st);
  }

  // ---------------------------------------------------------------- the credits parade

  /**
   * Somewhere green, far from the office: a meadow by a waterfall. Everyone you ever hired
   * walks past the camera once, in ranks, you at the back. Returns how long the walk takes.
   */
  startParade(): number {
    if (this.parade) return 0;
    this.releaseMouse();
    this.target = null;
    this.keys.clear();
    this.game.station = null;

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

    // the parade: everyone you own, five abreast, in the order you hired them. The head-count is
    // exact: each kind is one instanced herd, so a thousand monkeys cost the same draw calls as one.
    const group = new THREE.Group();
    const marchers: { prop: Prop; y: number; bob: number }[] = [];
    const herds: Herd[] = [];
    const counts = this.game.counts;
    const roster: [(p: BotPalette) => Prop, BotKind, number, number, number][] = [
      [coderBot, 'coder', Math.floor(counts.coder), 0, 1.28],
      [testerBot, 'tester', Math.floor(counts.tester), 0, 1.0],
      [droneBot, 'drone', Math.floor(counts.drone), 3, 0.3],
    ];
    let rank = 0;
    const RANK = 1.5;
    let x = -14;
    for (const [make, kind, n, y, hatY] of roster) {
      if (n <= 0) continue;
      const herd = this.buildHerd(make, kind, n, y, hatY, x, rank);
      group.add(herd.root);
      herds.push(herd);
      x -= Math.floor(n / 5) * RANK + 4;
      rank += Math.ceil(n / 5) + 1;
    }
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
    if (this.game.stats.investors > 0) {
      place(investor, 0);
      x -= 3;
    }
    const you = new PlayerRig();
    you.setImplants(this.game.implants);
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
    // confetti lives wherever the camera is
    scene.add(this.particles);
    const camera = new THREE.PerspectiveCamera(60, this.camera.aspect, 0.1, 500);
    camera.position.set(0, 2.4, 11);
    camera.lookAt(0, 1.6, -4);

    // everyone passes the camera once; pace the walk so it lasts about half a minute
    const length = 14 - x;
    const speed = clamp(length / 34, 2.2, 7);
    this.parade = {
      scene,
      camera,
      group,
      marchers,
      herds,
      travel: 0,
      tail: x,
      speed,
      falls: foamTex,
      mist: mistGeo,
      done: false,
    };
    return (length + 14) / speed;
  }

  /** true once the last marcher has walked out of frame */
  get paradeDone() {
    return !!this.parade?.done;
  }

  stopParade() {
    if (!this.parade) return;
    this.scene.add(this.particles);
    disposeTree(this.parade.scene);
    this.parade = null;
  }

  /**
   * One kind of bot, n of them, as instanced meshes. The prototype prop is built once in the
   * default colours; each part becomes an InstancedMesh whose instance colours follow the HQ
   * palette of its rank, so the ranks still come out as a rainbow.
   */
  private buildHerd(
    make: (p: BotPalette) => Prop,
    kind: BotKind,
    n: number,
    y: number,
    hatY: number,
    x0: number,
    rank0: number,
  ): Herd {
    const HATS = [0xff6b6b, 0xffd43b, 0x4dabf7, 0xcc5de8, 0x51cf66];
    const root = new THREE.Group();
    const proto = make(BOT_PALETTES[2]);
    proto.group.updateMatrixWorld(true);
    const slots = BOT_PALETTES[2][kind] as number[];
    const lookOf = (i: number) => BOT_PALETTES[(rank0 + Math.floor(i / 5)) % BOT_PALETTES.length];
    const parts: Herd['parts'] = [];
    const color = new THREE.Color();
    proto.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const src = m.material as THREE.MeshStandardMaterial;
      const base = src.color ? src.color.getHex() : 0xffffff;
      const slot = slots.indexOf(base);
      const mat = src.clone();
      if (mat.color) mat.color.setHex(0xffffff);
      const mesh = new THREE.InstancedMesh(m.geometry, mat, n);
      mesh.castShadow = false;
      mesh.frustumCulled = false;
      for (let i = 0; i < n; i++) {
        mesh.setColorAt(i, color.setHex(slot >= 0 ? (lookOf(i)[kind] as number[])[slot] : base));
      }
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
      who.forEach((i, k) => mesh.setColorAt(k, color.setHex(HATS[(i + rank0) % HATS.length])));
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
    const herd: Herd = { root, parts, hats, n, x0, y, scale, bob };
    this.marchHerd(herd, 0, 0);
    return herd;
  }

  private readonly herdMatrix = new THREE.Matrix4();
  private readonly herdBase = new THREE.Matrix4();
  private readonly herdPos = new THREE.Vector3();
  private readonly herdScale = new THREE.Vector3();
  private readonly herdQuat = new THREE.Quaternion();
  private readonly herdEuler = new THREE.Euler();

  /** Places every instance of a herd for this frame: ranks of five, a bob or a hop, a little sway. */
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
      const col = i % 5;
      const row = Math.floor(i / 5);
      const x = h.x0 - row * 1.5 + travel;
      const y =
        h.y > 0
          ? h.y + (col % 2) * 0.6 + Math.sin(t * 2 + h.bob[i]) * 0.25
          : Math.abs(Math.sin(t * 5 + h.bob[i])) * 0.05;
      p.set(x, y, (col - 2) * 1.1);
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

  private updateParade(dt: number) {
    const p = this.parade!;
    p.travel += p.speed * dt;
    for (const h of p.herds) this.marchHerd(h, p.travel, this.t);
    for (const m of p.marchers) {
      const g = m.prop.group;
      g.position.x += p.speed * dt;
      if (m.y > 0) g.position.y = m.y + Math.sin(this.t * 2 + m.bob) * 0.25;
      m.prop.update(dt, this.t, 1);
    }
    p.done = p.tail + p.travel > 16;
    p.falls.offset.y += dt * 0.9;
    const pos = p.mist.attributes['position'] as THREE.BufferAttribute;
    for (let k = 0; k < pos.count; k++) {
      let y = pos.getY(k) + dt * (0.8 + (k % 4) * 0.3);
      if (y > 7) y = 0;
      pos.setY(k, y);
    }
    pos.needsUpdate = true;
    this.paradeBurst -= dt;
    if (this.paradeBurst <= 0) {
      this.paradeBurst = 0.5;
      this.burst(-6 + Math.random() * 12, 4 + Math.random() * 2, 1 + Math.random() * 3, 12);
    }
  }

  /** Thumbs up or down on the model's answer (TRAIN mini-game). */
  judge(good: boolean) {
    const correct = this.game.judge(good);
    if (correct === null) return;
    if (correct) {
      this.sfx.fixed();
      this.hands.mash();
    } else {
      this.sfx.nope();
    }
  }

  /** One mash of the keyboard. (Training runs are bought in the shop or the TRAIN panel, never by mashing.) */
  tap() {
    if (this.game.tap()) {
      this.hands.mash();
      this.rig.squash();
      this.sfx.clack();
    }
  }

  get mouseLook() {
    return this.locked;
  }

  /** Classic FPS mouse-look. Esc gives the cursor back; opening the shop does too. */
  toggleMouseLook() {
    if (this.locked) this.releaseMouse();
    else this.grabMouse();
  }

  grabMouse() {
    if (this.locked) return;
    if (SOFT_LOCK) {
      this.softGrab();
      return;
    }
    // Chrome refuses a re-lock for a moment after Esc; that is fine, just not worth an error
    try {
      const result = this.canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => {});
    } catch {}
  }

  releaseMouse() {
    if (this.soft) {
      this.soft = null;
      this.locked = false;
      document.body.classList.remove('softlock');
      this.overlay.dataset['locked'] = 'false';
      void this.tauriWindow().then((t) => {
        void t?.win.setCursorGrab(false);
        void t?.win.setCursorVisible(true);
      });
      this.hooks.onRefresh();
      return;
    }
    if (this.locked) document.exitPointerLock();
  }

  /** The Tauri window handle, loaded on first use; null outside Tauri. */
  private tauriWindow() {
    this.tauri ??= (async () => {
      if (!('__TAURI_INTERNALS__' in window)) return null;
      try {
        const mod = await import('@tauri-apps/api/window');
        return {
          win: mod.getCurrentWindow() as unknown as TauriWindow,
          LogicalPosition: mod.LogicalPosition,
        };
      } catch {
        return null;
      }
    })();
    return this.tauri;
  }

  private softGrab() {
    const r = this.canvas.getBoundingClientRect();
    this.soft = { x: r.left + r.width / 2, y: r.top + r.height / 2, warping: false, hidAt: 0 };
    this.locked = true;
    document.body.classList.add('softlock');
    this.overlay.dataset['locked'] = 'true';
    void this.tauriWindow().then((t) => {
      void t?.win.setCursorVisible(false);
      void t?.win.setCursorGrab(true);
    });
    this.hooks.onLocked();
    this.hooks.onRefresh();
  }

  /** Mouse-look without pointer lock: deltas from the browser when it gives them, else from position. */
  private softMove(e: PointerEvent) {
    const s = this.soft!;
    let dx = e.movementX;
    let dy = e.movementY;
    if (!dx && !dy && !s.warping) {
      dx = e.clientX - s.x;
      dy = e.clientY - s.y;
    }
    s.x = e.clientX;
    s.y = e.clientY;
    if (dx || dy) this.look(-dx * LOCKED_LOOK, -dy * LOCKED_LOOK);
    // the webview may bring the OS cursor back as it sets its own; hide it again now and then
    const now = performance.now();
    if (now - s.hidAt > 1000) {
      s.hidAt = now;
      void this.tauriWindow().then((t) => void t?.win.setCursorVisible(false));
    }
    // keep the invisible cursor away from the window edges, or the deltas stop
    const r = this.canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (
      !s.warping &&
      (Math.abs(e.clientX - cx) > r.width / 4 || Math.abs(e.clientY - cy) > r.height / 4)
    ) {
      s.warping = true;
      void this.tauriWindow().then(async (t) => {
        if (t) {
          try {
            await t.win.setCursorPosition(new t.LogicalPosition(cx, cy));
          } catch {}
        }
        if (this.soft) {
          this.soft.x = cx;
          this.soft.y = cy;
          this.soft.warping = false;
        }
      });
    }
  }

  // ---------------------------------------------------------------- loop

  /** frames per second and what each one costs the GPU, refreshed once a second (shown in Settings) */
  readonly perf = { fps: 0, calls: 0, triangles: 0 };
  private perfFrames = 0;
  private perfSince = 0;

  start() {
    this.last = performance.now();
    this.perfSince = this.last;
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      let dt = (now - this.last) / 1000;
      this.last = now;
      this.perfFrames++;
      // three resets its counters per render pass, and the body-cam pass runs last: count a whole frame ourselves
      const info = this.renderer.info;
      if (now - this.perfSince >= 1000) {
        this.perf.fps = Math.round((this.perfFrames * 1000) / (now - this.perfSince));
        this.perf.calls = info.render.calls;
        this.perf.triangles = info.render.triangles;
        this.perfFrames = 0;
        this.perfSince = now;
      }
      info.reset();
      if (dt > 0.25) {
        // the tab was in the background: let the bots catch up quietly
        this.fastForward(Math.min(dt, 2 * 3600));
        dt = 0.016;
      }
      // one bad frame must never take the whole game down with it
      try {
        this.update(dt);
        this.render();
      } catch (err) {
        if (now - this.lastFrameError > 2000) {
          this.lastFrameError = now;
          console.error('[vibe] frame failed', err);
        }
      }
    };
    this.raf = requestAnimationFrame(frame);
  }

  private render() {
    const r = this.renderer;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    r.setScissorTest(false);
    r.setViewport(0, 0, w, h);
    if (this.parade) {
      // the credits happen somewhere else entirely
      this.parade.camera.aspect = this.camera.aspect;
      this.parade.camera.updateProjectionMatrix();
      r.setClearColor(0xa9d6f5);
      r.clear();
      r.render(this.parade.scene, this.parade.camera);
      return;
    }
    r.setClearColor(this.sky);
    r.clear();
    r.render(this.scene, this.camera);
    // hands go on top of everything, so they get a fresh depth buffer
    r.clearDepth();
    r.render(this.hands.scene, this.hands.camera);

    const b = this.bodyRect;
    if (b) {
      r.setScissorTest(true);
      r.setScissor(b.x, b.y, b.w, b.h);
      r.setViewport(b.x, b.y, b.w, b.h);
      r.setClearColor(0x2b2f4a);
      r.clear();
      r.render(this.bodyScene, this.bodyCam);
      r.setScissorTest(false);
    }
  }

  /** Runs the economy without rendering (background tab, or time away between sessions). */
  fastForward(seconds: number) {
    const before = this.game.cash;
    for (let left = seconds; left > 0; left -= 0.5) this.game.tick(Math.min(0.5, left), true);
    for (const e of this.game.events) {
      if (e.kind === 'tier') this.lab.setTier(e.tier);
      if (e.kind === 'venue') this.setVenue(e.level);
      if (e.kind === 'tier' || e.kind === 'achievement' || e.kind === 'win') this.hooks.onEvent(e);
    }
    this.game.events.length = 0;
    this.appsSeen = this.game.apps;
    if (seconds > 20 && this.game.cash > before) {
      this.hooks.onEvent({
        kind: 'toast',
        text: `💤 While you were away the bots made ${money(this.game.cash - before)}.`,
        tone: 'good',
      });
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    for (const d of this.disposers) d();
    if (this.soft) this.releaseMouse();
    else if (this.locked) document.exitPointerLock();
    this.renderer.dispose();
  }

  private resize() {
    const el = this.canvas.parentElement!;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    // tall screens get a wider lens so you can still see what is next to you
    // keep the same horizontal field of view whatever shape the window is (roomy, like an FPS)
    const vertical =
      2 *
      THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(H_FOV / 2)) / (w / h)));
    this.fovBase = clamp(vertical, 62, 96);
    this.camera.updateProjectionMatrix();
    this.measureBodyCam();
  }

  private measureBodyCam() {
    const frame = this.bodyFrame.getBoundingClientRect();
    const canvas = this.canvas.getBoundingClientRect();
    this.bodyRect =
      frame.width < 20
        ? null
        : {
            x: frame.left - canvas.left,
            y: canvas.bottom - frame.bottom,
            w: frame.width,
            h: frame.height,
          };
    if (this.bodyRect) {
      this.bodyCam.aspect = frame.width / frame.height;
      this.bodyCam.updateProjectionMatrix();
    }
  }

  private update(dt: number) {
    const g = this.game;
    this.t += dt;
    this.pose = this.parade ? 'idle' : this.updatePlayer(dt);
    if (this.parade) this.updateParade(dt);
    g.tick(dt);
    this.handleEvents();

    const key = Object.values(g.implants).join();
    if (key !== this.implantKey) {
      if (this.implantKey) this.burstAhead(30);
      this.implantKey = key;
      this.rig.setImplants(g.implants);
      this.hands.setFingers(g.implants.fingers);
      this.overlay.dataset['eyes'] = String(g.implants.eyes);
    }
    const buzz = g.caffeineShakes ? 1 : 0;
    this.overlay.dataset['caffeine'] = String(buzz);
    this.hands.update(dt, this.pose, this.camera.aspect, buzz);
    // the hands clack away on their own while you stand at a station; mashing adds louder ones
    if (this.pose === 'work' && g.station && g.station !== 'lab') {
      const perSecond = (5 + g.implants.fingers * 1.5 + g.laptopTier) * (g.caffeine > 0 ? 1.6 : 1);
      this.typingDebt += dt * perSecond;
      // bursts of a few keys with little pauses, like a real typist rather than a metronome
      while (this.typingDebt >= 1) {
        this.typingDebt -= 1 + Math.random() * 0.8;
        this.sfx.clack(0.3);
      }
    } else {
      this.typingDebt = 0;
    }
    this.rig.update(dt, this.pose, buzz);
    this.rig.root.rotation.y = Math.sin(this.t * 0.6) * 0.7;

    this.venue?.update(dt, this.t);
    this.venue?.setFlicker?.(g.bulbFlickering);
    this.bulbRing.visible = g.bulbFlickering;
    this.bulbRing.scale.setScalar(g.station === 'bulb' ? 1 : 1 + Math.sin(this.t * 6) * 0.12);
    this.piles.desk.set(g.desk, dt);
    this.piles.inbox.set(g.inbox, dt);
    this.piles.outbox.set(g.outbox, dt);
    this.piles.dock.set(g.dock, dt);
    this.mountain.set(g.apps, g.shipAvg, dt);
    this.laptop.set(g.laptopTier, g.laptop.code, g.laptop.builds, g.laptopCap, g.hauling);
    this.laptop.update(dt, this.pose, this.t);

    this.updateStations(dt);
    this.updateBots(dt);
    this.updateSideThings(dt);
    this.updateSky(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);

    this.refreshIn -= dt;
    if (this.refreshIn <= 0) {
      this.refreshIn = 0.12;
      this.measureBodyCam();
      this.hooks.onRefresh();
    }
  }

  private updatePlayer(dt: number): Pose {
    const g = this.game;
    const speed = BASE_WALK_SPEED * g.walkMult;
    const k = this.keys;
    const fwd =
      (k.has(this.binds.forward) || k.has('ArrowUp') ? 1 : 0) -
      (k.has(this.binds.back) || k.has('ArrowDown') ? 1 : 0);
    // while judging, left/right are thumbs down/up; walk forward or back to leave the lab
    const strafe = g.card
      ? 0
      : (k.has(this.binds.right) ? 1 : 0) - (k.has(this.binds.left) ? 1 : 0);
    const turn = g.card ? 0 : (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    if (turn) this.look(turn * TURN_SPEED * dt, 0);

    const before = this.pos.clone();
    let moving = false;
    if (fwd || strafe) {
      // forward is where the head points; strafing is at right angles to that
      const sin = Math.sin(this.yaw);
      const cos = Math.cos(this.yaw);
      let mx = -sin * fwd + cos * strafe;
      let mz = -cos * fwd - sin * strafe;
      const len = Math.hypot(mx, mz);
      mx /= len;
      mz /= len;
      this.pos.x += mx * speed * dt;
      this.pos.z += mz * speed * dt;
      this.target = null;
      this.targetStation = null;
      this.lookAssist = null;
      moving = true;
    } else if (this.target) {
      // the piles grow and new hires appear while you walk: check the route still works
      this.replanIn -= dt;
      if (this.replanIn <= 0) {
        this.replanIn = 0.5;
        const route = findPath(this.pos, this.target, this.colliders, PLAYER_RADIUS, WALKABLE);
        if (route) this.route = route;
      }
      const next = this.route[0] ?? this.target;
      const dx = next.x - this.pos.x;
      const dz = next.z - this.pos.z;
      const len = Math.hypot(dx, dz);
      if (len <= speed * dt) {
        this.pos.x = next.x;
        this.pos.z = next.z;
        this.route.shift();
        if (!this.route.length) this.arrive();
        else moving = true;
      } else {
        this.pos.x += (dx / len) * speed * dt;
        this.pos.z += (dz / len) * speed * dt;
        moving = true;
        if (this.steer && len > 0.6) {
          this.yaw = wrapAngle(
            this.yaw + wrapAngle(Math.atan2(-dx, -dz) - this.yaw) * (1 - Math.exp(-7 * dt)),
          );
          this.pitch = damp(this.pitch, -0.05, 4, dt);
        }
      }
    }
    this.collide();
    // only the doorway on the shipping side leads anywhere; walls and windows are just walls
    const outside = this.pos.x > BOUNDS.x && this.pos.z > -7.5 && this.pos.z < 3.5;
    this.pos.x = clamp(this.pos.x, -BOUNDS.x, BOUNDS.x);
    this.pos.z = clamp(this.pos.z, BOUNDS.zMin, BOUNDS.zMax);
    // walking into the edge of the world gets a gentle reminder of why you cannot leave
    this.wallBumpCooldown -= dt;
    if (outside && (fwd || strafe) && this.wallBumpCooldown <= 0) {
      this.wallBumpCooldown = 9;
      this.hudFloater(WALL_LINES[Math.floor(Math.random() * WALL_LINES.length)], 'note');
    }
    const moved = before.distanceTo(this.pos);
    this.playerVel.subVectors(this.pos, before).divideScalar(Math.max(dt, 1e-3));
    g.walked(moved);
    this.bobPhase += moved * 1.9;
    this.walkBlend = damp(this.walkBlend, moving ? 1 : 0, 10, dt);

    // walking into a desk forever is not a plan
    if (this.target && moved < speed * dt * 0.25) {
      this.stuckFor += dt;
      if (this.stuckFor > 0.7) this.target = null;
    } else this.stuckFor = 0;

    this.marker.visible = !!this.target && !this.targetStation;
    if (this.target) {
      this.marker.position.set(this.target.x, 0.03, this.target.z);
      this.marker.scale.setScalar(1 + Math.sin(this.t * 10) * 0.15);
    }

    let at: StationRig | null = null;
    if (!moving) at = this.stations.find((s) => s.spot.distanceTo(this.pos) < 1.2) ?? null;
    if (at) {
      this.pos.x = damp(this.pos.x, at.spot.x, 10, dt);
      this.pos.z = damp(this.pos.z, at.spot.z, 10, dt);
    }
    // the bad light in the C-grade office is a station too, while you live there
    const atBulb =
      !at &&
      !moving &&
      g.venue === 1 &&
      Math.hypot(BULB_SPOT.x - this.pos.x, BULB_SPOT.z - this.pos.z) < 1.2;
    if (atBulb) {
      this.pos.x = damp(this.pos.x, BULB_SPOT.x, 10, dt);
      this.pos.z = damp(this.pos.z, BULB_SPOT.z, 10, dt);
    }
    g.station = at?.def.id ?? (atBulb ? 'bulb' : null);

    if (this.lookAssist) {
      const a = this.lookAssist;
      a.left -= dt;
      this.yaw = wrapAngle(this.yaw + wrapAngle(a.yaw - this.yaw) * (1 - Math.exp(-9 * dt)));
      this.pitch = damp(this.pitch, a.pitch, 9, dt);
      if (a.left <= 0) this.lookAssist = null;
    }
    return moving ? 'walk' : at || atBulb ? 'work' : 'idle';
  }

  private arrive() {
    const st = this.targetStation;
    this.target = null;
    this.targetStation = null;
    if (this.bulbWalk) {
      this.bulbWalk = false;
      // look up at the offending tube
      if (this.steer) this.lookAssist = { yaw: 0, pitch: 0.72, left: 0.8 };
      return;
    }
    if (st && this.steer) {
      // turn to face the thing you came here to use
      const pitch = st.def.id === 'ship' ? -0.02 : st.def.id === 'lab' ? 0.02 : -0.08;
      this.lookAssist = {
        yaw: Math.atan2(-(st.def.x - this.pos.x), -(st.def.z - this.pos.z)),
        pitch,
        left: 0.8,
      };
    }
  }

  /** Push the player back out of anything solid. */
  private collide() {
    pushOut(this.pos, PLAYER_RADIUS, this.colliders);
  }

  private handleEvents() {
    const g = this.game;
    for (const e of g.events) {
      switch (e.kind) {
        case 'incident':
          this.sfx.alert();
          break;
        case 'fixed':
          this.sfx.fixed();
          this.hudFloater('🧯 FIXED! +' + money(e.reward), 'good');
          this.burstAhead(24);
          break;
        case 'vc':
          this.sfx.cash();
          this.hudFloater('💰 +' + money(e.amount), 'big');
          this.burstAhead(40);
          break;
        case 'vc-spawn':
          this.sfx.ding();
          break;
        case 'coffee':
          this.sfx.fixed();
          this.hudFloater('☕ CAFFEINATED!', 'big');
          break;
        case 'bulb':
          this.sfx.fixed();
          this.hudFloater(`💡 Fixed! Should last about ${e.minutes} min`, 'good');
          this.burstAhead(20);
          break;
        case 'tier': {
          this.lab.setTier(e.tier);
          this.sfx.fanfare();
          const lab = this.lab.group.position;
          this.burst(lab.x, 3, lab.z, 80);
          this.hudFloater('🧠 ' + MODELS[e.tier].name + '!', 'big');
          break;
        }
        case 'achievement': {
          this.sfx.fixed();
          const a = ACHIEVEMENTS.find((x) => x.id === e.id);
          if (a) this.hudFloater('🏆 ' + a.name, 'good');
          break;
        }
        case 'buy':
          this.sfx.buy();
          break;
        case 'venue':
          this.sfx.fanfare();
          this.moveTo(e.level);
          break;
        case 'carry':
          this.sfx.thunk(e.what === 'drop');
          this.hudFloater(
            (e.what === 'drop' ? '📤 dropped off ' : '📥 picked up ') + fmt(Math.floor(e.amount)),
            'plain',
          );
          break;
        case 'win':
          this.sfx.fanfare();
          for (let i = 0; i < 6; i++) this.burst(-12 + i * 5, 3, -2, 40);
          break;
      }
      this.hooks.onEvent(e);
    }
    g.events.length = 0;
  }

  private stageActivity(stage: Stage) {
    const flow = this.game.flow[stage];
    return flow > 0.05 ? clamp(0.35 + Math.log10(1 + flow) / 6, 0, 1) : 0;
  }

  private updateStations(dt: number) {
    const g = this.game;
    const bottleneck = g.bottleneck;
    for (const s of this.stations) {
      const id = s.def.id;
      const here = g.station === id;
      const incident = g.incident?.stage === id;
      const activity = id === 'lab' ? (g.training !== null ? 1 : 0) : this.stageActivity(id);
      s.prop.update(dt, this.t, activity);

      const pulse = 1 + Math.sin(this.t * 6) * 0.12;
      let color = 0xffffff;
      let scale = 1;
      if (incident) {
        color = 0xff4d6d;
        scale = pulse * 1.2;
      } else if (here) {
        color = 0x4dd8ff;
      } else if (id === 'lab' ? g.training !== null : bottleneck === id) {
        color = id === 'lab' ? 0xe599f7 : 0xffa94d;
        scale = pulse;
      }
      s.ringMat.color.setHex(color);
      s.ring.scale.setScalar(scale);

      if (s.fire) {
        s.fire.group.visible = incident;
        if (incident) s.fire.update(dt, this.t, 1);
      }
      if (id === 'lab') {
        this.lab.setTraining(g.training !== null);
        s.sign.set(
          g.training !== null ? `${Math.floor(g.trainingProgress * 100)}%` : s.def.label,
          g.training !== null ? '#ffffff' : SIGN_COLORS.lab,
        );
      }
    }
  }

  private updateBots(dt: number) {
    const g = this.game;
    const home = new THREE.Vector3();
    // every HQ hires in its own colours
    const look = BOT_PALETTES[g.venue] ?? BOT_PALETTES[2];
    const makers: Record<BotKind, () => Prop> = {
      coder: () => coderBot(look),
      tester: () => testerBot(look),
      drone: () => droneBot(look),
    };
    const stageOf: Record<BotKind, Stage> = { coder: 'code', tester: 'test', drone: 'ship' };
    for (const kind of ['coder', 'tester', 'drone'] as BotKind[]) {
      const slots = this.bots[kind];
      const want = Math.min(g.counts[kind], MAX_BOTS_SHOWN);
      while (slots.length < want) {
        const prop = makers[kind]();
        prop.group.scale.setScalar(0.01);
        this.scene.add(prop.group);
        const slot: Slot = { prop, grow: 0 };
        slots.push(slot);
        this.botHome(kind, slots.length - 1, home);
        if (kind !== 'drone') {
          // measure it at its post, full size, before it shrinks to pop in
          prop.group.position.copy(home);
          prop.group.scale.setScalar(0.85);
          if (kind === 'coder') prop.group.rotation.y = -Math.PI / 2;
          slot.footprint = footprints(prop.group)[0];
          prop.group.scale.setScalar(0.01);
          this.refreshColliders();
        }
        // confetti for a new hire (but not for the whole staff when a save loads)
        if (this.t > 1) this.burst(home.x, home.y + 1, home.z, 10);
      }
      const activity =
        g.incident?.stage === stageOf[kind] ? 0.05 : this.stageActivity(stageOf[kind]);
      slots.forEach((slot, i) => {
        slot.grow = damp(slot.grow, i < want ? 1 : 0, 8, dt);
        // overshoot a little so new bots pop in
        slot.prop.group.scale.setScalar(
          Math.max(0.01, 0.85 * slot.grow * (1 + 0.25 * Math.sin(slot.grow * Math.PI))),
        );
        this.botHome(kind, i, home);
        slot.prop.group.position.copy(home);
        if (kind === 'drone') slot.prop.group.rotation.y = this.t * 0.45 + i;
        else if (kind === 'coder') slot.prop.group.rotation.y = -Math.PI / 2;
        slot.prop.update(dt, this.t, activity);
      });
      this.setCount(kind, g.counts[kind]);
    }

    const wantRacks = Math.min(g.counts.rack, MAX_RACKS_SHOWN);
    while (this.racks.length < wantRacks) {
      const prop = gpuRack();
      const i = this.racks.length;
      prop.group.position.set(-10.5 + i * 1.75, 0, -10.2);
      const [footprint] = footprints(prop.group);
      prop.group.scale.setScalar(0.01);
      this.scene.add(prop.group);
      this.racks.push({ prop, grow: 0, footprint });
      this.refreshColliders();
    }
    for (const r of this.racks) {
      r.grow = damp(r.grow, 1, 6, dt);
      r.prop.group.scale.set(1, Math.max(0.01, r.grow), 1);
      r.prop.setCool(g.owned.has('cooling'));
      r.prop.update(dt, this.t, 1);
    }
    this.setCount('rack', g.counts.rack);
    this.countLabels.rack.sprite.position.x = -10.5 + (this.racks.length - 1) * 1.75;
  }

  private setCount(id: ProducerId, n: number) {
    const l = this.countLabels[id];
    l.sprite.visible = n > 0;
    if (n > 0) l.set('×' + fmt(n));
  }

  private updateSideThings(dt: number) {
    const g = this.game;
    // wandering investor
    this.vcProp.group.visible = !!g.vc;
    if (g.vc) {
      this.vcProp.group.position.set(g.vc.x, 0, g.vc.z);
      this.vcProp.update(dt, this.t, 1);
      // about to leave: blink
      if (g.vc.ttl < 6) this.vcProp.group.visible = Math.sin(this.t * 18) > -0.3;
      if (Math.hypot(g.vc.x - this.pos.x, g.vc.z - this.pos.z) < 1.5) g.collectVc();
    }

    // coffee
    this.coffee.setReady(g.coffeeReady);
    this.coffee.update(dt, this.t, 1);
    if (g.coffeeReady && Math.hypot(COFFEE_SPOT.x - this.pos.x, COFFEE_SPOT.z - this.pos.z) < 2.3) {
      g.drinkCoffee();
    }

    // brain aura ring on the floor around your feet
    const aura = g.implants.brain > 0;
    this.auraRing.visible = aura;
    if (aura) {
      this.auraRing.position.set(this.pos.x, 0.04, this.pos.z);
      const s = (0.7 + g.implants.brain * 0.25) * (1 + Math.sin(this.t * 3) * 0.06);
      this.auraRing.scale.setScalar(s);
      this.auraRing.rotation.z += dt;
    }

    this.updateYogaBall(dt);

    // the cat goes where it pleases
    const cat = this.cat.group.position;
    const dx = this.catTarget.x - cat.x;
    const dz = this.catTarget.z - cat.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) this.catTarget.set(-9 + Math.random() * 21, 0, -1 + Math.random() * 7);
    else {
      const wasX = cat.x;
      const wasZ = cat.z;
      cat.x += (dx / d) * 1.3 * dt;
      cat.z += (dz / d) * 1.3 * dt;
      pushOut(cat, 0.6, this.colliders);
      // bumped into something: lose interest and wander somewhere else
      if (Math.hypot(cat.x - wasX, cat.z - wasZ) < 1.3 * dt * 0.3) {
        this.catTarget.set(-9 + Math.random() * 21, 0, -1 + Math.random() * 7);
      }
      this.cat.group.rotation.y = damp(this.cat.group.rotation.y, Math.atan2(dx, dz), 3, dt);
    }
    this.catHop = damp(this.catHop, 0, 3, dt);
    this.catCooldown -= dt;
    if (this.catCooldown <= 0 && Math.hypot(cat.x - this.pos.x, cat.z - this.pos.z) < 1.1) {
      this.catCooldown = 2.5;
      this.catHop = 1;
      g.boopCat();
      this.sfx.ding();
      this.hudFloater('🐈 ' + MEOWS[Math.floor(Math.random() * MEOWS.length)], 'plain');
    }
    this.cat.update(dt, this.t, this.catHop);
  }

  /** Very small physics: roll, slow down, bounce off walls and furniture, and get kicked. */
  private updateYogaBall(dt: number) {
    const b = this.yoga.position;
    const v = this.yogaVel;
    // the player is a cylinder; shove the ball out of it with the player's speed plus a boot
    const dx = b.x - this.pos.x;
    const dz = b.z - this.pos.z;
    const d = Math.hypot(dx, dz);
    const minD = YOGA_R + PLAYER_RADIUS;
    if (d < minD && d > 1e-4) {
      const nx = dx / d;
      const nz = dz / d;
      b.x = this.pos.x + nx * minD;
      b.z = this.pos.z + nz * minD;
      const shove = Math.max(3, this.playerVel.length() * 1.6);
      v.x = nx * shove;
      v.z = nz * shove;
      this.yogaHop = Math.min(1, shove / 10);
      this.game.kickBall();
      this.sfx.thunk(false);
    }
    v.multiplyScalar(Math.exp(-0.7 * dt));
    b.x += v.x * dt;
    b.z += v.z * dt;
    // walls
    if (b.x < -ROOM.x + YOGA_R || b.x > ROOM.x - YOGA_R) {
      b.x = clamp(b.x, -ROOM.x + YOGA_R, ROOM.x - YOGA_R);
      v.x *= -0.75;
    }
    if (b.z < ROOM.zBack + YOGA_R || b.z > ROOM.zFront - YOGA_R) {
      b.z = clamp(b.z, ROOM.zBack + YOGA_R, ROOM.zFront - YOGA_R);
      v.z *= -0.75;
    }
    // furniture: bounce off whatever it ran into
    const n = pushOut(b, YOGA_R, this.colliders);
    if (n) {
      const into = v.x * n.x + v.z * n.z;
      if (into < 0) {
        v.x -= 1.7 * into * n.x;
        v.z -= 1.7 * into * n.z;
      }
    }
    // roll in the direction of travel, and hop a little when booted
    const speed = Math.hypot(v.x, v.z);
    if (speed > 0.01) {
      const axis = new THREE.Vector3(v.z, 0, -v.x).normalize();
      this.yoga.rotateOnWorldAxis(axis, (speed * dt) / YOGA_R);
    }
    this.yogaHop = damp(this.yogaHop, 0, 2.5, dt);
    b.y = YOGA_R + Math.abs(Math.sin(this.t * 9)) * this.yogaHop * 0.6;
  }

  private updateSky(dt: number) {
    const g = this.game;
    this.sky.lerp(new THREE.Color(SKY[Math.min(g.tier, SKY.length - 1)]), 1 - Math.exp(-dt));
    const night = clamp((g.tier - 3) / 4, 0, 1);
    const starMat = this.stars.material as THREE.PointsMaterial;
    starMat.opacity = damp(starMat.opacity, night, 1, dt);
    for (const c of this.clouds) {
      const a = (c.userData['angle'] += dt * 0.012);
      const r = c.userData['radius'] as number;
      c.position.x = Math.cos(a) * r;
      c.position.z = Math.sin(a) * r - 2;
      (c.userData['mat'] as THREE.Material).opacity = 1 - night * 0.55;
    }
    this.orbital.visible = g.owned.has('orbital');
    this.orbital.rotation.y += dt * 0.07;
    this.dyson.visible = g.owned.has('dyson');
    this.dyson.rotation.y += dt * 0.2;
    this.dyson.rotation.x += dt * 0.07;
  }

  // ---------------------------------------------------------------- particles & floaters

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number) {
    const i = this.pNext;
    this.pNext = (this.pNext + 1) % PARTICLES;
    this.pPos.set([x, y, z], i * 3);
    this.pVel.set([vx, vy, vz], i * 3);
    this.pLife[i] = life;
    this.particles.setColorAt(
      i,
      new THREE.Color(APP_COLORS[Math.floor(Math.random() * APP_COLORS.length)]),
    );
    this.particles.instanceColor!.needsUpdate = true;
  }

  /** Confetti. */
  private burst(x: number, y: number, z: number, n: number) {
    for (let i = 0; i < n; i++) {
      this.spawn(
        x,
        y,
        z,
        (Math.random() - 0.5) * 7,
        3 + Math.random() * 6,
        (Math.random() - 0.5) * 7,
        0.7 + Math.random() * 0.7,
      );
    }
  }

  /** Confetti right in front of your face. */
  private burstAhead(n: number) {
    this.burst(
      this.pos.x - Math.sin(this.yaw) * 2.6,
      1.2,
      this.pos.z - Math.cos(this.yaw) * 2.6,
      n,
    );
  }

  private updateParticles(dt: number) {
    const g = this.game;
    // a stream of freshly shipped apps leaving the launch pad
    const flow = g.flow.ship;
    if (flow > 0.05) {
      this.spawnDebt += dt * clamp(2 + Math.log10(1 + flow) * 9, 0, 70);
      while (this.spawnDebt >= 1) {
        this.spawnDebt--;
        this.spawn(
          10 + (Math.random() - 0.5) * 0.8,
          3.2,
          -3,
          (Math.random() - 0.5) * 3,
          7 + Math.random() * 5,
          -2 - Math.random() * 5,
          1.6 + Math.random() * 0.8,
        );
      }
    }
    this.cashFloatIn -= dt;
    if (this.cashFloatIn <= 0) {
      this.cashFloatIn = 0.9;
      const shipped = g.apps - this.appsSeen;
      this.appsSeen = g.apps;
      if (shipped >= 0.5) {
        this.worldFloater('+' + money(shipped * g.appValue), 10, 4.2, -3, 'cash');
        if (g.station === 'ship') this.sfx.ship();
      }
    }

    for (let i = 0; i < PARTICLES; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const o = i * 3;
      this.pVel[o + 1] -= 4 * dt;
      this.pPos[o] += this.pVel[o] * dt;
      this.pPos[o + 1] += this.pVel[o + 1] * dt;
      this.pPos[o + 2] += this.pVel[o + 2] * dt;
      const life = this.pLife[i];
      this.dummy.position.set(this.pPos[o], this.pPos[o + 1], this.pPos[o + 2]);
      this.dummy.rotation.set(life * 5 + i, life * 7, i);
      this.dummy.scale.setScalar(life <= 0 ? 0 : Math.min(1, life * 3));
      this.dummy.updateMatrix();
      this.particles.setMatrixAt(i, this.dummy.matrix);
    }
    this.particles.instanceMatrix.needsUpdate = true;
  }

  private addFloater(text: string, left: number, top: number, kind: string) {
    if (document.hidden || this.floaters.childElementCount > 12) return;
    const el = document.createElement('div');
    el.className = 'floater ' + kind;
    el.textContent = text;
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.addEventListener('animationend', () => el.remove());
    this.floaters.appendChild(el);
  }

  /** Text that floats up from a point in the world, if you happen to be looking that way. */
  private worldFloater(text: string, x: number, y: number, z: number, kind: string) {
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.addFloater(text, ((v.x + 1) / 2) * w, clamp(((1 - v.y) / 2) * h, 90, h - 60), kind);
  }

  /** Text about something that happened to you: floats up in the middle of your view. */
  private hudFloater(text: string, kind: string) {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const stack = this.floaters.childElementCount;
    this.addFloater(text, w / 2, h * 0.46 - (stack % 4) * 34, kind);
  }

  // ---------------------------------------------------------------- eyes

  private updateCamera(dt: number) {
    const g = this.game;
    const cam = this.camera;
    const legs = g.implants.legs;
    const buzz = g.caffeineShakes;
    // feet bob, wheels glide, hover-hips float
    const hovering = legs >= 4;
    this.hover = damp(this.hover, hovering ? 0.38 : 0, 4, dt);
    const bobAmount = legs >= 3 ? 0 : this.walkBlend;
    const bobY =
      Math.sin(this.bobPhase * 2) * 0.05 * bobAmount + (hovering ? Math.sin(this.t * 2) * 0.04 : 0);
    const roll =
      Math.sin(this.bobPhase) * 0.012 * bobAmount + (buzz ? Math.sin(this.t * 41) * 0.006 : 0);
    cam.position.set(
      this.pos.x + (buzz ? Math.sin(this.t * 53) * 0.012 : 0),
      EYE_HEIGHT + this.hover + bobY,
      this.pos.z,
    );
    cam.rotation.set(this.pitch, this.yaw, roll);

    // going fast (or being over-caffeinated) stretches the view
    const speedy = this.walkBlend * clamp((g.walkMult - 1) * 5, 0, 14);
    const fov = this.fovBase + speedy + (buzz ? 5 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = damp(cam.fov, fov, 6, dt);
      cam.updateProjectionMatrix();
    }
  }
}
