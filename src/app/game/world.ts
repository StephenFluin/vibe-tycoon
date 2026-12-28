import * as THREE from 'three';
import { fuse } from './fuse';
import { Fx, Gfx, GFX_HEAVY, GfxId, sssFx, SUN_AT, surfaceFx } from './fx';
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
  STATION_KEYS,
  VENUES,
} from './content';
import { Footprint, footprints, pushOut, rect } from './collision';
import { Controls } from './controls';
import { PadMenu } from './gamepad';
import { fmt, money } from './format';
import { Game, GameEvent, MAX_AWAY_SECONDS } from './game';
import { ball, box, clamp, damp, disposeTree, glow, label, Label, mat, torus } from './helpers';
import { LaptopModel } from './laptop';
import { findPath, Point } from './nav';
import { Parade } from './parade';
import { AppMountain, WorkPile } from './piles';
import { PlayerRig, Pose } from './player';
import {
  clutter,
  cloud,
  codeDesk,
  BOT_PALETTES,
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
import { Vr, VrSection } from './vr';

export interface WorldHooks {
  onEvent(e: GameEvent): void;
  /** called a few times a second so the HUD can refresh */
  onRefresh(): void;
  /** the mouse was just captured: the HUD should get its menus out of the way */
  onLocked(): void;
  /** a menu button on a controller */
  onMenu(action: PadMenu): void;
  /** the frame rate could not keep up: these graphics switches are paused for now */
  onShed(paused: GfxId[], blurrier: boolean): void;
  /** the headset went on or came off */
  onVr(active: boolean): void;
  /** in the headset: the line of advice, and what the shop has on its shelves */
  vrHint(): string;
  vrShop(): VrSection[];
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
/** the opening in the east wall, by the launch pad: the only way out, in theory */
const DOORWAY = { zMin: -7.5, zMax: 3.5 };
const DOOR_COOLDOWN = 2.6;
/** how far the skyline sits from each HQ: the garage is out in the suburbs, the tower is downtown */
const CITY_SCALE: [number, number][] = [
  [2.1, 0.45],
  [1.5, 0.7],
  [1, 1],
  [1, 1],
  [1, 1],
];
const MEOWS = ['meow', 'mrrp?', 'prrrt', '…', 'MEOW.', '*judges you*'];

const EYE_HEIGHT = 1.95;
const PLAYER_RADIUS = 0.45;
const TURN_SPEED = 2.4;
const MAX_PITCH = 1.25;
/** horizontal field of view, in degrees */
const H_FOV = 100;

/** below this many frames a second for a few seconds, the graphics give something up */
const SLOW_FPS = 50;
/** what a headset cannot have: screen passes, and a mirror drawn for one eye */
const GFX_NOT_IN_VR: GfxId[] = ['reflections', 'ao', 'volumetric', 'motionBlur', 'grade'];
/** how much the floor mirrors, per venue: barely in the garage, like glass in the tower */
const FLOOR_POLISH = [0.3, 0.2, 0.55, 0.8, 1];

function wrapAngle(a: number) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Everything three.js: the office seen through the player's own eyes, their hands, the bots,
 * and the per-frame loop that drives the game.
 */
export class World {
  private renderer: THREE.WebGLRenderer;
  private fx: Fx;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(68, 1, 0.1, 600);
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private last = 0;
  private lastFrameError = 0;
  private t = 0;
  private refreshIn = 0;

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
  /** what the laptop screen shows once nothing needs carrying: apps per minute, refreshed gently */
  private dash = '0';
  private dashIn = 0;
  /** the lines not yet used this time round, so every one gets its turn before any repeats */
  private doorLines: string[] = [];
  /** height above the floor while jumping, and how fast that is changing */
  private jumpY = 0;
  private jumpV = 0;
  private landDip = 0;
  /** from Settings: no head bob, no caffeine shake, no speed-stretched lens */
  calm = false;
  /** a bouncing marker over wherever the player's legs are needed next */
  private beacon: THREE.Mesh;
  private waypoint = document.createElement('div');
  private labShown = false;
  private labCollider!: Footprint;
  private controls: Controls;
  private intent = { fwd: 0, strafe: 0, turn: 0 };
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
    desk: new WorkPile([0x69db7c, 0x51cf66, 0x8ce99a], -7.0, -1.2, 'built', 'OUT'),
    inbox: new WorkPile([0x69db7c, 0x51cf66, 0x8ce99a], -6.3, -3.9, 'to test', 'IN'),
    outbox: new WorkPile([0xffd43b, 0xfcc419, 0xffe066], -0.7, -3.9, 'tested', 'OUT'),
    dock: new WorkPile([0xffd43b, 0xfcc419, 0xffe066], 6.5, -2.4, 'to ship', 'IN'),
  };
  private mountain = new AppMountain();

  private clouds: THREE.Group[] = [];
  private stars!: THREE.Points;
  private dyson!: THREE.Mesh;
  private orbital = new THREE.Group();
  private sky = new THREE.Color(SKY[0]);
  private skyGoal = new THREE.Color();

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
  /** set by the app while a modal is waiting for a key (rebinding) or is open: no walking behind it */
  suspended = false;
  /** the end-of-game parade: the camera is ours, the player's is not */
  private parade: Parade | null = null;
  private paradeBurst = 0;
  /** the game in a headset (see vr.ts) */
  private vr: Vr;
  private headOff = { x: 0, z: 0 };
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
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.sharpness));
    this.renderer.shadowMap.enabled = true;
    // variance shadow maps give soft-edged shadows instead of hard stencils
    this.renderer.shadowMap.type = THREE.VSMShadowMap;
    // three passes per frame (world, hands, body-cam), so clearing is done by hand
    this.renderer.autoClear = false;
    this.camera.rotation.order = 'YXZ';

    const sun = this.sun;
    sun.position.set(9, 20, 12);
    sun.castShadow = true;
    // 2048 is plenty for shadows this soft, and a quarter of the memory and blur work of 4096
    sun.shadow.mapSize.set(2048, 2048);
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
    sun.shadow.radius = 1.2;
    sun.shadow.blurSamples = 8;
    const founderClutter = clutter();
    this.scene.add(this.hemi, sun, sun.target, founderClutter);
    this.fixedColliders.push(...footprints(founderClutter));
    fuse(founderClutter, [], false);

    // the world outside the office: ground, a city, and somewhere for shipped apps to pile up
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(1200, 1200),
      surfaceFx(new THREE.MeshStandardMaterial({ color: 0x7bc96f, roughness: 1 }), 260),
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

    this.beacon = new THREE.Mesh(
      new THREE.ConeGeometry(0.42, 0.8, 4),
      new THREE.MeshBasicMaterial({ color: 0xffd43b }),
    );
    this.beacon.rotation.x = Math.PI;
    this.beacon.visible = false;
    const rim = new THREE.Mesh(
      new THREE.ConeGeometry(0.52, 0.98, 4),
      new THREE.MeshBasicMaterial({ color: 0x1b1b2f, side: THREE.BackSide }),
    );
    this.beacon.add(rim);
    this.scene.add(this.beacon);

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
      sssFx(
        new THREE.MeshStandardMaterial({ color: 0xff8fab, roughness: 0.6, flatShading: true }),
        0xff7aa8,
      ),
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
    this.fx = new Fx(this.renderer, this.scene, this.camera, this.hemi, [
      this.hands.scene,
      this.bodyScene,
    ]);

    this.vr = new Vr(this.renderer, this.camera, game, {
      turn: (dYaw) => this.vrTurn(dYaw),
      click: (origin, dir) => {
        this.raycaster.set(origin, dir);
        this.clickRay(true);
      },
      mash: () => this.tap(),
      judge: (good) => this.judge(good),
      hint: () => this.hooks.vrHint(),
      shop: () => this.hooks.vrShop(),
      next: () => {
        const id = this.parade ? null : this.game.nextStop;
        const st = id && this.stations.find((s) => s.def.id === id);
        return st ? { label: st.def.label, x: st.spot.x, z: st.spot.z } : null;
      },
      changed: (active) => this.vrChanged(active),
    });
    this.scene.add(this.vr.rig);

    this.lab.setTier(game.tier);
    this.labShown = game.labUnlocked;
    this.showLab(this.labShown);
    this.setVenue(game.venue);
    // a brand new founder walks in looking at the first thing there is to do
    if (game.time < 1 && game.apps < 1) {
      this.pos.set(-4.5, 0, 3.6);
      this.yaw = 0.72;
    }
    this.sky.setHex(SKY[Math.min(game.tier, SKY.length - 1)]);
    this.appsSeen = game.apps;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement!);
    this.resize();
    this.controls = new Controls(canvas, overlay, {
      blocked: () => this.typing || this.suspended,
      judging: () => !!this.game.card,
      look: (dYaw, dPitch) => this.look(dYaw, dPitch),
      click: (nx, ny) => this.clickAt(nx, ny),
      mash: () => this.tap(),
      judge: (good) => this.judge(good),
      station: (i) => STATION_KEYS[i] && this.goTo(STATION_KEYS[i]),
      lockChanged: (locked) => {
        // the mouse was just captured: the HUD gets its menus out of the way
        if (locked) this.hooks.onLocked();
        this.hooks.onRefresh();
      },
      cycle: (dir) => this.cycleStation(dir),
      menu: (action) => this.hooks.onMenu(action),
      padChanged: () => this.hooks.onRefresh(),
    });
  }

  /** the keys, mouse-look speed and touch state live with the controls; the settings menu sets them */
  get input() {
    return this.controls;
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
    sun.position.copy(SUN_AT);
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
    fuse(this.orbital);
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
      const footprint = rect(def.x, def.z + (front - back) / 2, hw, (front + back) / 2);
      // the lab is only solid once it has been delivered
      if (def.id === 'lab') this.labCollider = footprint;
      else this.fixedColliders.push(footprint);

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
    this.waypoint.className = 'waypoint';
    this.waypoint.hidden = true;
    this.overlay.append(vision, this.bodyFrame, this.floaters, this.waypoint, this.curtain);
  }

  /** The TRAIN rig is delivered once a better model is nearly affordable; until then, bare floor. */
  private showLab(on: boolean) {
    const st = this.stations.find((s) => s.def.id === 'lab')!;
    st.prop.group.visible = st.sign.sprite.visible = st.ring.visible = on;
    this.refreshColliders();
  }

  private stationShown(s: StationRig) {
    return s.def.id !== 'lab' || this.labShown;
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
    this.fx.setLight(
      {
        sunColor: this.sun.color,
        ground: v.outside,
        daylight: v.light.shadows,
        polish: FLOOR_POLISH[Math.min(level, FLOOR_POLISH.length - 1)],
      },
      v.light.hemi,
    );
    // a new place compiles new shaders: do not blame the graphics for that stutter
    this.slowFor = -4;
    this.ground.position.y = -v.elevation - 0.3;
    (this.ground.material as THREE.MeshStandardMaterial).color.setHex(v.outside);
    this.city.position.y = -v.elevation - 0.3;
    const [far, low] = CITY_SCALE[Math.min(level, CITY_SCALE.length - 1)];
    this.city.scale.set(far, low, far);
    // the deck outside depends on how high up you are
    if ((v.dock || '') !== this.dockStyle) {
      this.scene.remove(this.dockSlab);
      disposeTree(this.dockSlab);
      this.dockStyle = v.dock || '';
      this.dockSlab = v.dock ? loadingDock(v.dock) : new THREE.Group();
      fuse(this.dockSlab);
      this.scene.add(this.dockSlab);
    }
    for (const c of this.clouds) {
      c.position.y = v.clouds[0] + (v.clouds[1] - v.clouds[0]) * (c.userData['height'] as number);
    }
  }

  private refreshColliders() {
    this.colliders = [
      ...this.fixedColliders,
      ...(this.labShown ? [this.labCollider] : []),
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
    this.clickRay(this.controls.mouseLook);
  }

  /** Whatever the raycaster is aimed at just got clicked (by a mouse, a thumb, or a headset's controller). */
  private clickRay(aimed: boolean) {
    const hits = this.raycaster.intersectObjects(
      this.stations.filter((s) => this.stationShown(s)).map((s) => s.hit),
    );
    if (hits.length) {
      const st = this.stations.find((s) => s.hit === hits[0].object)!;
      if (this.game.station === st.def.id) this.tap();
      else this.goTo(st.def.id);
      return;
    }
    if (this.game.station && aimed) {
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
    if (!this.stationShown(st)) return;
    this.walkTo(st.spot.clone(), st);
  }

  // ---------------------------------------------------------------- the credits parade

  /** Rolls the credits (see parade.ts). Returns how long the walk takes. */
  startParade(): number {
    if (this.parade) return 0;
    // the credits are a film, shot with a camera of their own: watch them on the flat screen
    this.vr.exit();
    this.controls.releaseMouse();
    this.target = null;
    this.controls.clear();
    this.game.station = null;
    this.parade = new Parade(this.game, this.camera.aspect);
    // confetti lives wherever the camera is
    this.parade.scene.add(this.particles);
    return this.parade.duration;
  }

  /** true once the last marcher has walked out of frame */
  get paradeDone() {
    return !!this.parade?.done;
  }

  stopParade() {
    if (!this.parade) return;
    this.scene.add(this.particles);
    this.parade.dispose();
    this.parade = null;
  }

  private updateParade(dt: number) {
    this.parade!.update(dt, this.t);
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
      this.vr.pulse(0.35, 25);
      this.hands.mash();
      this.rig.squash();
      this.sfx.clack();
    } else this.jump();
  }

  /**
   * Away from the stations the mash key has nothing to mash, so it does what that key does in
   * every other first-person game. It is no use at all, which is the point.
   */
  jump() {
    if (this.jumpY > 0 || this.parade || this.suspended || this.typing) return;
    // on the way to a station, or stepping onto its spot, the key is about to mean "work"
    if (this.targetStation) return;
    if (this.stations.some((s) => this.stationShown(s) && s.spot.distanceTo(this.pos) < 1.2))
      return;
    this.jumpV = 4.7 + 0.35 * this.game.implants.legs;
    this.jumpY = 1e-3;
    this.game.hopped();
    this.rig.squash();
    this.sfx.hop();
  }

  get mouseLook() {
    return this.controls.mouseLook;
  }

  /** Classic FPS mouse-look. Esc gives the cursor back; opening the shop does too. */
  toggleMouseLook() {
    this.controls.toggleMouseLook();
  }

  grabMouse() {
    this.controls.grabMouse();
  }

  releaseMouse() {
    this.controls.releaseMouse();
  }

  // ---------------------------------------------------------------- the headset

  /** whether this browser has a headset to offer (a Quest's browser does; most others do not) */
  get vrSupported() {
    return this.vr.supported;
  }

  get inVr() {
    return this.vr.active;
  }

  /** Into the headset. Call it from a click. */
  enterVr() {
    return this.vr.enter();
  }

  exitVr() {
    this.vr.exit();
  }

  /** a toast, for someone who cannot see the page it would have popped up on */
  vrNote(text: string) {
    this.vr.note(text);
  }

  private vrChanged(active: boolean) {
    this.controls.releaseMouse();
    this.controls.clear();
    this.steer = false;
    this.lookAssist = null;
    this.gfxKey = '';
    this.slowFor = -5;
    if (this.gfxWanted) this.applyGraphics();
    if (active) {
      this.pitch = 0;
    } else {
      // three hands the canvas back at its old size; the lens is ours to put back
      this.resize();
      this.camera.fov = this.fovBase;
      this.camera.updateProjectionMatrix();
    }
    this.hooks.onVr(active);
    this.hooks.onRefresh();
  }

  /** A snap turn: about the wearer's head, not the middle of their play space. */
  private vrTurn(dYaw: number) {
    const o = this.headOff;
    this.vr.headOffset(this.yaw, o);
    const x = o.x;
    const z = o.z;
    this.yaw = wrapAngle(this.yaw + dYaw);
    this.vr.headOffset(this.yaw, o);
    this.pos.x += x - o.x;
    this.pos.z += z - o.z;
  }

  /** the way "forward" points: the head's own heading in a headset, the camera's otherwise */
  private facing() {
    return this.vr.active ? this.vr.heading() : this.yaw;
  }

  private rumble(strength: number, ms: number) {
    this.controls.pad.rumble(strength, ms);
    this.vr.pulse(strength, ms);
  }

  // ---------------------------------------------------------------- loop

  /** frames per second and what each one costs the GPU, refreshed once a second (shown in Settings) */
  readonly perf = { fps: 0, calls: 0, triangles: 0 };
  private perfFrames = 0;
  private frameDt = 0.016;
  private gfxWanted: Gfx | null = null;
  private gfxShed: GfxId[] = [];
  private gfxAuto = true;
  private gfxKey = '';
  /** the most device pixels drawn per CSS pixel: Settings picks it, a slow frame rate lowers it */
  private sharpness = 2;
  private sharpnessWanted = 2;
  /** seconds in a row the frame rate has been low (negative: a grace period after a change) */
  private slowFor = -5;
  private perfSince = 0;

  start() {
    this.last = performance.now();
    this.perfSince = this.last;
    // three runs the loop: the page's own clock stops while a headset is on, and the headset's takes over
    this.renderer.setAnimationLoop((now: number) => {
      let dt = (now - this.last) / 1000;
      this.last = now;
      this.perfFrames++;
      // three resets its counters per render pass, and the body-cam pass runs last: count a whole frame ourselves
      const info = this.renderer.info;
      if (now - this.perfSince >= 1000) {
        this.perf.fps = Math.round((this.perfFrames * 1000) / (now - this.perfSince));
        this.perf.calls = info.render.calls;
        this.perf.triangles = info.render.triangles;
        this.watchFrameRate(this.perf.fps);
        this.perfFrames = 0;
        this.perfSince = now;
      }
      info.reset();
      if (dt > 0.25) {
        // the tab was in the background: let the bots catch up quietly
        this.fastForward(Math.min(dt, MAX_AWAY_SECONDS));
        dt = 0.016;
      }
      // one bad frame must never take the whole game down with it
      try {
        this.frameDt = dt;
        this.update(dt);
        this.render();
      } catch (err) {
        if (now - this.lastFrameError > 2000) {
          this.lastFrameError = now;
          console.error('[vibe] frame failed', err);
        }
      }
    });
  }

  /**
   * The graphics switches from Settings (see fx.ts for what each one does and costs). With
   * `auto`, the expensive ones are paused one at a time whenever the frame rate stays low.
   */
  setGraphics(g: Gfx, auto: boolean) {
    const changed = JSON.stringify(g) !== JSON.stringify(this.gfxWanted);
    this.gfxWanted = { ...g };
    // asking for something again gives it another chance
    if ((changed || !auto) && this.gfxShed.length) {
      this.gfxShed = [];
      if (this.sharpness !== this.sharpnessWanted) this.applySharpness(this.sharpnessWanted);
      this.hooks.onShed([], false);
    }
    this.gfxAuto = auto;
    if (changed) this.slowFor = -3;
    this.applyGraphics();
  }

  private applyGraphics() {
    const g = { ...this.gfxWanted } as Gfx;
    for (const id of this.gfxShed) g[id] = false;
    if (this.vr.active) for (const id of GFX_NOT_IN_VR) g[id] = false;
    // a steady camera means steady: no smear when it turns
    if (this.calm) g.motionBlur = false;
    const key = JSON.stringify(g);
    if (key === this.gfxKey) return;
    this.gfxKey = key;
    const scenes = [this.scene, this.hands.scene, this.bodyScene];
    if (this.parade) scenes.push(this.parade.scene);
    this.fx.set(g, scenes);
  }

  /** Once a second: if the frame rate has stayed low, pause the dearest effect still running. */
  private watchFrameRate(fps: number) {
    if (!this.gfxAuto || !this.gfxWanted || this.parade || this.vr.active) return;
    this.slowFor = fps < SLOW_FPS ? this.slowFor + 1 : Math.min(this.slowFor, 0);
    if (this.slowFor < 3) return;
    const next = GFX_HEAVY.find((id) => this.gfxWanted![id] && !this.gfxShed.includes(id));
    if (!next) {
      // nothing left to switch off: draw fewer pixels instead, one notch at a time
      const lower = this.sharpness > 1.5 ? 1.5 : this.sharpness > 1 ? 1 : 0;
      if (!lower || window.devicePixelRatio <= lower) return;
      this.slowFor = -2;
      this.applySharpness(lower);
      this.hooks.onShed(this.gfxShed, true);
      return;
    }
    this.gfxShed = [...this.gfxShed, next];
    this.slowFor = -2;
    this.applyGraphics();
    this.hooks.onShed(this.gfxShed, this.sharpness < this.sharpnessWanted);
  }

  /** How sharp to draw: 2, 1.5 or 1 device pixels per CSS pixel at most (from Settings). */
  setSharpness(max: number) {
    if (max === this.sharpnessWanted) return;
    this.sharpnessWanted = max;
    this.slowFor = -3;
    this.applySharpness(max);
    this.hooks.onShed(this.gfxShed, false);
  }

  private applySharpness(max: number) {
    this.sharpness = max;
    // a headset draws at its own size; the setting waits for the flat screen to come back
    if (this.renderer.xr.isPresenting) return;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, max));
    this.resize();
  }

  private render() {
    const r = this.renderer;
    if (this.vr.active) {
      // one pass, straight into the headset: no screen passes, and the hands are the controllers
      this.fx.update(this.frameDt, this.t, this.sky);
      r.setClearColor(this.sky);
      r.clear();
      r.render(this.scene, this.camera);
      return;
    }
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
    this.fx.update(this.frameDt, this.t, this.sky);
    if (this.fx.post) {
      // off-screen first, then through the screen passes (which draw the hands themselves)
      this.fx.render(this.hands.scene, this.hands.camera, this.sky, this.frameDt);
      r.setRenderTarget(null);
      r.setViewport(0, 0, w, h);
    } else {
      r.setClearColor(this.sky);
      r.clear();
      r.render(this.scene, this.camera);
      // hands go on top of everything, so they get a fresh depth buffer
      r.clearDepth();
      r.render(this.hands.scene, this.hands.camera);
    }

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
    this.renderer.setAnimationLoop(null);
    this.vr.dispose();
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.fx.dispose();
    this.renderer.dispose();
  }

  private resize() {
    if (this.renderer.xr.isPresenting) return;
    const el = this.canvas.parentElement!;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.fx?.resize();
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
    this.vr.update(dt);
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
    const buzz = g.caffeineShakes && !this.calm ? 1 : 0;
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
    this.dashIn -= dt;
    if (this.dashIn <= 0) {
      this.dashIn = 0.4;
      this.dash = fmt(g.appsPerMin);
    }
    this.laptop.set(
      g.laptopTier,
      g.laptop.code,
      g.laptop.builds,
      g.laptopCap,
      g.hauling,
      this.dash,
    );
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
    const vr = this.vr.active;
    let { fwd, strafe } = this.controls.read(this.intent);
    const turn = this.intent.turn;
    if (turn) this.look(turn * TURN_SPEED * dt, 0);
    if (vr) {
      fwd = clamp(fwd + this.vr.move.fwd, -1, 1);
      strafe = clamp(strafe + this.vr.move.strafe, -1, 1);
      // nobody turns a head that someone is wearing
      this.steer = false;
      this.lookAssist = null;
    }
    const heading = this.facing();

    const before = this.pos.clone();
    let moving = false;
    if (fwd || strafe) {
      // forward is where the head points; strafing is at right angles to that
      const sin = Math.sin(heading);
      const cos = Math.cos(heading);
      // (a stick pushed halfway walks at half speed: fwd and strafe together are at most 1 long)
      this.pos.x += (-sin * fwd + cos * strafe) * speed * dt;
      this.pos.z += (-cos * fwd - sin * strafe) * speed * dt;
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
    const outside = this.pos.x > BOUNDS.x && this.pos.z > DOORWAY.zMin && this.pos.z < DOORWAY.zMax;
    this.pos.x = clamp(this.pos.x, -BOUNDS.x, BOUNDS.x);
    this.pos.z = clamp(this.pos.z, BOUNDS.zMin, BOUNDS.zMax);
    // walking into the edge of the world gets a gentle reminder of why you cannot leave
    this.wallBumpCooldown -= dt;
    if (outside && (fwd || strafe)) this.tryTheDoor();

    // up, and inevitably back down
    if (this.jumpY > 0) {
      this.jumpV -= (g.implants.legs >= 4 ? 10 : 17) * dt;
      this.jumpY += this.jumpV * dt;
      if (this.jumpY <= 0) {
        this.jumpY = this.jumpV = 0;
        this.landDip = 1;
        this.sfx.thunk(true);
        this.rumble(0.25, 70);
      }
    }
    this.landDip = damp(this.landDip, 0, 9, dt);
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
    if (!moving && this.jumpY === 0) {
      at =
        this.stations.find((s) => this.stationShown(s) && s.spot.distanceTo(this.pos) < 1.2) ??
        null;
    }
    if (at) {
      this.pos.x = damp(this.pos.x, at.spot.x, 10, dt);
      this.pos.z = damp(this.pos.z, at.spot.z, 10, dt);
    }
    // the bad light in the C-grade office is a station too, while you live there
    const atBulb =
      !at &&
      !moving &&
      this.jumpY === 0 &&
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

  /**
   * A controller's bumpers: the next station along the room. From a station (or on the way to
   * one) that is its neighbour; from open floor it is the first one on that side of you.
   */
  private cycleStation(dir: -1 | 1) {
    const row = this.stations
      .filter((s) => (STATION_KEYS as string[]).includes(s.def.id) && this.stationShown(s))
      .sort((a, b) => a.def.x - b.def.x);
    const from = this.targetStation ?? row.find((s) => s.def.id === this.game.station);
    let next: StationRig | undefined;
    if (from && row.includes(from)) next = row[row.indexOf(from) + dir];
    else if (dir > 0) next = row.find((s) => s.def.x > this.pos.x + 0.5) ?? row[row.length - 1];
    else next = [...row].reverse().find((s) => s.def.x < this.pos.x - 0.5) ?? row[0];
    if (next) this.goTo(next.def.id);
  }

  /** One of the reasons you cannot leave, each used once before any comes round again. */
  private tryTheDoor() {
    if (this.wallBumpCooldown > 0) return;
    this.wallBumpCooldown = DOOR_COOLDOWN;
    if (!this.doorLines.length) {
      this.doorLines = [...WALL_LINES];
      for (let i = this.doorLines.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.doorLines[i], this.doorLines[j]] = [this.doorLines[j], this.doorLines[i]];
      }
    }
    this.game.triedToLeave();
    this.hudFloater(this.doorLines.pop()!, 'note');
  }

  private arrive() {
    const st = this.targetStation;
    this.target = null;
    this.targetStation = null;
    // a tap on the great outdoors walks you as far as the threshold
    if (
      !st &&
      this.pos.x > BOUNDS.x - 0.2 &&
      this.pos.z > DOORWAY.zMin &&
      this.pos.z < DOORWAY.zMax
    )
      this.tryTheDoor();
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
          this.rumble(0.8, 350);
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
    if (g.labUnlocked && !this.labShown) {
      this.labShown = true;
      this.showLab(true);
      const lab = this.lab.group.position;
      this.burst(lab.x, 2.5, lab.z, 60);
      this.sfx.fanfare();
      this.hooks.onEvent({
        kind: 'toast',
        text: '📦 Delivered: a TRAIN rig. A smarter model makes every app worth more.',
        tone: 'big',
      });
    }
    this.updateBeacon();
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
      } else if (g.nextStop === id) {
        color = 0xffd43b;
        scale = pulse;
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

  /**
   * The marker over wherever the player is needed next. In view it is a bouncing arrow above the
   * spot to stand on; out of view it is a pointer at the edge of the screen naming the place.
   */
  private updateBeacon() {
    const next = this.parade ? null : this.game.nextStop;
    const st = next && this.stations.find((s) => s.def.id === next);
    this.beacon.visible = !!st;
    if (!st) {
      this.waypoint.hidden = true;
      return;
    }
    this.beacon.position.set(st.spot.x, 2.9 + Math.sin(this.t * 5) * 0.22, st.spot.z);
    this.beacon.rotation.y = this.t * 2;
    // where is it, from behind the player's eyes?
    const p = new THREE.Vector3(st.spot.x, 2.2, st.spot.z).applyMatrix4(
      this.camera.matrixWorldInverse,
    );
    const half = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const inView = p.z < -0.5 && Math.abs(p.x / -p.z) < half * this.camera.aspect * 0.92;
    this.waypoint.hidden = inView;
    if (inView) return;
    const side = p.x >= 0 ? 'right' : 'left';
    const text = side === 'right' ? `${st.def.label} ▶` : `◀ ${st.def.label}`;
    if (this.waypoint.textContent !== text) this.waypoint.textContent = text;
    if (this.waypoint.dataset['side'] !== side) this.waypoint.dataset['side'] = side;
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
    this.sky.lerp(this.skyGoal.setHex(SKY[Math.min(g.tier, SKY.length - 1)]), 1 - Math.exp(-dt));
    const night = clamp((g.tier - 3) / 4, 0, 1);
    const starMat = this.stars.material as THREE.PointsMaterial;
    starMat.opacity = damp(starMat.opacity, night, 1, dt);
    for (const c of this.clouds) {
      const a = (c.userData['angle'] += dt * 0.012);
      const r = c.userData['radius'] as number;
      c.position.x = Math.cos(a) * r;
      c.position.z = Math.sin(a) * r - 2;
      const m = c.userData['mat'] as THREE.MeshBasicMaterial;
      m.opacity = 1 - night * 0.55;
      // clouds take a little of the sky's colour, so they darken with the evening
      m.color.setHex(0xffffff).lerp(this.sky, 0.12 + night * 0.35);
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
    const yaw = this.facing();
    this.burst(this.pos.x - Math.sin(yaw) * 2.6, 1.2, this.pos.z - Math.cos(yaw) * 2.6, n);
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
    // the page these float up is not in the headset, and the cash is on the status board anyway
    if (this.vr.active) return;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    this.addFloater(text, ((v.x + 1) / 2) * w, clamp(((1 - v.y) / 2) * h, 90, h - 60), kind);
  }

  /** Text about something that happened to you: floats up in the middle of your view. */
  private hudFloater(text: string, kind: string) {
    if (this.vr.active) {
      this.vr.note(text);
      return;
    }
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
    const buzz = g.caffeineShakes && !this.calm;
    // feet bob, wheels glide, hover-hips float
    const hovering = legs >= 4;
    this.hover = damp(this.hover, hovering ? 0.38 : 0, 4, dt);
    if (this.vr.active) {
      // the headset is the head: all the world does is carry the play space about (no bob, no shake)
      this.vr.place(this.pos.x, this.hover + this.jumpY, this.pos.z, this.yaw);
      return;
    }
    const bobAmount = legs >= 3 || this.calm || this.jumpY > 0 ? 0 : this.walkBlend;
    const bobY =
      Math.sin(this.bobPhase * 2) * 0.05 * bobAmount + (hovering ? Math.sin(this.t * 2) * 0.04 : 0);
    const roll =
      Math.sin(this.bobPhase) * 0.012 * bobAmount + (buzz ? Math.sin(this.t * 41) * 0.006 : 0);
    cam.position.set(
      this.pos.x + (buzz ? Math.sin(this.t * 53) * 0.012 : 0),
      EYE_HEIGHT + this.hover + bobY + this.jumpY - this.landDip * 0.09,
      this.pos.z,
    );
    cam.rotation.set(this.pitch, this.yaw, roll);

    // going fast (or being over-caffeinated) stretches the view
    const speedy = this.calm ? 0 : this.walkBlend * clamp((g.walkMult - 1) * 5, 0, 14);
    const fov = this.fovBase + speedy + (buzz ? 5 : 0);
    if (Math.abs(cam.fov - fov) > 0.05) {
      cam.fov = damp(cam.fov, fov, 6, dt);
      cam.updateProjectionMatrix();
    }
  }
}
