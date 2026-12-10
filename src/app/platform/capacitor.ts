import { WebPlatform } from './web';

/** Capacitor: the iOS and Android apps. Thumbs, a back button, and nothing to quit. */
export class CapacitorPlatform extends WebPlatform {
  override readonly kind = 'capacitor';
  override readonly mobile = true;
  override readonly canQuit = false;

  override quit() {
    return Promise.resolve(false);
  }

  override onBack(handler: () => void) {
    let stop = () => {};
    let stopped = false;
    void import('@capacitor/app').then(async ({ App }) => {
      const listener = await App.addListener('backButton', handler);
      stop = () => void listener.remove();
      if (stopped) stop();
    });
    return () => {
      stopped = true;
      stop();
    };
  }
}
