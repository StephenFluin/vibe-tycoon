/** Mouse-look's hold on the cursor: hidden, kept inside the window, reporting movement. */
export interface CursorCapture {
  readonly locked: boolean;
  grab(): void;
  release(): void;
  /** How far the mouse moved, for a pointermove that arrived while locked. */
  movement(e: PointerEvent): { dx: number; dy: number };
  dispose(): void;
}

/** The real thing: the Pointer Lock API (browsers, Electron). */
export class PointerLockCursor implements CursorCapture {
  locked = false;
  private readonly onLockChange = () => {
    this.locked = document.pointerLockElement === this.canvas;
    this.onChange(this.locked);
  };

  constructor(
    private canvas: HTMLCanvasElement,
    private onChange: (locked: boolean) => void,
  ) {
    document.addEventListener('pointerlockchange', this.onLockChange);
  }

  grab() {
    if (this.locked) return;
    // Chrome refuses a re-lock for a moment after Esc; that is fine, just not worth an error
    try {
      const result = this.canvas.requestPointerLock() as unknown;
      if (result instanceof Promise) result.catch(() => {});
    } catch {}
  }

  release() {
    if (this.locked) document.exitPointerLock();
  }

  movement(e: PointerEvent) {
    return { dx: e.movementX, dy: e.movementY };
  }

  dispose() {
    this.release();
    document.removeEventListener('pointerlockchange', this.onLockChange);
  }
}

/** For where there is no mouse worth capturing: never locks, never moves. */
export class NoCursor implements CursorCapture {
  readonly locked = false;
  grab() {}
  release() {}
  movement() {
    return { dx: 0, dy: 0 };
  }
  dispose() {}
}

/** What a shell's window has to be able to do for a soft lock. */
export interface CursorWindow {
  setGrab(on: boolean): void;
  setVisible(on: boolean): void;
  /** Move the OS cursor to a point in the window, in CSS pixels. */
  warp(x: number, y: number): Promise<void>;
}

/**
 * For webviews that do not grant pointer lock (WKWebView, so Tauri on macOS): hide the cursor, keep it
 * grabbed and away from the window edges through the shell's own window API, and work the
 * movement out from where the pointer was last seen.
 */
export class SoftLockCursor implements CursorCapture {
  locked = false;
  private x = 0;
  private y = 0;
  private warping = false;
  private hidAt = 0;
  private readonly onBlur = () => this.release();
  // on keyup, so the game's own Esc handling still sees the mouse as held
  private readonly onKeyUp = (e: KeyboardEvent) => {
    if (e.code === 'Escape') this.release();
  };

  constructor(
    private canvas: HTMLCanvasElement,
    private onChange: (locked: boolean) => void,
    private win: Promise<CursorWindow | null>,
  ) {
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('keyup', this.onKeyUp);
  }

  grab() {
    if (this.locked) return;
    const r = this.canvas.getBoundingClientRect();
    this.x = r.left + r.width / 2;
    this.y = r.top + r.height / 2;
    this.warping = false;
    this.hidAt = 0;
    this.locked = true;
    document.body.classList.add('softlock');
    void this.win.then((w) => {
      w?.setVisible(false);
      w?.setGrab(true);
    });
    this.onChange(true);
  }

  release() {
    if (!this.locked) return;
    this.locked = false;
    document.body.classList.remove('softlock');
    void this.win.then((w) => {
      w?.setGrab(false);
      w?.setVisible(true);
    });
    this.onChange(false);
  }

  movement(e: PointerEvent) {
    // deltas from the webview when it gives them, else from the position
    let dx = e.movementX;
    let dy = e.movementY;
    if (!dx && !dy && !this.warping) {
      dx = e.clientX - this.x;
      dy = e.clientY - this.y;
    }
    this.x = e.clientX;
    this.y = e.clientY;
    // the webview may bring the OS cursor back as it sets its own; hide it again now and then
    const now = performance.now();
    if (now - this.hidAt > 1000) {
      this.hidAt = now;
      void this.win.then((w) => w?.setVisible(false));
    }
    // keep the invisible cursor away from the window edges, or the deltas stop
    const r = this.canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (
      !this.warping &&
      (Math.abs(e.clientX - cx) > r.width / 4 || Math.abs(e.clientY - cy) > r.height / 4)
    ) {
      this.warping = true;
      void this.win.then(async (w) => {
        try {
          await w?.warp(cx, cy);
        } catch {}
        this.x = cx;
        this.y = cy;
        this.warping = false;
      });
    }
    return { dx, dy };
  }

  dispose() {
    this.release();
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}

/**
 * For webviews that may or may not grant pointer lock (WebKitGTK, so Tauri on Linux): ask for the
 * real thing, and if the first request is refused or simply never answered, use the other capture
 * from then on. Once pointer lock has worked it is trusted for good: a browser refusing a re-lock
 * right after Esc is not a reason to switch.
 */
export class FallbackCursor implements CursorCapture {
  private current: CursorCapture;
  private proven = false;
  private waiting: ReturnType<typeof setTimeout> | undefined;
  private readonly onError = () => this.fallBack();

  constructor(
    canvas: HTMLCanvasElement,
    private onChange: (locked: boolean) => void,
    private other: (() => CursorCapture) | null,
  ) {
    this.current = new PointerLockCursor(canvas, (locked) => {
      if (locked) this.settle(true);
      this.onChange(locked);
    });
    document.addEventListener('pointerlockerror', this.onError);
  }

  get locked() {
    return this.current.locked;
  }

  grab() {
    if (this.current.locked) return;
    this.current.grab();
    if (this.other && !this.proven && this.waiting === undefined) {
      this.waiting = setTimeout(() => this.fallBack(), 400);
    }
  }

  release() {
    this.settle(false);
    this.current.release();
  }

  movement(e: PointerEvent) {
    return this.current.movement(e);
  }

  dispose() {
    this.settle(false);
    this.current.dispose();
    document.removeEventListener('pointerlockerror', this.onError);
  }

  /** the wait for an answer is over: pointer lock came through, or the player let go first */
  private settle(worked: boolean) {
    clearTimeout(this.waiting);
    this.waiting = undefined;
    if (worked) this.proven = true;
  }

  private fallBack() {
    if (this.waiting === undefined || this.proven || !this.other) return;
    this.settle(false);
    this.current.dispose();
    this.current = this.other();
    this.other = null;
    this.current.grab();
  }
}
