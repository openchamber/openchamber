export type PWADisplayMode =
  | 'browser'
  | 'standalone'
  | 'minimal-ui'
  | 'fullscreen'
  | 'window-controls-overlay'
  | 'twa';

const DISPLAY_MODES: Array<Exclude<PWADisplayMode, 'browser' | 'twa'>> = ['standalone', 'minimal-ui', 'fullscreen', 'window-controls-overlay'];

export const PWA_RECENT_SESSIONS_STORAGE_KEY = 'openchamber.pwaRecentSessions';

const matchesDisplayMode = (mode: Exclude<PWADisplayMode, 'browser' | 'twa'>): boolean => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia(`(display-mode: ${mode})`).matches;
};

/**
 * Whether the app was opened from an iPhone or iPad Home Screen. Installed Android
 * apps match `display-mode` but never set this flag.
 */
export const isHomeScreenApp = (): boolean => (
  typeof window !== 'undefined' && (window.navigator as Navigator & { standalone?: boolean }).standalone === true
);

export const getPWADisplayMode = (): PWADisplayMode => {
  if (typeof window === 'undefined') {
    return 'browser';
  }

  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return 'twa';
  }

  if (isHomeScreenApp()) {
    return 'standalone';
  }

  const matched = DISPLAY_MODES.find((mode) => matchesDisplayMode(mode));
  return matched ?? 'browser';
};
