import type { CapacitorConfig } from '@capacitor/cli';

/** The iOS and Android apps: the built web game inside each system's own webview. */
const config: CapacitorConfig = {
  appId: 'com.stephenfluin.vibetycoon',
  appName: 'Vibe Tycoon',
  webDir: 'dist/vibe-tycoon/browser',
  backgroundColor: '#1b1b2f',
  android: { path: 'platforms/android' },
  ios: { path: 'platforms/ios' },
};

export default config;
