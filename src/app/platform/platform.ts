import { CursorCapture } from './cursor';

/**
 * Everything the game needs from whatever it is running inside. The game itself is a plain web
 * app and never asks "am I in Electron?"; it asks the platform to grab the cursor, or to quit,
 * and each shell answers in its own way. A new shell is one new file in this folder.
 */
export interface Platform {
  readonly kind: 'web' | 'electron' | 'tauri' | 'capacitor';
  /** a phone or tablet app: thumbs instead of a keyboard, and no window to close */
  readonly mobile: boolean;
  /** whether Quit means anything here (a phone app is left, not quit) */
  readonly canQuit: boolean;
  /** How mouse-look takes hold of the cursor. `onChange` fires whenever it is grabbed or let go. */
  cursor(canvas: HTMLCanvasElement, onChange: (locked: boolean) => void): CursorCapture;
  /** Closes the app. Resolves false if it is still open (a browser tab cannot close itself). */
  quit(): Promise<boolean>;
  /** The system "back" gesture or button (Android). Returns a function that stops listening. */
  onBack(handler: () => void): () => void;
}
