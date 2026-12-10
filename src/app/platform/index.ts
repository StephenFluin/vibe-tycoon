import { CapacitorPlatform } from './capacitor';
import { ElectronPlatform } from './electron';
import { Platform } from './platform';
import { TauriPlatform } from './tauri';
import { WebPlatform } from './web';

export type { CursorCapture } from './cursor';
export type { Platform } from './platform';

/** The one place that works out which shell the game is running in. */
function detect(): Platform {
  const w = window as unknown as {
    __TAURI_INTERNALS__?: unknown;
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (w.__TAURI_INTERNALS__) return new TauriPlatform();
  if (w.Capacitor?.isNativePlatform?.()) return new CapacitorPlatform();
  if (/\bElectron\//.test(navigator.userAgent)) return new ElectronPlatform();
  return new WebPlatform();
}

export const platform: Platform = detect();
