import * as THREE from 'three';
import {
  ACHIEVEMENTS,
  BASE_WALK_SPEED,
  COFFEE_SPOT,
  MODELS,
  ProducerId,
  SPOT_OFFSET,
  STATIONS,
  Stage,
  StationDef,
  StationId,
} from './content';
import { fmt } from './format';
import { Game, GameEvent } from './game';
import { ball, box, clamp, damp, glow, label, Label, mat, torus } from './helpers';
import { PlayerRig, Pose } from './player';
import {
  clutter,
  cloud,
  codeDesk,
  coderBot,
  CoffeeProp,
  coffeeMachine,
  droneBot,
  fire,
  gpuRack,
  investor,
  island,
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

export interface WorldHooks {
  onEvent(e: GameEvent): void;
  /** called a few times a second so the HUD can refresh */
  onRefresh(): void;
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
}

const SIGN_COLORS: Record<StationId, string> = {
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
const BOUNDS = { x: 15.5, zMin: -8.5, zMax: 6.5 };
const MEOWS = ['meow', 'mrrp?', 'prrrt', '…', 'MEOW.', '*judges you*'];
const CAM_OFFSET = new THREE.Vector3(0, 17, 21);

/** Everything three.js: the office, the player, the bots, and the per-frame loop that drives the game. */
export class World {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(40, 1, 0.5, 500);
  private raycaster = new THREE.Raycaster();
  private resizeObserver: ResizeObserver;
  private raf = 0;
  private last = 0;
  private t = 0;
  private refreshIn = 0;
  private disposers: (() => void)[] = [];

  private rig = new PlayerRig();
  private pos = new THREE.Vector3(-5, 0, 2.5);
  private facing = 0;
  private target: THREE.Vector3 | null = null;
  private marker: THREE.Mesh;
  private keys = new Set<string>();
  private pointerDown = false;
  private implantKey = '';

  private stations: StationRig[] = [];
  private lab!: LabProp;
  private bots: Record<BotKind, Slot[]> = { coder: [], tester: [], drone: [] };
  private racks: { prop: RackProp; grow: number }[] = [];
  private countLabels!: Record<ProducerId, Label>;
  private vcProp: Prop;
  private coffee: CoffeeProp;
  private cat: Prop;
  private catTarget = new THREE.Vector3(4, 0, 3);
  private catHop = 0;
  private catCooldown = 0;
  private auraRing: THREE.Mesh;

  private clouds: THREE.Group[] = [];
  private stars!: THREE.Points;
  private sun!: THREE.Mesh;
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

  constructor(
    private canvas: HTMLCanvasElement,
    private overlay: HTMLElement,
    private game: Game,
    private sfx: Sfx,
    private hooks: WorldHooks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.scene.background = this.sky;

    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9a6ff, 1.5));
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.2);
    sun.position.set(9, 20, 12);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, {
      left: -22,
      right: 22,
      top: 18,
      bottom: -18,
      near: 1,
      far: 60,
    });
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    this.scene.add(island(), clutter());
    this.buildSky();
    this.buildStations();
    this.buildLabels();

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

    this.vcProp = investor();
    this.vcProp.group.visible = false;
    this.scene.add(this.vcProp.group);

    this.coffee = coffeeMachine();
    this.coffee.group.position.set(COFFEE_SPOT.x, 0, COFFEE_SPOT.z);
    this.coffee.group.rotation.y = 0.5;
    this.scene.add(this.coffee.group);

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

    this.scene.add(this.rig.root);
    this.lab.setTier(game.tier);
    this.appsSeen = game.apps;

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement!);
    this.resize();
    this.bindInput();
  }

  // ---------------------------------------------------------------- construction

  private buildSky() {
    const spots: [number, number, number][] = [
      [-26, -9, -32],
      [4, -13, -44],
      [30, -8, -30],
      [-34, -5, -6],
      [34, -6, 2],
      [-12, -16, -52],
      [20, -18, -58],
      [-30, -12, 14],
      [28, -14, 16],
    ];
    for (const [x, y, z] of spots) {
      const c = cloud();
      c.position.set(x, y, z);
      c.scale.setScalar(0.9 + Math.random() * 0.8);
      this.clouds.push(c);
      this.scene.add(c);
    }
    const geo = new THREE.BufferGeometry();
    const pts = new Float32Array(900 * 3);
    for (let i = 0; i < 900; i++) {
      const v = new THREE.Vector3().randomDirection().multiplyScalar(180 + Math.random() * 60);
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

    this.sun = new THREE.Mesh(
      new THREE.IcosahedronGeometry(7, 2),
      new THREE.MeshBasicMaterial({ color: 0xffe066 }),
    );
    this.sun.position.set(-40, -14, -70);
    this.scene.add(this.sun);
    this.dyson = new THREE.Mesh(
      new THREE.IcosahedronGeometry(9.5, 1),
      new THREE.MeshBasicMaterial({ color: 0x4dd8ff, wireframe: true }),
    );
    this.dyson.position.copy(this.sun.position);
    this.dyson.visible = false;
    this.scene.add(this.dyson);

    // a ring of orbiting server boxes around the whole island
    const ring = torus(31, 0.12, new THREE.MeshBasicMaterial({ color: 0xb197fc }));
    ring.rotation.x = Math.PI / 2;
    ring.castShadow = false;
    this.orbital.add(ring);
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const sat = new THREE.Group();
      sat.add(
        box(1.4, 0.9, 0.9, mat(0x343a55)),
        box(2.8, 0.06, 0.7, glow(0x4dd8ff, 0.8)),
        ball(0.14, glow(0x69db7c, 2), 0, 0.5, 0, 0),
      );
      sat.position.set(Math.cos(a) * 31, 0, Math.sin(a) * 31);
      sat.rotation.y = -a;
      this.orbital.add(sat);
    }
    this.orbital.position.set(0, -7, -2);
    this.orbital.rotation.z = 0.12;
    this.orbital.visible = false;
    this.scene.add(this.orbital);
  }

  private buildStations() {
    const makers: Record<StationId, () => Prop> = {
      code: codeDesk,
      test: testBench,
      lab: modelLab,
      ship: shipPad,
    };
    for (const def of STATIONS) {
      const prop = makers[def.id]();
      prop.group.position.set(def.x, 0, def.z);
      this.scene.add(prop.group);
      if (def.id === 'lab') this.lab = prop as LabProp;

      const sign = label(def.label, SIGN_COLORS[def.id], '#1b1b2f', 1.15);
      sign.sprite.position.set(def.x, def.id === 'ship' ? 5.0 : 4.3, def.z);
      this.scene.add(sign.sprite);

      const spot = new THREE.Vector3(def.x, 0, def.z + SPOT_OFFSET);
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
        new THREE.BoxGeometry(4, 4.5, 4.4),
        new THREE.MeshBasicMaterial({ visible: false }),
      );
      hit.position.set(def.x, 2.2, def.z + 0.7);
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
      coder: make(-11, 2.3, 2.4, '#63e6be'),
      tester: make(-3.6, 2.3, -0.6, '#ffc078'),
      drone: make(10, 6.4, -3, '#fcc2d7'),
      rack: make(-10.5, 3.4, -10.2, '#d0bfff'),
    };
  }

  private botHome(kind: BotKind, i: number, out: THREE.Vector3) {
    if (kind === 'coder') out.set(-13 + (i % 4) * 1.3, 0, 0.6 + Math.floor(i / 4) * 1.4);
    else if (kind === 'tester') out.set(-5.6 + (i % 4) * 1.3, 0, -2.2 + Math.floor(i / 4) * 1.3);
    else {
      const a = (i / MAX_BOTS_SHOWN) * Math.PI * 2 + this.t * 0.45;
      const r = 2.7 + (i % 2) * 0.9;
      out.set(
        10 + Math.cos(a) * r,
        3.3 + (i % 3) * 0.55 + Math.sin(this.t * 2 + i) * 0.2,
        -3 + Math.sin(a) * r,
      );
    }
    return out;
  }

  // ---------------------------------------------------------------- input

  private bindInput() {
    const on = <K extends keyof WindowEventMap>(
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      target: EventTarget = window,
    ) => {
      target.addEventListener(type, fn as EventListener);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
    };
    const moveKeys = new Set([
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]);
    on('keydown', (e) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (moveKeys.has(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      } else if (e.code === 'Space') {
        e.preventDefault();
        if (!e.repeat) this.tap();
      } else if (e.code.startsWith('Digit')) {
        const st = STATIONS[Number(e.code.slice(5)) - 1];
        if (st) this.goTo(st.id);
      }
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => this.keys.clear());

    on(
      'pointerdown',
      (e) => {
        if (e.button !== 0) return;
        this.pointerDown = true;
        this.pointerAt(e, true);
      },
      this.canvas,
    );
    on(
      'pointermove',
      (e) => {
        if (this.pointerDown) this.pointerAt(e, false);
      },
      this.canvas,
    );
    on('pointerup', () => (this.pointerDown = false));
  }

  private pointerAt(e: PointerEvent, isDown: boolean) {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    if (isDown) {
      const hits = this.raycaster.intersectObjects(this.stations.map((s) => s.hit));
      if (hits.length) {
        const st = this.stations.find((s) => s.hit === hits[0].object)!;
        if (this.game.station === st.def.id) this.tap();
        else this.goTo(st.def.id);
        return;
      }
    }
    const ground = new THREE.Vector3();
    if (this.raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), ground)) {
      ground.x = clamp(ground.x, -BOUNDS.x, BOUNDS.x);
      ground.z = clamp(ground.z, BOUNDS.zMin, BOUNDS.zMax);
      this.target = ground;
    }
  }

  /** Walk to a station (HUD buttons and number keys use this). */
  goTo(id: StationId) {
    this.target = this.stations.find((s) => s.def.id === id)!.spot.clone();
  }

  /** One mash of the keyboard. */
  tap() {
    if (this.game.tap()) {
      this.rig.squash();
      this.sfx.clack();
    }
  }

  // ---------------------------------------------------------------- loop

  start() {
    this.last = performance.now();
    const frame = (now: number) => {
      this.raf = requestAnimationFrame(frame);
      let dt = (now - this.last) / 1000;
      this.last = now;
      if (dt > 0.25) {
        // the tab was in the background: let the bots catch up quietly
        this.fastForward(Math.min(dt, 2 * 3600));
        dt = 0.016;
      }
      this.update(dt);
      this.renderer.render(this.scene, this.camera);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Runs the economy without rendering (background tab, or time away between sessions). */
  fastForward(seconds: number) {
    const before = this.game.cash;
    for (let left = seconds; left > 0; left -= 0.5) this.game.tick(Math.min(0.5, left));
    for (const e of this.game.events) {
      if (e.kind === 'tier') this.lab.setTier(e.tier);
      if (e.kind === 'tier' || e.kind === 'achievement' || e.kind === 'win') this.hooks.onEvent(e);
    }
    this.game.events.length = 0;
    this.appsSeen = this.game.apps;
    if (seconds > 20 && this.game.cash > before) {
      this.hooks.onEvent({
        kind: 'toast',
        text: `💤 While you were away the bots made $${fmt(this.game.cash - before)}.`,
        tone: 'good',
      });
    }
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    for (const d of this.disposers) d();
    this.renderer.dispose();
  }

  private resize() {
    const el = this.canvas.parentElement!;
    const w = el.clientWidth || 1;
    const h = el.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private update(dt: number) {
    const g = this.game;
    this.t += dt;
    const pose = this.updatePlayer(dt);
    g.tick(dt);
    this.handleEvents();

    this.rig.update(dt, pose, g.caffeine > 0 ? 1 : 0);
    const key = Object.values(g.implants).join();
    if (key !== this.implantKey) {
      if (this.implantKey) this.burst(this.pos.x, 1.4, this.pos.z, 30);
      this.implantKey = key;
      this.rig.setImplants(g.implants);
    }

    this.updateStations(dt);
    this.updateBots(dt);
    this.updateSideThings(dt);
    this.updateSky(dt);
    this.updateParticles(dt);
    this.updateCamera(dt);

    this.refreshIn -= dt;
    if (this.refreshIn <= 0) {
      this.refreshIn = 0.12;
      this.hooks.onRefresh();
    }
  }

  private updatePlayer(dt: number): Pose {
    const g = this.game;
    const speed = BASE_WALK_SPEED * g.walkMult;
    const k = this.keys;
    let mx =
      (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) -
      (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let mz =
      (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0) - (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0);
    let moving = false;
    const before = this.pos.clone();
    if (mx || mz) {
      const len = Math.hypot(mx, mz);
      mx /= len;
      mz /= len;
      this.pos.x += mx * speed * dt;
      this.pos.z += mz * speed * dt;
      this.facing = Math.atan2(mx, mz);
      this.target = null;
      moving = true;
    } else if (this.target) {
      const dx = this.target.x - this.pos.x;
      const dz = this.target.z - this.pos.z;
      const len = Math.hypot(dx, dz);
      if (len <= speed * dt) {
        this.pos.copy(this.target);
        this.target = null;
      } else {
        this.pos.x += (dx / len) * speed * dt;
        this.pos.z += (dz / len) * speed * dt;
        this.facing = Math.atan2(dx, dz);
        moving = true;
      }
    }
    this.pos.x = clamp(this.pos.x, -BOUNDS.x, BOUNDS.x);
    this.pos.z = clamp(this.pos.z, BOUNDS.zMin, BOUNDS.zMax);
    g.walked(before.distanceTo(this.pos));

    this.marker.visible = !!this.target;
    if (this.target) {
      this.marker.position.set(this.target.x, 0.03, this.target.z);
      this.marker.scale.setScalar(1 + Math.sin(this.t * 10) * 0.15);
    }

    let at: StationRig | null = null;
    if (!moving) at = this.stations.find((s) => s.spot.distanceTo(this.pos) < 1.2) ?? null;
    if (at) {
      // settle onto the spot and face the station
      this.pos.x = damp(this.pos.x, at.spot.x, 12, dt);
      this.pos.z = damp(this.pos.z, at.spot.z, 12, dt);
      this.facing = Math.PI;
    }
    g.station = at?.def.id ?? null;

    this.rig.root.position.copy(this.pos);
    let diff = this.facing - this.rig.root.rotation.y;
    diff = Math.atan2(Math.sin(diff), Math.cos(diff));
    this.rig.root.rotation.y += diff * (1 - Math.exp(-14 * dt));
    return moving ? 'walk' : at ? 'work' : 'idle';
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
          this.floater('🧯 FIXED! +$' + fmt(e.reward), this.pos.x, 3, this.pos.z, 'good');
          this.burst(this.pos.x, 2, this.pos.z, 24);
          break;
        case 'vc':
          this.sfx.cash();
          this.floater('💰 +$' + fmt(e.amount), this.pos.x, 3.2, this.pos.z, 'big');
          this.burst(this.pos.x, 2, this.pos.z, 40);
          break;
        case 'vc-spawn':
          this.sfx.ding();
          break;
        case 'coffee':
          this.sfx.fixed();
          this.floater('☕ CAFFEINATED!', this.pos.x, 3.2, this.pos.z, 'big');
          break;
        case 'tier': {
          this.lab.setTier(e.tier);
          this.sfx.fanfare();
          const lab = this.lab.group.position;
          this.burst(lab.x, 3, lab.z, 80);
          this.floater('🧠 ' + MODELS[e.tier].name + '!', lab.x, 5, lab.z, 'big');
          break;
        }
        case 'achievement': {
          this.sfx.fixed();
          const a = ACHIEVEMENTS.find((x) => x.id === e.id);
          if (a) this.floater('🏆 ' + a.name, this.pos.x, 3.6, this.pos.z, 'good');
          break;
        }
        case 'buy':
          this.sfx.buy();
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
    const makers: Record<BotKind, () => Prop> = {
      coder: coderBot,
      tester: testerBot,
      drone: droneBot,
    };
    const stageOf: Record<BotKind, Stage> = { coder: 'code', tester: 'test', drone: 'ship' };
    for (const kind of ['coder', 'tester', 'drone'] as BotKind[]) {
      const slots = this.bots[kind];
      const want = Math.min(g.counts[kind], MAX_BOTS_SHOWN);
      while (slots.length < want) {
        const prop = makers[kind]();
        prop.group.scale.setScalar(0.01);
        this.scene.add(prop.group);
        slots.push({ prop, grow: 0 });
        this.botHome(kind, slots.length - 1, home);
        this.burst(home.x, home.y + 1, home.z, 10);
      }
      const activity =
        g.incident?.stage === stageOf[kind] ? 0.05 : this.stageActivity(stageOf[kind]);
      slots.forEach((slot, i) => {
        slot.grow = damp(slot.grow, i < want ? 1 : 0, 8, dt);
        // overshoot a little so new bots pop in
        slot.prop.group.scale.setScalar(
          Math.max(0.01, slot.grow * (1 + 0.25 * Math.sin(slot.grow * Math.PI))),
        );
        this.botHome(kind, i, home);
        slot.prop.group.position.copy(home);
        if (kind === 'drone') slot.prop.group.rotation.y = this.t * 0.45 + i;
        else if (kind === 'coder') slot.prop.group.rotation.y = Math.PI * 0.85;
        slot.prop.update(dt, this.t, activity);
      });
      this.setCount(kind, g.counts[kind]);
    }

    const wantRacks = Math.min(g.counts.rack, MAX_RACKS_SHOWN);
    while (this.racks.length < wantRacks) {
      const prop = gpuRack();
      const i = this.racks.length;
      prop.group.position.set(-10.5 + i * 1.75, 0, -10.2);
      prop.group.scale.setScalar(0.01);
      this.scene.add(prop.group);
      this.racks.push({ prop, grow: 0 });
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
    if (g.coffeeReady && Math.hypot(COFFEE_SPOT.x - this.pos.x, COFFEE_SPOT.z - this.pos.z) < 2.1)
      g.drinkCoffee();

    // brain aura ring under the player
    const aura = g.implants.brain > 0;
    this.auraRing.visible = aura;
    if (aura) {
      this.auraRing.position.set(this.pos.x, 0.04, this.pos.z);
      const s = (0.7 + g.implants.brain * 0.25) * (1 + Math.sin(this.t * 3) * 0.06);
      this.auraRing.scale.setScalar(s);
      this.auraRing.rotation.z += dt;
    }

    // the cat goes where it pleases
    const cat = this.cat.group.position;
    const dx = this.catTarget.x - cat.x;
    const dz = this.catTarget.z - cat.z;
    const d = Math.hypot(dx, dz);
    if (d < 0.3) this.catTarget.set(-9 + Math.random() * 21, 0, -1 + Math.random() * 7);
    else {
      cat.x += (dx / d) * 1.3 * dt;
      cat.z += (dz / d) * 1.3 * dt;
      this.cat.group.rotation.y = damp(this.cat.group.rotation.y, Math.atan2(dx, dz), 3, dt);
    }
    this.catHop = damp(this.catHop, 0, 3, dt);
    this.catCooldown -= dt;
    if (this.catCooldown <= 0 && Math.hypot(cat.x - this.pos.x, cat.z - this.pos.z) < 1.1) {
      this.catCooldown = 2.5;
      this.catHop = 1;
      g.boopCat();
      this.sfx.ding();
      this.floater(
        '🐈 ' + MEOWS[Math.floor(Math.random() * MEOWS.length)],
        cat.x,
        1.6,
        cat.z,
        'plain',
      );
    }
    this.cat.update(dt, this.t, this.catHop);
  }

  private updateSky(dt: number) {
    const g = this.game;
    this.sky.lerp(new THREE.Color(SKY[Math.min(g.tier, SKY.length - 1)]), 1 - Math.exp(-dt));
    const night = clamp((g.tier - 3) / 4, 0, 1);
    const starMat = this.stars.material as THREE.PointsMaterial;
    starMat.opacity = damp(starMat.opacity, night, 1, dt);
    for (const c of this.clouds) {
      c.position.x += dt * 0.5;
      if (c.position.x > 48) c.position.x = -48;
      (c.userData['mat'] as THREE.Material).opacity = 1 - night * 0.85;
    }
    this.orbital.visible = g.owned.has('orbital');
    this.orbital.rotation.y += dt * 0.06;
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
        this.floater('+$' + fmt(shipped * g.appValue), 10, 4.2, -3, 'cash');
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

  /** A bit of text that floats up from a point in the world and fades. */
  private floater(
    text: string,
    x: number,
    y: number,
    z: number,
    kind: 'cash' | 'good' | 'big' | 'plain',
  ) {
    if (document.hidden || this.overlay.childElementCount > 14) return;
    const v = new THREE.Vector3(x, y, z).project(this.camera);
    const el = document.createElement('div');
    el.className = 'floater ' + kind;
    el.textContent = text;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    // keep the text on screen even when its source is near (or past) an edge
    el.style.left =
      clamp(((v.x + 1) / 2) * w, Math.min(130, w / 2), Math.max(w - 130, w / 2)) + 'px';
    el.style.top = clamp(((1 - v.y) / 2) * h, 90, h - 60) + 'px';
    el.addEventListener('animationend', () => el.remove());
    this.overlay.appendChild(el);
  }

  private updateCamera(dt: number) {
    const cam = this.camera;
    // pull back on tall screens so the action still fits, and follow the player more closely
    const fit = clamp(1.8 / cam.aspect, 1.05, 1.5);
    const dist = CAM_OFFSET.length() * fit;
    const halfWidth = dist * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect;
    const follow = clamp((17 - halfWidth) / 14, 0.12, 1);
    const fx = this.pos.x * follow;
    const fz = -1.4 + this.pos.z * 0.2;
    const lambda = 4;
    cam.position.x = damp(cam.position.x, fx + CAM_OFFSET.x * fit, lambda, dt);
    cam.position.y = damp(cam.position.y, CAM_OFFSET.y * fit, lambda, dt);
    cam.position.z = damp(cam.position.z, fz + CAM_OFFSET.z * fit, lambda, dt);
    cam.lookAt(cam.position.x, 0, cam.position.z - CAM_OFFSET.z * fit);
  }
}
