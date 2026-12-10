import { CursorCapture, CursorWindow, FallbackCursor, SoftLockCursor } from './cursor';
import { WebPlatform } from './web';

/** Tauri: the operating system's own webview, driven through @tauri-apps/api. */
export class TauriPlatform extends WebPlatform {
  override readonly kind = 'tauri';
  private win?: Promise<CursorWindow | null>;

  override cursor(canvas: HTMLCanvasElement, onChange: (locked: boolean) => void): CursorCapture {
    const soft = () => new SoftLockCursor(canvas, onChange, this.cursorWindow());
    // WKWebView (macOS) never grants pointer lock. WebView2 (Windows) does, and WebKitGTK (Linux)
    // does where the shell allows it, so those ask for the real thing first.
    if (!('requestPointerLock' in canvas) || /Mac/.test(navigator.userAgent)) return soft();
    return new FallbackCursor(canvas, onChange, soft);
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
