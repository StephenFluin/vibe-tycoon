import { CursorCapture, platform } from '../platform';
import { Pad, PadMenu } from './gamepad';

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

/** What the controls ask of the game. They know about keys, mice and thumbs; it knows the rest. */
export interface ControlsHost {
  /** a menu or the cheat console has the keyboard: nothing should reach the world */
  blocked(): boolean;
  /** an answer is up for judgement: left and right mean thumbs down and up */
  judging(): boolean;
  look(dYaw: number, dPitch: number): void;
  /** a click or tap on the world, in normalised screen coordinates (0, 0 is the centre) */
  click(nx: number, ny: number): void;
  mash(): void;
  judge(good: boolean): void;
  /** number keys: auto-walk to the nth station */
  station(index: number): void;
  lockChanged(locked: boolean): void;
  /** controller: walk to the next station along the room, left (-1) or right (1) */
  cycle(dir: -1 | 1): void;
  /** controller: a menu button */
  menu(action: PadMenu): void;
  /** the controller was picked up or put down: the HUD names different buttons */
  padChanged(active: boolean): void;
}

/** radians of head turn per pixel: with the mouse captured, and under a dragging thumb */
const MOUSE_LOOK = 0.0022;
const TOUCH_LOOK = 0.0055;
/** the virtual stick: how far the thumb travels for full speed, and how far before it counts */
const STICK_RADIUS = 52;
const STICK_DEAD = 8;
/** a touch that moves less than this, for less than this long, is a tap */
const TAP_SLOP = 10;
const TAP_MS = 400;

interface Touch {
  id: number;
  x: number;
  y: number;
  moved: number;
  at: number;
}

/**
 * All input, in one place: keyboard, mouse-look, touch, and (in gamepad.ts) a controller.
 *
 * Touch follows the conventions of phone first-person games. A thumb that lands on the lower left
 * of the screen gets a floating stick under it and walks; a thumb anywhere else drags the view
 * (swipe right to look right). A tap anywhere is a click on the world: tap the floor to walk
 * there, tap a station to walk to it. Both thumbs work at once.
 */
export class Controls {
  binds: Binds = { ...DEFAULT_BINDS };
  /** look speed, from the settings menu: 1 is the default */
  sensitivity = 1;
  /** flight-stick style: push forward to look down */
  invertY = false;
  /** true once a finger has touched the screen (or on a phone, from the start) */
  touch = platform.mobile || matchMedia('(hover: none) and (pointer: coarse)').matches;

  private keys = new Set<string>();
  private cursor: CursorCapture;
  private stick: (Touch & { x0: number; y0: number }) | null = null;
  private lookTouch: Touch | null = null;
  private stickEl = document.createElement('div');
  private knobEl = document.createElement('i');
  private disposers: (() => void)[] = [];
  /** a controller, if one is plugged in (or built in, on a Steam Deck) */
  readonly pad: Pad;

  constructor(
    private canvas: HTMLCanvasElement,
    overlay: HTMLElement,
    private host: ControlsHost,
  ) {
    this.cursor = platform.cursor(canvas, (locked) => {
      overlay.dataset['locked'] = String(locked);
      host.lockChanged(locked);
    });
    this.stickEl.className = 'stick rest';
    this.stickEl.append(this.knobEl);
    overlay.append(this.stickEl);
    document.body.classList.toggle('touch', this.touch);
    this.pad = new Pad({
      blocked: () => host.blocked(),
      judging: () => host.judging(),
      look: (dYaw, dPitch) => host.look(dYaw, dPitch),
      click: (nx, ny) => host.click(nx, ny),
      mash: () => host.mash(),
      judge: (good) => host.judge(good),
      cycle: (dir) => host.cycle(dir),
      menu: (action) => host.menu(action),
      padChanged: (active) => host.padChanged(active),
      sensitivity: () => this.sensitivity,
      invertY: () => this.invertY,
    });
    this.bind();
  }

  // ---------------------------------------------------------------- what the world reads

  /**
   * Where the player wants to go this frame: forward and strafe together are at most 1 long (a
   * stick pushed halfway walks at half speed), turn is -1, 0 or 1 from the arrow keys.
   */
  read(out: { fwd: number; strafe: number; turn: number }) {
    const k = this.keys;
    const b = this.binds;
    const judging = this.host.judging();
    let fwd =
      (k.has(b.forward) || k.has('ArrowUp') ? 1 : 0) -
      (k.has(b.back) || k.has('ArrowDown') ? 1 : 0);
    // while judging, the strafe keys are thumbs down and up; walk forward or back to leave
    let strafe = judging ? 0 : (k.has(b.right) ? 1 : 0) - (k.has(b.left) ? 1 : 0);
    const s = this.stick;
    if (s) {
      const dx = s.x - s.x0;
      const dy = s.y - s.y0;
      const d = Math.hypot(dx, dy);
      if (d > STICK_DEAD) {
        const push = Math.min(1, (d - STICK_DEAD) / (STICK_RADIUS - STICK_DEAD));
        strafe += (dx / d) * push;
        fwd -= (dy / d) * push;
      }
    }
    const stick = { fwd, strafe };
    this.pad.move(stick);
    fwd = stick.fwd;
    strafe = stick.strafe;
    const len = Math.hypot(fwd, strafe);
    if (len > 1) {
      fwd /= len;
      strafe /= len;
    }
    out.fwd = fwd;
    out.strafe = strafe;
    out.turn = judging ? 0 : (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    return out;
  }

  get mouseLook() {
    return this.cursor.locked;
  }

  grabMouse() {
    this.cursor.grab();
  }

  releaseMouse() {
    this.cursor.release();
  }

  toggleMouseLook() {
    if (this.cursor.locked) this.cursor.release();
    else this.cursor.grab();
  }

  /** Let go of everything held down (a cutscene is starting, the window lost focus). */
  clear() {
    this.keys.clear();
    this.endStick();
    this.lookTouch = null;
    this.pad.clear();
  }

  dispose() {
    for (const d of this.disposers) d();
    this.pad.dispose();
    this.cursor.dispose();
    this.stickEl.remove();
  }

  // ---------------------------------------------------------------- listening

  private bind() {
    const on = <K extends keyof DocumentEventMap>(
      type: K,
      fn: (e: DocumentEventMap[K]) => void,
      target: EventTarget = window,
    ) => {
      target.addEventListener(type, fn as EventListener);
      this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
    };
    const host = this.host;

    on('keydown', (e) => {
      if (host.blocked() || (e.target as HTMLElement | null)?.tagName === 'INPUT') return;
      const b = this.binds;
      if (host.judging()) {
        const down = e.code === 'ArrowLeft' || e.code === b.left;
        const up = e.code === 'ArrowRight' || e.code === b.right;
        if (down || up) {
          e.preventDefault();
          if (!e.repeat) host.judge(up);
          return;
        }
      }
      const arrows = e.code.startsWith('Arrow');
      if (arrows || [b.forward, b.back, b.left, b.right].includes(e.code)) {
        this.keys.add(e.code);
        e.preventDefault();
      } else if (e.code === b.mash) {
        e.preventDefault();
        if (!e.repeat) host.mash();
      } else if (e.code === b.mouseLook && !e.repeat) {
        this.toggleMouseLook();
      } else if (e.code.startsWith('Digit')) {
        host.station(Number(e.code.slice(5)) - 1);
      }
    });
    on('keyup', (e) => this.keys.delete(e.code));
    on('blur', () => this.clear());

    const canvas = this.canvas;
    on(
      'pointerdown',
      (e) => {
        if (e.pointerType === 'mouse') {
          if (e.button !== 0) return;
          // a click while looking around uses whatever is in the centre of the view; a click
          // into the world grabs the mouse: look around, WASD to walk, Esc to let go
          if (this.cursor.locked) host.click(0, 0);
          else this.cursor.grab();
          return;
        }
        this.setTouch();
        const r = canvas.getBoundingClientRect();
        const t: Touch = {
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          moved: 0,
          at: performance.now(),
        };
        const stickZone = e.clientX - r.left < r.width * 0.42 && e.clientY - r.top > r.height * 0.3;
        if (stickZone && !this.stick) {
          this.stick = { ...t, x0: e.clientX, y0: e.clientY };
          this.drawStick();
        } else if (!this.lookTouch) {
          this.lookTouch = t;
        } else return;
        // keep getting this finger's moves even if it slides over a HUD button
        try {
          canvas.setPointerCapture(e.pointerId);
        } catch {}
      },
      canvas,
    );
    on(
      'pointermove',
      (e) => {
        if (this.cursor.locked) {
          const { dx, dy } = this.cursor.movement(e);
          const k = MOUSE_LOOK * this.sensitivity;
          if (dx || dy) host.look(-dx * k, (this.invertY ? dy : -dy) * k);
          return;
        }
        const t =
          this.stick?.id === e.pointerId
            ? this.stick
            : this.lookTouch?.id === e.pointerId
              ? this.lookTouch
              : null;
        if (!t) return;
        const dx = e.clientX - t.x;
        const dy = e.clientY - t.y;
        t.x = e.clientX;
        t.y = e.clientY;
        t.moved += Math.abs(dx) + Math.abs(dy);
        if (t === this.stick) {
          // a thumb that wanders past the rim drags the stick along with it
          const s = this.stick;
          const d = Math.hypot(s.x - s.x0, s.y - s.y0);
          if (d > STICK_RADIUS) {
            s.x0 += ((s.x - s.x0) / d) * (d - STICK_RADIUS);
            s.y0 += ((s.y - s.y0) / d) * (d - STICK_RADIUS);
          }
          this.drawStick();
        } else if (t.moved > TAP_SLOP) {
          const k = TOUCH_LOOK * this.sensitivity;
          host.look(-dx * k, (this.invertY ? dy : -dy) * k);
        }
      },
      canvas,
    );
    const end = (e: PointerEvent, tap: boolean) => {
      const wasStick = this.stick?.id === e.pointerId;
      const t = wasStick ? this.stick : this.lookTouch?.id === e.pointerId ? this.lookTouch : null;
      if (!t) return;
      if (wasStick) this.endStick();
      else this.lookTouch = null;
      if (tap && t.moved <= TAP_SLOP && performance.now() - t.at < TAP_MS) {
        const r = canvas.getBoundingClientRect();
        host.click(
          ((e.clientX - r.left) / r.width) * 2 - 1,
          -((e.clientY - r.top) / r.height) * 2 + 1,
        );
      }
    };
    on('pointerup', (e) => end(e, true), canvas);
    on('pointercancel', (e) => end(e, false), canvas);
    // a long press must not select the page or pop a menu up over the game
    on('contextmenu', (e) => e.preventDefault(), canvas);
  }

  /** The first finger on the screen switches the HUD over to its touch layout. */
  private setTouch() {
    if (this.touch) return;
    this.touch = true;
    document.body.classList.add('touch');
  }

  private drawStick() {
    const s = this.stick;
    if (!s) return;
    const r = this.canvas.getBoundingClientRect();
    this.stickEl.classList.remove('rest');
    this.stickEl.style.left = s.x0 - r.left + 'px';
    this.stickEl.style.top = s.y0 - r.top + 'px';
    this.knobEl.style.translate = `${s.x - s.x0}px ${s.y - s.y0}px`;
  }

  private endStick() {
    this.stick = null;
    this.stickEl.classList.add('rest');
    this.stickEl.style.left = this.stickEl.style.top = '';
    this.knobEl.style.translate = '';
  }
}
