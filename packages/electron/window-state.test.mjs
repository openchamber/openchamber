import assert from 'node:assert/strict';
import test from 'node:test';

import { captureQuakeRestoreState, persistMainWindowState, savedWindowBoundsAreNormal } from './window-state.mjs';

test('leaves saved window state unchanged when the main window is minimized', async () => {
  const originalWindowState = { x: -7, y: -7, width: 1612, height: 1043, maximized: true, fullscreen: false };
  const settings = { desktopWindowState: originalWindowState };
  let mutationRequested = false;
  const browserWindow = {
    id: 1,
    isDestroyed: () => false,
    isMinimized: () => true,
    getBounds: () => ({ x: 0, y: 0, width: 1, height: 1 }),
  };

  await persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: async (mutator) => {
      mutationRequested = true;
      Object.assign(settings, await mutator(settings));
    },
  });

  assert.equal(mutationRequested, false);
  assert.deepEqual(settings.desktopWindowState, originalWindowState);
});

test('persists the maximized snapshot captured before a queued settings write', async () => {
  let isMinimized = false;
  let isMaximized = true;
  const settings = { desktopWindowState: { x: 0, y: 0, width: 1139, height: 715, maximized: false, fullscreen: false } };
  let applyMutation;
  const browserWindow = {
    id: 1,
    isDestroyed: () => false,
    isMinimized: () => isMinimized,
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
    getNormalBounds: () => ({ x: 306, y: 200, width: 1139, height: 715 }),
    isMaximized: () => isMaximized,
    isFullScreen: () => false,
  };

  const pendingWrite = persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: (mutator) => new Promise((resolve, reject) => {
      applyMutation = async () => {
        try {
          Object.assign(settings, await mutator(settings));
          resolve();
        } catch (error) {
          reject(error);
        }
      };
    }),
  });

  isMinimized = true;
  isMaximized = false;
  await applyMutation();
  await pendingWrite;

  assert.deepEqual(
    settings.desktopWindowState,
    { x: 306, y: 200, width: 1139, height: 715, maximized: true, fullscreen: false, boundsSource: 'normal' },
  );
});

test('persists the windowed size of a maximized window so un-maximizing keeps it', async () => {
  const settings = {};
  const browserWindow = {
    id: 1,
    isDestroyed: () => false,
    isMinimized: () => false,
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
    getNormalBounds: () => ({ x: 120, y: 120, width: 1200, height: 800 }),
    isMaximized: () => true,
    isFullScreen: () => false,
  };

  await persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: async (mutator) => {
      Object.assign(settings, await mutator(settings));
    },
  });

  assert.deepEqual(
    settings.desktopWindowState,
    { x: 120, y: 120, width: 1200, height: 800, maximized: true, fullscreen: false, boundsSource: 'normal' },
  );
});

test('persists the last snapshot when the queued write runs after the window closed', async () => {
  let destroyed = false;
  const settings = { desktopWindowState: { x: 0, y: 0, width: 900, height: 600, maximized: false, fullscreen: false } };
  let applyMutation;
  const browserWindow = {
    id: 1,
    isDestroyed: () => destroyed,
    isMinimized: () => false,
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
    getNormalBounds: () => ({ x: 120, y: 120, width: 1200, height: 800 }),
    isMaximized: () => true,
    isFullScreen: () => false,
  };

  const pendingWrite = persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: (mutator) => new Promise((resolve, reject) => {
      applyMutation = async () => {
        try {
          Object.assign(settings, await mutator(settings));
          resolve();
        } catch (error) {
          reject(error);
        }
      };
    }),
  });

  destroyed = true;
  await applyMutation();
  await pendingWrite;

  assert.deepEqual(settings.desktopWindowState, {
    x: 120, y: 120, width: 1200, height: 800, maximized: true, fullscreen: false, boundsSource: 'normal',
  });
});

test('on macOS keeps the size the user resized to when native fullscreen leaves Electron an older one', async () => {
  const originalPlatform = process.platform;
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  try {
    let fullscreen = false;
    const settings = {};
    const browserWindow = {
      id: 1,
      isDestroyed: () => false,
      isMinimized: () => false,
      getBounds: () => (fullscreen ? { x: 0, y: 0, width: 1728, height: 1117 } : { x: 200, y: 150, width: 1300, height: 850 }),
      // Electron's frame from before the user's resize: still a valid rectangle.
      getNormalBounds: () => (fullscreen ? { x: 120, y: 120, width: 1000, height: 700 } : { x: 200, y: 150, width: 1300, height: 850 }),
      isMaximized: () => false,
      isFullScreen: () => fullscreen,
    };
    const persist = () => persistMainWindowState({
      browserWindow,
      mainWindowId: 1,
      quakeActive: false,
      minWidth: 800,
      minHeight: 520,
      mutateSettingsRoot: async (mutator) => { await mutator(settings); },
    });

    await persist();
    fullscreen = true;
    await persist();

    assert.deepEqual(settings.desktopWindowState, {
      x: 200, y: 150, width: 1300, height: 850, maximized: false, fullscreen: true, boundsSource: 'normal',
    });
  } finally {
    Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  }
});

test('quake keeps the windowed rectangle of a maximized window to restore later', () => {
  const browserWindow = {
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
    getNormalBounds: () => ({ x: 120, y: 120, width: 1200, height: 800 }),
    isMaximized: () => true,
    isFullScreen: () => false,
  };

  assert.deepEqual(captureQuakeRestoreState(browserWindow), {
    bounds: { x: 120, y: 120, width: 1200, height: 800 },
    maximized: true,
  });
});

test('quake leaves a maximized or fullscreen window alone without a windowed rectangle', () => {
  const maximized = {
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
    getNormalBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    isMaximized: () => true,
    isFullScreen: () => false,
  };
  const fullscreen = {
    getBounds: () => ({ x: 0, y: 0, width: 1600, height: 1000 }),
    getNormalBounds: () => { throw new Error('unavailable'); },
    isMaximized: () => false,
    isFullScreen: () => true,
  };

  assert.equal(captureQuakeRestoreState(maximized), null);
  assert.equal(captureQuakeRestoreState(fullscreen), null);
});

test('quake falls back to the reported bounds of a plain window', () => {
  const browserWindow = {
    getBounds: () => ({ x: 40, y: 50, width: 1000, height: 700 }),
    getNormalBounds: () => undefined,
    isMaximized: () => false,
    isFullScreen: () => false,
  };

  assert.deepEqual(captureQuakeRestoreState(browserWindow), {
    bounds: { x: 40, y: 50, width: 1000, height: 700 },
    maximized: false,
  });
});

test('trusts saved bounds of a maximized window only when they came from getNormalBounds', () => {
  assert.equal(savedWindowBoundsAreNormal(null), true);
  assert.equal(savedWindowBoundsAreNormal({ maximized: false, width: 1200, height: 800 }), true);
  assert.equal(savedWindowBoundsAreNormal({ maximized: true, width: 1612, height: 1043 }), false);
  assert.equal(
    savedWindowBoundsAreNormal({ maximized: true, width: 1200, height: 800, boundsSource: 'normal' }),
    true,
  );
  assert.equal(savedWindowBoundsAreNormal({ maximized: false, fullscreen: true, width: 1600, height: 1000 }), false);
  assert.equal(
    savedWindowBoundsAreNormal({ maximized: false, fullscreen: true, width: 1200, height: 800, boundsSource: 'normal' }),
    true,
  );
});

test('falls back to getBounds when the platform reports no usable normal bounds', async () => {
  const settings = {};
  const browserWindow = {
    id: 1,
    isDestroyed: () => false,
    isMinimized: () => false,
    isMaximized: () => false,
    isFullScreen: () => false,
    getNormalBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    getBounds: () => ({ x: 50, y: 60, width: 1200, height: 800 }),
  };

  await persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: async (mutator) => {
      Object.assign(settings, await mutator(settings));
    },
  });

  assert.deepEqual(settings.desktopWindowState, {
    x: 50, y: 60, width: 1200, height: 800, maximized: false, fullscreen: false, boundsSource: 'normal',
  });
});

test('leaves the saved state alone when a maximized window reports no usable normal bounds', async () => {
  const settings = { desktopWindowState: { x: 10, y: 10, width: 1200, height: 800, maximized: false, fullscreen: false } };
  let mutationRequested = false;
  const browserWindow = {
    id: 1,
    isDestroyed: () => false,
    isMinimized: () => false,
    isMaximized: () => true,
    isFullScreen: () => false,
    getNormalBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }),
    getBounds: () => ({ x: -7, y: -7, width: 1612, height: 1043 }),
  };

  await persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive: false,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: async (mutator) => {
      mutationRequested = true;
      Object.assign(settings, await mutator(settings));
    },
  });

  assert.equal(mutationRequested, false);
});

test('does not persist a different window or transient Quake geometry', async () => {
  let mutationRequested = false;
  const browserWindow = {
    id: 2,
    isDestroyed: () => false,
    isMinimized: () => false,
  };

  const write = (quakeActive) => persistMainWindowState({
    browserWindow,
    mainWindowId: 1,
    quakeActive,
    minWidth: 800,
    minHeight: 520,
    mutateSettingsRoot: async () => { mutationRequested = true; },
  });

  await write(false);
  await write(true);
  assert.equal(mutationRequested, false);
});
