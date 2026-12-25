/** What a controller asks of the game. */
export interface PadHost {
  /** the world is not taking input (a cutscene, the cheat console) */
  blocked(): boolean;
  /** an answer is up for judgement: the bumpers mean thumbs down and up */
  judging(): boolean;
  look(dYaw: number, dPitch: number): void;
  /** walk to (or work at) whatever is in the middle of the view */
  click(nx: number, ny: number): void;
  mash(): void;
  judge(good: boolean): void;
  /** walk to the next station along the room, to the left (-1) or the right (1) */
  cycle(dir: -1 | 1): void;
  menu(action: PadMenu): void;
  /** the player picked the controller up, or put it down for the keyboard, mouse or screen */
  padChanged(active: boolean): void;
  sensitivity(): number;
  invertY(): boolean;
}

export type PadMenu = 'shop' | 'trophies' | 'settings' | 'back';

/** What is printed on the buttons, so the HUD can name the one in the player's hand. */
export interface PadGlyphs {
  a: string;
  b: string;
  x: string;
  y: string;
  l: string;
  r: string;
  start: string;
  select: string;
}
const XBOX: PadGlyphs = {
  a: 'A',
  b: 'B',
  x: 'X',
  y: 'Y',
  l: 'LB',
  r: 'RB',
  start: '☰',
  select: '⧉',
};
const PLAYSTATION: PadGlyphs = {
  a: '✕',
  b: '○',
  x: '□',
  y: '△',
  l: 'L1',
  r: 'R1',
  start: 'Options',
  select: 'Share',
};

/** the standard mapping's button numbers */
const A = 0;
const B = 1;
const X = 2;
const Y = 3;
const LB = 4;
const RB = 5;
const RT = 7;
const SELECT = 8;
const START = 9;
const UP = 12;
const DOWN = 13;
const LEFT = 14;
const RIGHT = 15;

/** a worn stick rests a little off centre: ignore that much, then ramp up from zero */
const DEAD = 0.18;
/** radians per second with the right stick hard over */
const YAW_SPEED = 3.1;
const PITCH_SPEED = 2.0;
/** a held direction in a menu: one step at once, a pause, then a steady run */
const REPEAT_FIRST = 0.36;
const REPEAT_NEXT = 0.11;
const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]';

/**
 * A controller, for the sofa and the Steam Deck.
 *
 * In the world: left stick walks, right stick looks, A works (or jumps), the bumpers and the
 * d-pad walk to the next station along (or judge an answer), X walks to whatever you are looking
 * at. Y is the shop, Start is settings, Select is the trophy case.
 *
 * With a menu open the left stick or d-pad moves between its buttons, A presses one, B backs out,
 * and the right stick scrolls. Nothing in the menus knows about any of this: the controller just
 * moves the browser's focus about and clicks.
 *
 * Whichever of controller, keyboard, mouse or touch was used last is the one the HUD talks about.
 */
export class Pad {
  /** the last thing the player touched was the controller */
  active = false;
  glyphs: PadGlyphs = XBOX;
  /** which controller, if any, for the settings screen */
  name = '';

  private fwd = 0;
  private strafe = 0;
  private prev: boolean[] = [];
  private raf = 0;
  private last = performance.now();
  private held = 0;
  private repeatIn = 0;
  private root: HTMLElement | null = null;
  private lastIndex = 0;
  private disposers: (() => void)[] = [];

  constructor(private host: PadHost) {
    const put = () => this.setActive(false);
    for (const type of ['keydown', 'pointerdown', 'mousemove'] as const) {
      const fn = (e: Event) => {
        // a click the controller made on a menu button is not the mouse coming back
        if (!e.isTrusted) return;
        // the page shifting under a resting cursor is not the mouse being picked up
        if (e instanceof MouseEvent && e.type === 'mousemove' && !e.movementX && !e.movementY)
          return;
        put();
      };
      window.addEventListener(type, fn, true);
      this.disposers.push(() => window.removeEventListener(type, fn, true));
    }
    const frame = () => {
      this.raf = requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min(0.1, (now - this.last) / 1000);
      this.last = now;
      this.poll(dt);
    };
    this.raf = requestAnimationFrame(frame);
  }

  /** Adds the left stick to where the keys and the touch stick already want to go. */
  move(out: { fwd: number; strafe: number }) {
    out.fwd += this.fwd;
    out.strafe += this.strafe;
  }

  /** A short buzz in the grips, where the controller has motors. */
  rumble(strength: number, ms: number) {
    if (!this.active) return;
    try {
      const actuator = this.current()?.vibrationActuator as
        { playEffect?: (type: string, params: object) => Promise<unknown> } | undefined;
      void actuator
        ?.playEffect?.('dual-rumble', {
          duration: ms,
          strongMagnitude: strength,
          weakMagnitude: strength,
        })
        ?.catch(() => {});
    } catch {}
  }

  clear() {
    this.fwd = this.strafe = 0;
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    for (const d of this.disposers) d();
  }

  // ---------------------------------------------------------------- each frame

  private current(): Gamepad | null {
    let pads: (Gamepad | null)[] = [];
    try {
      pads = [...(navigator.getGamepads?.() ?? [])];
    } catch {}
    const live = pads.filter((p): p is Gamepad => !!p && p.connected && p.buttons.length >= 10);
    return live.find((p) => p.mapping === 'standard') ?? live[0] ?? null;
  }

  private poll(dt: number) {
    const pad = this.current();
    if (!pad) {
      this.fwd = this.strafe = 0;
      this.prev = [];
      if (this.name) {
        this.name = '';
        this.setActive(false);
      }
      return;
    }
    if (pad.id !== this.name) {
      this.name = pad.id;
      this.glyphs = /playstation|dualsense|dualshock|054c/i.test(pad.id) ? PLAYSTATION : XBOX;
    }
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    const first = this.prev.length === 0;
    // nothing held when the controller is first seen counts as a fresh press
    const hit = (i: number) => !first && !!down[i] && !this.prev[i];
    const [lx, ly] = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    const [rx, ry] = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0);
    if (!first && (down.some((d, i) => d && !this.prev[i]) || lx || ly || rx || ry))
      this.setActive(true);

    const root = this.active ? menuRoot() : null;
    if (root !== this.root) {
      this.root = root;
      this.held = 0;
      if (root) this.enter(root);
      else if (this.active) (document.activeElement as HTMLElement | null)?.blur?.();
    }

    if (this.active) {
      if (hit(Y)) this.host.menu('shop');
      else if (hit(START)) this.host.menu('settings');
      else if (hit(SELECT)) this.host.menu('trophies');
    }

    if (root) {
      this.fwd = this.strafe = 0;
      this.menu(root, dt, down, hit, lx, ly, ry);
    } else if (this.host.blocked() || !this.active) {
      this.fwd = this.strafe = 0;
    } else {
      this.fwd = -ly;
      this.strafe = lx;
      if (rx || ry) {
        // gentle near the middle for aiming at a station, quick at the rim for turning round
        const curve = 0.4 + 0.6 * Math.hypot(rx, ry);
        const k = this.host.sensitivity() * curve * dt;
        this.host.look(-rx * YAW_SPEED * k, (this.host.invertY() ? ry : -ry) * PITCH_SPEED * k);
      }
      if (hit(A)) this.host.mash();
      if (hit(X) || hit(RT)) this.host.click(0, 0);
      const left = hit(LB) || hit(LEFT);
      const right = hit(RB) || hit(RIGHT);
      if (left || right) {
        if (this.host.judging()) this.host.judge(right);
        else this.host.cycle(right ? 1 : -1);
      }
    }
    this.prev = down;
  }

  private menu(
    root: HTMLElement,
    dt: number,
    down: boolean[],
    hit: (i: number) => boolean,
    lx: number,
    ly: number,
    ry: number,
  ) {
    const v = (down[DOWN] || ly > 0.5 ? 1 : 0) - (down[UP] || ly < -0.5 ? 1 : 0);
    const h = (down[RIGHT] || lx > 0.5 ? 1 : 0) - (down[LEFT] || lx < -0.5 ? 1 : 0);
    // 1/-1 is down/up the list, 2/-2 is right/left: sliders care which, buttons do not
    const dir = v || h * 2;
    if (dir !== this.held) {
      this.held = dir;
      this.repeatIn = REPEAT_FIRST;
      if (dir) this.step(root, dir);
    } else if (dir) {
      this.repeatIn -= dt;
      if (this.repeatIn <= 0) {
        this.repeatIn = REPEAT_NEXT;
        this.step(root, dir);
      }
    }
    if (ry) (root.querySelector<HTMLElement>('.sheet') ?? root).scrollTop += ry * 1100 * dt;
    if (hit(A)) {
      const el = document.activeElement as HTMLElement | null;
      if (el && root.contains(el) && el !== document.body) el.click();
      else this.enter(root);
    } else if (hit(B)) {
      this.host.menu('back');
    }
  }

  /** A menu has just opened: start somewhere sensible (in the shop, the first thing in reach). */
  private enter(root: HTMLElement) {
    const list = focusable(root);
    // a short dialog starts on its answer; a long sheet (settings) starts at the top
    const best =
      root.querySelector<HTMLElement>('.item.afford:not([disabled])') ??
      (list.length <= 6
        ? root.querySelector<HTMLElement>('.go:not(.ghost):not([disabled])')
        : null) ??
      list[0];
    if (!best) return;
    this.lastIndex = Math.max(0, list.indexOf(best));
    focus(best);
  }

  private step(root: HTMLElement, dir: number) {
    const list = focusable(root);
    if (!list.length) return;
    const el = document.activeElement as HTMLElement | null;
    let i = el ? list.indexOf(el) : -1;
    if (i >= 0 && Math.abs(dir) === 2 && el instanceof HTMLInputElement && el.type === 'range') {
      // sideways on a slider moves the slider
      // a twentieth of its travel a press: a hundred presses for a volume slider is too many
      const lo = Number(el.min || 0);
      const hi = Number(el.max || 100);
      const next = Number(el.value) + (Math.sign(dir) * (hi - lo)) / 20;
      el.value = String(Math.max(lo, Math.min(hi, next)));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    // the button that had focus may be gone (bought, or greyed out): carry on from where it was
    if (i < 0) i = Math.min(this.lastIndex, list.length - 1);
    else i = Math.max(0, Math.min(list.length - 1, i + Math.sign(dir)));
    this.lastIndex = i;
    focus(list[i]);
  }

  private setActive(on: boolean) {
    if (this.active === on) return;
    this.active = on;
    document.body.classList.toggle('pad', on);
    if (!on) this.fwd = this.strafe = 0;
    this.host.padChanged(on);
  }
}

/** The menu on top, if any: a dialog, or else the shop drawer while it is open. */
function menuRoot(): HTMLElement | null {
  const modals = document.querySelectorAll<HTMLElement>('.modal');
  if (modals.length) return modals[modals.length - 1];
  return document.querySelector<HTMLElement>('.app:not(.shop-closed) .shop');
}

function focusable(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (el) => el.offsetParent !== null,
  );
}

function focus(el: HTMLElement) {
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest' });
}

/** A stick with its dead zone taken out, and the rest stretched back to 0..1. */
function stick(x: number, y: number): [number, number] {
  const d = Math.hypot(x, y);
  if (d < DEAD) return [0, 0];
  const k = Math.min(1, (d - DEAD) / (1 - DEAD)) / d;
  return [x * k, y * k];
}
