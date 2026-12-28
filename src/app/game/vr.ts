import * as THREE from 'three';
import { Stage } from './content';
import { fmt, money } from './format';
import { Game } from './game';
import { box, clamp, damp, mat } from './helpers';

/** One thing for sale, as the shop panel in the headset lists it. */
export interface VrItem {
  emoji: string;
  title: string;
  note: string;
  cost: string;
  /** affordable (and not full, or locked) right now */
  can: boolean;
  buy?: () => void;
}
export interface VrSection {
  title: string;
  items: VrItem[];
}

/** What the headset asks of the world. */
export interface VrHost {
  /** a snap turn, in radians (positive is to the left) */
  turn(dYaw: number): void;
  /** a trigger pulled while pointing into the world */
  click(origin: THREE.Vector3, dir: THREE.Vector3): void;
  mash(): void;
  judge(good: boolean): void;
  /** the one line of advice the flat HUD would be showing */
  hint(): string;
  shop(): VrSection[];
  /** where the player is needed next, if anywhere */
  next(): { label: string; x: number; z: number } | null;
  /** the headset was put on, or taken off */
  changed(active: boolean): void;
}

/**
 * The office was built around eyes 1.95 m up; a headset's are wherever the wearer's are. Scaling
 * the wearer up a little puts a standing player at about the height the room was drawn for.
 */
const SCALE = 1.2;
/** with no floor to measure from, guess a standing height */
const GUESS_EYE = 1.6;
const SNAP_TURN = Math.PI / 6;
const STICK_DEAD = 0.15;
/** how long both grips must be held to leave */
const EXIT_HOLD = 1.5;
const FONT = 'ui-rounded, "Arial Rounded MT Bold", "Trebuchet MS", system-ui, sans-serif';
const INK = '#1b1b2f';
const STAGES: { id: Stage; emoji: string; name: string }[] = [
  { id: 'code', emoji: '✨', name: 'BUILD' },
  { id: 'test', emoji: '🧪', name: 'TEST' },
  { id: 'ship', emoji: '🚀', name: 'SHIP' },
];

// the xr-standard gamepad layout
const TRIGGER = 0;
const GRIP = 1;
const FACE_LOW = 4; // A or X
const FACE_HIGH = 5; // B or Y

interface Button {
  /** the same from one drawing to the next, so a resting ray keeps its place */
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  act: () => void;
}

/** A flat board in the world with a canvas for a face: the only kind of screen a headset has. */
class Panel {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly texture: THREE.CanvasTexture;
  readonly mesh: THREE.Mesh;
  buttons: Button[] = [];

  constructor(
    readonly w: number,
    readonly h: number,
    width: number,
    order: number,
  ) {
    this.canvas.width = w;
    this.canvas.height = h;
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, (width * h) / w),
      // drawn over the world, so a desk never swallows the price list
      new THREE.MeshBasicMaterial({
        map: this.texture,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    this.mesh.renderOrder = order;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** the button under a point on the board, given as the UV a ray hit */
  at(uv: THREE.Vector2): Button | undefined {
    const x = uv.x * this.w;
    const y = (1 - uv.y) * this.h;
    return this.buttons.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
  }

  dispose() {
    this.texture.dispose();
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

function fill(
  ctx: CanvasRenderingContext2D,
  color: string,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fill();
}

function ellipsis(ctx: CanvasRenderingContext2D, text: string, max: number): string {
  if (ctx.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(t + '…').width > max) t = t.slice(0, -1);
  return t.trimEnd() + '…';
}

function wrap(ctx: CanvasRenderingContext2D, text: string, max: number, lines: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > max) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  if (out.length > lines) {
    out.length = lines;
    out[lines - 1] = ellipsis(ctx, out[lines - 1] + ' …', max);
  }
  return out;
}

interface Hand {
  ray: THREE.Group;
  grip: THREE.Group;
  line: THREE.Line;
  source: XRInputSource | null;
  trigger: boolean;
  low: boolean;
  high: boolean;
  /** the stick has been flicked and has not come back to the middle yet */
  flicked: boolean;
  /** what the ray is resting on, in the big panel */
  hover: Button | undefined;
}

/**
 * The game in a headset (WebXR: a Meta Quest's browser, or a PC headset through Chrome).
 *
 * Nothing on the flat page can be seen from in there, so this draws its own: a status board that
 * floats below the line of sight, and a bigger panel for the shop and for judging the model's
 * answers. The controllers each cast a ray: pull the trigger on a station to walk to it, on the
 * floor to walk there, on a price to pay it.
 *
 *   left stick      walk (the way you are looking)
 *   right stick     turn in steps; scroll the shop; thumbs down and up while judging
 *   either trigger  point and click; at a station, mash
 *   A or X          mash (away from a station: jump)
 *   B or Y          the shop
 *   both grips      hold to leave VR
 */
export class Vr {
  /** the wearer's play space: the world moves this, the headset moves the camera inside it */
  readonly rig = new THREE.Group();
  /** left stick, for the world to walk with */
  readonly move = { fwd: 0, strafe: 0 };
  /** resolves once: whether this browser has a headset to offer */
  readonly supported: Promise<boolean>;

  private session: XRSession | null = null;
  private floorless = false;
  private hands: Hand[] = [];
  private hud = new Panel(1024, 448, 0.9, 1001);
  private board = new Panel(1024, 1024, 1.05, 1000);
  private raycaster = new THREE.Raycaster();
  private hudYaw = 0;
  private hudChasing = true;
  private hudIn = 0;
  private boardIn = 0;
  private boardMode: 'shop' | 'judge' | null = null;
  private shopOpen = false;
  private scroll = 0;
  private scrollMax = 0;
  private exitHeld = 0;
  private notes: { text: string; until: number }[] = [];
  private now = 0;
  private v = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private q = new THREE.Quaternion();

  constructor(
    private renderer: THREE.WebGLRenderer,
    private camera: THREE.PerspectiveCamera,
    private game: Game,
    private host: VrHost,
  ) {
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    this.supported = xr
      ? xr.isSessionSupported('immersive-vr').catch(() => false)
      : Promise.resolve(false);
    renderer.xr.enabled = true;
    this.rig.add(camera, this.hud.mesh, this.board.mesh);
    for (let i = 0; i < 2; i++) {
      const ray = renderer.xr.getController(i);
      const grip = renderer.xr.getControllerGrip(i);
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([
          new THREE.Vector3(0, 0, 0),
          new THREE.Vector3(0, 0, -1),
        ]),
        new THREE.LineBasicMaterial({
          color: 0xffffff,
          transparent: true,
          opacity: 0.7,
          depthTest: false,
        }),
      );
      line.renderOrder = 1002;
      line.frustumCulled = false;
      ray.add(line);
      // a mitten on the end of a hoodie sleeve: enough to know where your hands are
      const mitt = new THREE.Group();
      mitt.add(
        box(0.07, 0.035, 0.1, mat(0xffd3a8), 0, 0, -0.04),
        box(0.075, 0.06, 0.12, mat(0x7c5cff), 0, 0, 0.07),
      );
      mitt.traverse((o) => (o.castShadow = false));
      grip.add(mitt);
      const hand: Hand = {
        ray,
        grip,
        line,
        source: null,
        trigger: false,
        low: false,
        high: false,
        flicked: false,
        hover: undefined,
      };
      ray.addEventListener('connected', (e) => (hand.source = e.data));
      ray.addEventListener('disconnected', () => (hand.source = null));
      ray.visible = grip.visible = false;
      this.rig.add(ray, grip);
      this.hands.push(hand);
    }
    renderer.xr.addEventListener('sessionend', () => this.ended());
  }

  get active() {
    return this.session !== null && this.renderer.xr.isPresenting;
  }

  /** Put the headset on. Must be called from a click: browsers only start VR on a gesture. */
  async enter() {
    if (this.session) return;
    const xr = (navigator as Navigator & { xr?: XRSystem }).xr;
    if (!xr) throw new Error('This browser has no WebXR.');
    const session = await xr.requestSession('immersive-vr', {
      optionalFeatures: ['local-floor'],
    });
    const features = (session as XRSession & { enabledFeatures?: string[] }).enabledFeatures;
    this.floorless = !!features && !features.includes('local-floor');
    this.renderer.xr.setReferenceSpaceType(this.floorless ? 'local' : 'local-floor');
    await this.renderer.xr.setSession(session);
    this.session = session;
    this.shopOpen = false;
    this.boardMode = null;
    this.exitHeld = 0;
    this.hudChasing = true;
    this.hudIn = this.boardIn = 0;
    this.notes = [];
    this.hud.mesh.visible = true;
    this.host.changed(true);
    this.note('🥽 Left stick walks · point and pull a trigger · B or Y for the shop');
  }

  /** Take the headset off (the session ends a moment later, and tidies up when it does). */
  exit() {
    this.session?.end().catch(() => {});
  }

  private ended() {
    if (!this.session) return;
    this.session = null;
    this.move.fwd = this.move.strafe = 0;
    this.hud.mesh.visible = this.board.mesh.visible = false;
    for (const h of this.hands) h.ray.visible = h.grip.visible = false;
    this.rig.position.set(0, 0, 0);
    this.rig.rotation.set(0, 0, 0);
    this.rig.scale.setScalar(1);
    this.rig.updateMatrixWorld(true);
    this.host.changed(false);
  }

  /** Where the rig goes: the world's idea of where the player's feet are, and which way is forward. */
  place(x: number, y: number, z: number, yaw: number) {
    this.rig.position.set(x, y + (this.floorless ? GUESS_EYE * SCALE : 0), z);
    this.rig.rotation.set(0, yaw, 0);
    this.rig.scale.setScalar(SCALE);
  }

  /** which way the wearer is looking, as a world yaw: walking forward goes that way */
  heading() {
    this.camera.getWorldDirection(this.v);
    return Math.atan2(-this.v.x, -this.v.z);
  }

  /** how far the head is from the middle of the play space, in the world, for a rig turned to `yaw` */
  headOffset(yaw: number, out: { x: number; z: number }) {
    const x = this.camera.position.x * SCALE;
    const z = this.camera.position.z * SCALE;
    out.x = x * Math.cos(yaw) + z * Math.sin(yaw);
    out.z = -x * Math.sin(yaw) + z * Math.cos(yaw);
    return out;
  }

  /** A line of news for the status board: what the flat HUD would float past or toast. */
  note(text: string) {
    if (!this.session) return;
    this.notes = [...this.notes.slice(-2), { text, until: this.now + 5 }];
    this.hudIn = 0;
  }

  /** A buzz in both hands. */
  pulse(strength: number, ms: number) {
    for (const h of this.hands) {
      const pad = h.source?.gamepad as
        (Gamepad & { hapticActuators?: { pulse?(v: number, ms: number): unknown }[] }) | undefined;
      try {
        pad?.hapticActuators?.[0]?.pulse?.(clamp(strength, 0, 1), ms);
      } catch {}
    }
  }

  dispose() {
    this.exit();
    this.hud.dispose();
    this.board.dispose();
  }

  // ---------------------------------------------------------------- every frame

  update(dt: number) {
    if (!this.active) return;
    this.now += dt;
    this.notes = this.notes.filter((n) => n.until > this.now);
    this.rig.updateMatrixWorld(true);

    const mode = this.shopOpen ? 'shop' : this.game.card ? 'judge' : null;
    if (mode !== this.boardMode) {
      if (!this.boardMode && mode) this.placeBoard();
      this.boardMode = mode;
      this.board.mesh.visible = !!mode;
      this.scroll = 0;
      this.boardIn = 0;
    }

    this.readHands(dt);
    this.placeHud(dt);

    this.hudIn -= dt;
    if (this.hudIn <= 0 || this.exitHeld > 0) {
      this.hudIn = 0.16;
      this.drawHud();
    }
    this.boardIn -= dt;
    if (this.boardMode && this.boardIn <= 0) {
      this.boardIn = 0.2;
      if (this.boardMode === 'shop') this.drawShop();
      else this.drawJudge();
    }
  }

  private readHands(dt: number) {
    let fwd = 0;
    let strafe = 0;
    let grips = 0;
    for (const h of this.hands) {
      const pad = h.source?.gamepad;
      h.ray.visible = h.grip.visible = !!h.source;
      if (!h.source || !pad) {
        h.hover = undefined;
        continue;
      }
      const down = (i: number) => (pad.buttons[i]?.value ?? 0) > 0.55 || !!pad.buttons[i]?.pressed;
      // a thumbstick reports on axes 2 and 3; a controller with only a touchpad uses 0 and 1
      const [ax, ay] =
        pad.axes.length >= 4 ? [pad.axes[2], pad.axes[3]] : [pad.axes[0] ?? 0, pad.axes[1] ?? 0];
      const left = h.source.handedness === 'left';

      // where is this hand pointing?
      h.ray.getWorldPosition(this.v);
      h.ray.getWorldQuaternion(this.q);
      this.v2.set(0, 0, -1).applyQuaternion(this.q);
      this.raycaster.set(this.v, this.v2);
      const hit = this.boardMode ? this.raycaster.intersectObject(this.board.mesh)[0] : undefined;
      const hover = hit?.uv ? this.board.at(hit.uv) : undefined;
      if (hover?.id !== h.hover?.id) this.boardIn = 0;
      h.hover = hover;
      h.line.scale.z = (hit ? hit.distance : 5) / SCALE;
      (h.line.material as THREE.LineBasicMaterial).color.setHex(hover ? 0xffd43b : 0xffffff);

      const trigger = down(TRIGGER);
      if (trigger && !h.trigger) {
        if (hit) {
          if (hover) {
            hover.act();
            this.pulse(0.3, 25);
            this.boardIn = 0;
          }
        } else this.host.click(this.v, this.v2);
      }
      h.trigger = trigger;

      const low = down(FACE_LOW);
      if (low && !h.low) this.host.mash();
      h.low = low;
      const high = down(FACE_HIGH);
      if (high && !h.high) this.toggleShop();
      h.high = high;
      if (down(GRIP)) grips++;

      if (left) {
        if (Math.hypot(ax, ay) > STICK_DEAD) {
          strafe += ax;
          fwd -= ay;
        }
      } else {
        if (this.boardMode === 'shop' && Math.abs(ay) > 0.3) {
          this.scroll = clamp(this.scroll + ay * 900 * dt, 0, this.scrollMax);
          this.boardIn = 0;
        }
        if (Math.abs(ax) < 0.3) h.flicked = false;
        else if (Math.abs(ax) > 0.65 && !h.flicked) {
          h.flicked = true;
          // while an answer is up, left and right are thumbs down and up, as on the keyboard
          if (this.boardMode === 'judge') this.host.judge(ax > 0);
          else this.host.turn(ax > 0 ? -SNAP_TURN : SNAP_TURN);
        }
      }
    }
    const len = Math.hypot(fwd, strafe);
    this.move.fwd = len > 1 ? fwd / len : fwd;
    this.move.strafe = len > 1 ? strafe / len : strafe;

    // the way out: squeeze both hands and keep squeezing
    if (grips >= 2) {
      this.exitHeld += dt;
      if (this.exitHeld >= EXIT_HOLD) {
        this.exitHeld = 0;
        this.exit();
      }
    } else this.exitHeld = 0;
  }

  private toggleShop() {
    this.shopOpen = !this.shopOpen;
    // opening it again puts it back in front of you, wherever you have wandered off to
    if (this.shopOpen) this.placeBoard();
  }

  /** the head's own yaw inside the play space */
  private headYaw() {
    this.v.set(0, 0, -1).applyQuaternion(this.camera.quaternion);
    return Math.atan2(-this.v.x, -this.v.z);
  }

  private placeBoard() {
    const yaw = this.headYaw();
    const p = this.camera.position;
    this.board.mesh.position.set(
      p.x - Math.sin(yaw) * 1.25,
      p.y + 0.12,
      p.z - Math.cos(yaw) * 1.25,
    );
    this.board.mesh.rotation.set(0, yaw, 0);
  }

  /**
   * The status board hangs below the line of sight and stays put while you look around; turn far
   * enough from it and it swings round to follow.
   */
  private placeHud(dt: number) {
    const yaw = this.headYaw();
    const off = Math.atan2(Math.sin(yaw - this.hudYaw), Math.cos(yaw - this.hudYaw));
    if (Math.abs(off) > 0.7) this.hudChasing = true;
    if (this.hudChasing) {
      this.hudYaw += off * (1 - Math.exp(-6 * dt));
      if (Math.abs(off) < 0.04) this.hudChasing = false;
    }
    const p = this.camera.position;
    const m = this.hud.mesh;
    m.position.set(
      damp(m.position.x, p.x - Math.sin(this.hudYaw) * 0.85, 8, dt),
      damp(m.position.y, p.y - 0.52, 8, dt),
      damp(m.position.z, p.z - Math.cos(this.hudYaw) * 0.85, 8, dt),
    );
    m.rotation.set(-0.5, this.hudYaw, 0, 'YXZ');
  }

  // ---------------------------------------------------------------- drawing

  private drawHud() {
    const g = this.game;
    const { ctx, w: W, h: H } = this.hud;
    ctx.clearRect(0, 0, W, H);
    fill(ctx, 'rgba(27,27,47,0.86)', 0, 0, W, H, 36);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    // the numbers
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 58px ${FONT}`;
    const cash = '💵 ' + money(g.cash);
    ctx.fillText(cash, 32, 58);
    let x = 32 + ctx.measureText(cash).width + 18;
    ctx.font = `700 28px ${FONT}`;
    if (g.apps >= 1) {
      ctx.fillStyle = '#8ce99a';
      ctx.fillText(`+${money(g.income)}/s`, x, 64);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#c5c9e8';
    const right: string[] = [];
    if (g.apps >= 1) right.push(`📱 ${fmt(g.appsPerMin)}/min`);
    if (g.labUnlocked) right.push(`🧠 ${g.model.name}`);
    ctx.fillText(ellipsis(ctx, right.join('   '), 470), W - 32, 60);

    // the pipeline: where the work is, and where you are wanted
    const next = this.host.next();
    const chipW = (W - 64 - 2 * 16) / 3;
    STAGES.forEach((s, i) => {
      const cx = 32 + i * (chipW + 16);
      const fire = g.incident?.stage === s.id;
      const here = g.station === s.id;
      const wanted = g.nextStop === s.id;
      fill(
        ctx,
        fire ? '#ff4d6d' : here ? '#4dd8ff' : wanted ? '#ffd43b' : 'rgba(255,255,255,0.12)',
        cx,
        104,
        chipW,
        86,
        20,
      );
      const dark = fire || here || wanted;
      ctx.textAlign = 'left';
      ctx.fillStyle = dark ? INK : '#ffffff';
      ctx.font = `900 32px ${FONT}`;
      ctx.fillText(`${fire ? '🔥' : s.emoji} ${s.name}`, cx + 16, 132);
      ctx.font = `700 22px ${FONT}`;
      ctx.fillStyle = dark ? INK : '#c5c9e8';
      const waitIn = s.id === 'test' ? g.inbox : s.id === 'ship' ? g.dock : 0;
      const waitOut = s.id === 'code' ? g.desk : s.id === 'test' ? g.outbox : 0;
      const bits: string[] = [];
      if (waitIn >= 1) bits.push(`📥 ${fmt(waitIn)}`);
      if (waitOut >= 1) bits.push(`📦 ${fmt(waitOut)}`);
      if (g.rates[s.id] > 0.05) bits.push(`⚡ ${fmt(g.rates[s.id])}/s`);
      if (g.bottleneck === s.id && !dark) bits.push('slowest');
      ctx.fillText(ellipsis(ctx, bits.join('  '), chipW - 28), cx + 16, 168);
    });

    // one banner: whatever is most urgent
    let banner = '';
    let bannerColor = '';
    let bar = -1;
    if (g.incident) {
      banner = `🚨 ${g.incident.text} Run to ${g.incident.stage.toUpperCase()} and mash! (${Math.ceil(g.incident.ttl)}s)`;
      bannerColor = '#ff4d6d';
      bar = g.incident.fix;
    } else if (g.vc) {
      banner = `💰 An investor is wandering the office! Bump into them (${Math.ceil(g.vc.ttl)}s)`;
      bannerColor = '#69db7c';
    } else if (g.training !== null && g.nextModel) {
      banner = `🧠 Training ${g.nextModel.name}… ${Math.floor(g.trainingProgress * 100)}%`;
      bannerColor = '#e599f7';
      bar = g.trainingProgress;
    } else if (g.bulbFlickering) {
      banner =
        g.station === 'bulb'
          ? '💡 Swapping the tube… mash!'
          : '💡 That light is flickering again: change the bulb';
      bannerColor = '#ffd43b';
      if (g.station === 'bulb') bar = g.bulbFix;
    } else if (g.caffeine > 0) {
      banner = `☕ CAFFEINE RUSH ${Math.ceil(g.caffeine)}s`;
      bannerColor = '#ffa94d';
    }
    let y = 206;
    if (banner) {
      fill(ctx, bannerColor, 32, y, W - 64, 56, 16);
      if (bar >= 0)
        fill(ctx, 'rgba(27,27,47,0.28)', 32, y + 46, (W - 64) * clamp(bar, 0, 1), 10, 5);
      ctx.fillStyle = INK;
      ctx.textAlign = 'left';
      ctx.font = `800 26px ${FONT}`;
      ctx.fillText(ellipsis(ctx, banner, W - 100), 50, y + 26);
      y += 68;
    }

    // what you are carrying
    if (g.hauling) {
      const full = g.laptopLoad >= g.laptopCap * 0.999;
      ctx.textAlign = 'left';
      ctx.font = `800 26px ${FONT}`;
      ctx.fillStyle = full ? '#ffd43b' : '#ffffff';
      const text = `💻 ${fmt(Math.floor(g.laptopLoad))}/${fmt(g.laptopCap)}`;
      ctx.fillText(text, 32, y + 20);
      const bx = 32 + ctx.measureText(text).width + 18;
      const bw = W - 32 - bx;
      fill(ctx, 'rgba(255,255,255,0.14)', bx, y + 8, bw, 24, 12);
      const code = clamp(g.laptop.code / g.laptopCap, 0, 1) * bw;
      const built = clamp(g.laptop.builds / g.laptopCap, 0, 1) * bw;
      if (code > 2) fill(ctx, '#69db7c', bx, y + 8, code, 24, 12);
      if (built > 2) fill(ctx, '#ffd43b', bx + code, y + 8, built, 24, 12);
      y += 46;
    }

    // advice, then the news
    const lines: { text: string; color: string }[] = [];
    let hint = this.host.hint();
    if (!hint && next && !g.station) hint = `👉 Next: ${next.label} ${this.arrowTo(next)}`;
    else if (hint && next && !g.station) hint += ' ' + this.arrowTo(next);
    ctx.font = `700 26px ${FONT}`;
    if (hint) for (const text of wrap(ctx, hint, W - 64, 2)) lines.push({ text, color: '#ffffff' });
    for (const n of [...this.notes].reverse()) lines.push({ text: n.text, color: '#c5c9e8' });
    ctx.font = `700 26px ${FONT}`;
    ctx.textAlign = 'left';
    for (const line of lines) {
      if (y + 34 > H - 44) break;
      ctx.fillStyle = line.color;
      ctx.fillText(ellipsis(ctx, line.text, W - 64), 32, y + 20);
      y += 36;
    }

    ctx.font = `600 20px ${FONT}`;
    ctx.fillStyle = 'rgba(197,201,232,0.7)';
    ctx.textAlign = 'center';
    ctx.fillText('B / Y: shop   ·   A / X: mash   ·   hold both grips: leave VR', W / 2, H - 24);

    if (this.exitHeld > 0) {
      fill(ctx, 'rgba(27,27,47,0.94)', 0, 0, W, H, 36);
      ctx.fillStyle = '#ffffff';
      ctx.font = `900 54px ${FONT}`;
      ctx.fillText('Leaving VR… keep holding', W / 2, H / 2 - 40);
      fill(ctx, 'rgba(255,255,255,0.16)', 162, H / 2 + 30, 700, 36, 18);
      fill(
        ctx,
        '#ffd43b',
        162,
        H / 2 + 30,
        Math.max(36, 700 * (this.exitHeld / EXIT_HOLD)),
        36,
        18,
      );
    }
    this.hud.texture.needsUpdate = true;
  }

  /** an arrow toward a spot in the world, as seen from inside the head */
  private arrowTo(spot: { x: number; z: number }) {
    this.camera.getWorldPosition(this.v);
    const want = Math.atan2(-(spot.x - this.v.x), -(spot.z - this.v.z));
    const have = this.heading();
    const off = Math.atan2(Math.sin(want - have), Math.cos(want - have));
    return Math.abs(off) < 0.5 ? '▲' : Math.abs(off) > 2.4 ? '▼' : off > 0 ? '◀' : '▶';
  }

  private hot(id: string) {
    return this.hands.some((h) => h.hover?.id === id);
  }

  private boardHead(title: string) {
    const { ctx, w: W, h: H } = this.board;
    ctx.clearRect(0, 0, W, H);
    fill(ctx, 'rgba(27,27,47,0.93)', 0, 0, W, H, 44);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = `900 52px ${FONT}`;
    ctx.fillText(title, 40, 66);
  }

  private drawShop() {
    const g = this.game;
    const panel = this.board;
    const { ctx, w: W, h: H } = panel;
    const buttons: Button[] = [];
    this.boardHead('🛒 Shop');
    ctx.textAlign = 'right';
    ctx.font = `900 40px ${FONT}`;
    ctx.fillStyle = '#8ce99a';
    ctx.fillText(money(g.cash), W - 150, 68);
    const close: Button = {
      id: 'close',
      x: W - 118,
      y: 26,
      w: 84,
      h: 84,
      act: () => (this.shopOpen = false),
    };
    buttons.push(close);

    const top = 132;
    const bottom = H - 30;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, top, W, bottom - top);
    ctx.clip();
    let y = top - this.scroll;
    const row = (id: string, item: VrItem, act: (() => void) | undefined, accent = '#69db7c') => {
      const h = 108;
      if (y + h > top && y < bottom) {
        const b: Button | null =
          act && item.can ? { id, x: 28, y, w: W - 56, h: h - 10, act } : null;
        // only the part of a row that shows can be clicked
        if (b) {
          const y0 = Math.max(b.y, top);
          buttons.push({ ...b, y: y0, h: Math.min(b.y + b.h, bottom) - y0 });
        }
        const hot = !!b && this.hot(id);
        fill(ctx, hot ? accent : 'rgba(255,255,255,0.09)', 28, y, W - 56, h - 10, 20);
        if (item.can && !hot) {
          ctx.strokeStyle = accent;
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.roundRect(29.5, y + 1.5, W - 59, h - 13, 20);
          ctx.stroke();
        }
        ctx.globalAlpha = item.can ? 1 : 0.5;
        ctx.textAlign = 'left';
        ctx.font = `400 50px ${FONT}`;
        ctx.fillStyle = '#ffffff';
        ctx.fillText(item.emoji, 46, y + 50);
        ctx.font = `800 30px ${FONT}`;
        const costW = item.cost ? ctx.measureText(item.cost).width + 30 : 0;
        ctx.fillStyle = hot ? INK : '#ffffff';
        ctx.fillText(ellipsis(ctx, item.title, W - 190 - costW), 124, y + 32);
        ctx.font = `600 22px ${FONT}`;
        ctx.fillStyle = hot ? INK : '#c5c9e8';
        ctx.fillText(ellipsis(ctx, item.note, W - 190 - costW), 124, y + 70);
        if (item.cost) {
          ctx.textAlign = 'right';
          ctx.font = `900 30px ${FONT}`;
          ctx.fillStyle = hot ? INK : item.can ? '#8ce99a' : '#ffffff';
          ctx.fillText(item.cost, W - 50, y + 50);
        }
        ctx.globalAlpha = 1;
      }
      y += h;
    };
    const sections = this.host.shop();
    for (const [si, section] of sections.entries()) {
      if (!section.items.length) continue;
      if (y + 56 > top && y < bottom) {
        ctx.textAlign = 'left';
        ctx.font = `800 28px ${FONT}`;
        ctx.fillStyle = '#ffd43b';
        ctx.fillText(section.title, 36, y + 30);
      }
      y += 56;
      section.items.forEach((item, ii) => row(`${si}:${ii}`, item, item.buy));
      y += 10;
    }
    y += 10;
    row(
      'leave',
      {
        emoji: '🚪',
        title: 'Leave VR',
        note: 'Or hold both grips for a moment.',
        cost: '',
        can: true,
      },
      this.leave,
      '#ff8fab',
    );
    ctx.restore();
    this.scrollMax = Math.max(0, y + this.scroll - bottom + 20);
    if (this.scroll > this.scrollMax) this.scroll = this.scrollMax;
    if (this.scrollMax > 0) {
      // a scroll bar, and a reminder of which stick moves it
      const track = bottom - top;
      const size = Math.max(60, (track * track) / (track + this.scrollMax));
      fill(ctx, 'rgba(255,255,255,0.1)', W - 16, top, 8, track, 4);
      fill(
        ctx,
        'rgba(255,255,255,0.55)',
        W - 16,
        top + ((track - size) * this.scroll) / this.scrollMax,
        8,
        size,
        4,
      );
    }

    const hot = this.hot('close');
    fill(ctx, hot ? '#ff8fab' : 'rgba(255,255,255,0.14)', close.x, close.y, close.w, close.h, 24);
    ctx.textAlign = 'center';
    ctx.font = `900 44px ${FONT}`;
    ctx.fillStyle = hot ? INK : '#ffffff';
    ctx.fillText('✕', close.x + close.w / 2, close.y + close.h / 2 + 2);
    panel.buttons = buttons;
    panel.texture.needsUpdate = true;
  }

  private readonly leave = () => this.exit();
  private readonly thumbsDown = () => this.host.judge(false);
  private readonly thumbsUp = () => this.host.judge(true);

  private drawJudge() {
    const g = this.game;
    const card = g.card;
    const panel = this.board;
    const { ctx, w: W, h: H } = panel;
    this.boardHead('🧠 Good answer, or bad?');
    if (!card) return;
    const bubble = (who: string, text: string, y: number, color: string, alignRight: boolean) => {
      ctx.font = `700 36px ${FONT}`;
      const lines = wrap(ctx, text, W - 220, 5);
      const h = 70 + lines.length * 46;
      const x = alignRight ? 140 : 40;
      fill(ctx, color, x, y, W - 180, h, 28);
      ctx.textAlign = 'left';
      ctx.fillStyle = 'rgba(27,27,47,0.6)';
      ctx.font = `800 22px ${FONT}`;
      ctx.fillText(who.toUpperCase(), x + 24, y + 30);
      ctx.fillStyle = INK;
      ctx.font = `700 36px ${FONT}`;
      lines.forEach((line, i) => ctx.fillText(line, x + 24, y + 74 + i * 46));
      return y + h + 22;
    };
    let y = bubble('you', card.prompt, 130, '#d0bfff', true);
    y = bubble(g.model.name, card.answer, y, '#ffffff', false);

    ctx.textAlign = 'center';
    ctx.font = `800 30px ${FONT}`;
    ctx.fillStyle = g.streak >= 5 ? '#ffa94d' : '#c5c9e8';
    ctx.fillText(
      g.streak >= 5
        ? `🔥 ${g.streak} streak`
        : g.streak > 0
          ? `${g.streak} in a row`
          : 'point and pull, or flick the right stick ◀ ▶',
      W / 2,
      H - 262,
    );

    const down: Button = { id: 'down', x: 60, y: H - 220, w: 420, h: 180, act: this.thumbsDown };
    const up: Button = { id: 'up', x: W - 480, y: H - 220, w: 420, h: 180, act: this.thumbsUp };
    for (const [b, emoji, color] of [
      [down, '👎', '#ff8fab'],
      [up, '👍', '#8ce99a'],
    ] as const) {
      const hot = this.hot(b.id);
      fill(ctx, color, b.x, b.y, b.w, b.h, 36);
      if (hot) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 10;
        ctx.beginPath();
        ctx.roundRect(b.x + 5, b.y + 5, b.w - 10, b.h - 10, 32);
        ctx.stroke();
      }
      ctx.font = `400 96px ${FONT}`;
      ctx.fillStyle = INK;
      ctx.fillText(emoji, b.x + b.w / 2, b.y + b.h / 2 + 6);
    }
    panel.buttons = [down, up];
    panel.texture.needsUpdate = true;
  }
}
