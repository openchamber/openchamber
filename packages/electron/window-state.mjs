const SAVED_BOUNDS_SOURCE = 'normal';

const usableBounds = (bounds) => Boolean(
  bounds
  && Number.isFinite(bounds.x)
  && Number.isFinite(bounds.y)
  && bounds.width > 0
  && bounds.height > 0,
);

export const savedWindowBoundsAreNormal = (saved) => (
  !saved
  || (saved.maximized !== true && saved.fullscreen !== true)
  || saved.boundsSource === SAVED_BOUNDS_SOURCE
);

export const quakeCloseSnapshot = (window, state) => (
  window.__ocBackgroundClosing && state.quakeActive && state.quakeNormalBounds
    ? { ...state.quakeNormalBounds, maximized: state.quakeNormalMaximized, fullscreen: false, boundsSource: SAVED_BOUNDS_SOURCE }
    : null
);

export function clearQuakeState(state) {
  state.quakeActive = false;
  state.quakeNormalBounds = null;
  state.quakeNormalMaximized = false;
}

const lastWindowedBounds = new WeakMap();

const readWindowedBounds = (browserWindow) => {
  const windowed = !browserWindow.isMaximized() && !browserWindow.isFullScreen();
  // external: https://github.com/electron/electron/blob/v45.2.1/shell/browser/native_window_mac.mm getNormalBounds() misses user resizes
  if (!windowed && process.platform === 'darwin' && lastWindowedBounds.has(browserWindow)) {
    return { ...lastWindowedBounds.get(browserWindow) };
  }
  const normalBounds = browserWindow.getNormalBounds();
  const bounds = usableBounds(normalBounds) || !windowed ? normalBounds : browserWindow.getBounds();
  if (!usableBounds(bounds)) return null;
  const result = { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height };
  if (windowed && browserWindow.isMinimized?.() !== true) lastWindowedBounds.set(browserWindow, result);
  return { ...result };
};

export const captureQuakeRestoreState = (browserWindow) => {
  let maximized = false;
  let fullscreen = false;
  let bounds = null;
  try {
    maximized = browserWindow.isMaximized() === true;
    fullscreen = browserWindow.isFullScreen() === true;
    bounds = readWindowedBounds(browserWindow);
  } catch {
    bounds = null;
  }
  if (!bounds && (maximized || fullscreen)) return null;
  return { bounds, maximized };
};

export const getWindowStateSnapshot = (browserWindow, { minWidth, minHeight }) => {
  if (browserWindow.isMinimized()) return null;

  const bounds = readWindowedBounds(browserWindow);
  if (!bounds) return null;

  return {
    x: bounds.x,
    y: bounds.y,
    width: Math.max(bounds.width, minWidth),
    height: Math.max(bounds.height, minHeight),
    maximized: browserWindow.isMaximized(),
    fullscreen: browserWindow.isFullScreen(),
    boundsSource: SAVED_BOUNDS_SOURCE,
  };
};

export const persistMainWindowState = async ({
  browserWindow,
  mainWindowId,
  quakeActive,
  quakeSnapshot,
  minWidth,
  minHeight,
  mutateSettingsRoot,
}) => {
  if (!browserWindow || browserWindow.isDestroyed()) return;
  if (browserWindow.id !== mainWindowId || (quakeActive && !quakeSnapshot)) return;

  const windowState = quakeSnapshot ?? getWindowStateSnapshot(browserWindow, { minWidth, minHeight });
  if (!windowState) return;

  await mutateSettingsRoot((root) => {
    root.desktopWindowState = windowState;
  });
};
