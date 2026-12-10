import { CursorCapture, CursorWindow, PointerLockCursor, SoftLockCursor } from './cursor';
import { WebPlatform } from './web';

/** Tauri: the operating system's own webview, driven through @tauri-apps/api. */
export class TauriPlatform extends WebPlatform {
  override readonly kind = 'tauri';
  private win?: Promise<CursorWindow | null>;

  override cursor(canvas: HTMLCanvasElement, onChange: (locked: boolean) => void): CursorCapture {
    // WebView2 (Windows) has pointer lock; WKWebView (macOS) and WebKitGTK (Linux) do not
    return 'requestPointerLock' in canvas && !/Mac|Linux/.test(navigator.userAgent)
      ? new PointerLockCursor(canvas, onChange)
      : new SoftLockCursor(canvas, onChange, this.cursorWindow());
  }

  override async quit() {
    try {
      const { getCurrentWindow } = await import('@tauri-apps/api/window');
      await getCurrentWindow().close();
      return true;
    } catch {
      return super.quit();
    }
  }

  private cursorWindow() {
    return (this.win ??= (async () => {
      try {
        const { getCurrentWindow, LogicalPosition } = await import('@tauri-apps/api/window');
        const w = getCurrentWindow();
        return {
          setGrab: (on: boolean) => void w.setCursorGrab(on),
          setVisible: (on: boolean) => void w.setCursorVisible(on),
          warp: (x: number, y: number) => w.setCursorPosition(new LogicalPosition(x, y)),
        };
      } catch {
        return null;
      }
    })());
  }
}
