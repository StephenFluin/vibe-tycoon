import { CursorCapture, NoCursor, PointerLockCursor } from './cursor';
import { Platform } from './platform';

/** A browser tab. Also the base for the shells that are really just a browser (Electron). */
export class WebPlatform implements Platform {
  readonly kind: Platform['kind'] = 'web';
  readonly mobile: boolean = false;
  readonly canQuit: boolean = true;

  cursor(canvas: HTMLCanvasElement, onChange: (locked: boolean) => void): CursorCapture {
    // a headset's own browser is pointed at with a controller, and has no Esc key to give a
    // captured pointer back: the flat page there is only the way in to VR, so leave the pointer be
    if (/OculusBrowser|Quest|Pico|Wolvic/i.test(navigator.userAgent)) return new NoCursor();
    return new PointerLockCursor(canvas, onChange);
  }

  quit(): Promise<boolean> {
    // a tab the user opened will not close for a script; a shell's window will
    window.close();
    return new Promise((resolve) => setTimeout(() => resolve(false), 150));
  }

  onBack(_handler: () => void) {
    return () => {};
  }
}
