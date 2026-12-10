import { WebPlatform } from './web';

/** Electron is Chromium: pointer lock works, and window.close() closes the window. */
export class ElectronPlatform extends WebPlatform {
  override readonly kind = 'electron';
}
