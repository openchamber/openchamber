import { expect, mock, test } from 'bun:test';
import { EventEmitter } from 'node:events';

const workArea = { x: 0, y: 0, width: 1440, height: 1000 };

mock.module('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '' },
  BrowserWindow: class {},
  nativeTheme: {},
  protocol: {},
  screen: {
    getDisplayMatching: () => ({ workArea }),
    getPrimaryDisplay: () => ({ workArea }),
  },
}));

const { createContextWindowController } = await import('./context-window-controller.mjs');
const { hideWindow, showWindow } = await import('./window-hide.mjs');

const OWNER_ID = '6f1c2a7e-8b1d-4c3a-9f00-123456789abc';

const createFakeWindow = ({ url = 'openchamber-ui://app/index.html', fullScreen = false } = {}) => {
  const win = new EventEmitter();
  win.calls = [];
  win.destroyed = false;
  win.visible = true;
  win.minimized = false;
  win.maximized = false;
  win.fullScreen = fullScreen;
  win.webContents = { getURL: () => url };
  win.isDestroyed = () => win.destroyed;
  win.isVisible = () => win.visible;
  win.isMinimized = () => win.minimized;
  win.isMaximized = () => win.maximized;
  win.isFullScreen = () => win.fullScreen;
  win.getBounds = () => ({ x: 0, y: 0, width: 1200, height: 800 });
  win.setBounds = () => {};
  win.maximize = () => {
    win.maximized = true;
    win.calls.push('maximize');
  };
  win.setFullScreen = (value) => {
    win.fullScreen = value;
    win.calls.push(`setFullScreen:${value}`);
  };
  win.hide = () => {
    win.visible = false;
    win.calls.push('hide');
  };
  win.show = () => {
    win.visible = true;
    win.calls.push('show');
  };
  win.showInactive = () => {
    win.visible = true;
    win.calls.push('showInactive');
  };
  win.focus = () => win.calls.push('focus');
  win.moveTop = () => win.calls.push('moveTop');
  win.restore = () => {
    win.minimized = false;
    win.calls.push('restore');
  };
  win.close = () => {
    win.destroyed = true;
    win.calls.push('close');
    win.emit('closed');
  };
  return win;
};

const setup = ({ platform }) => {
  const owner = createFakeWindow();
  const createdPanels = [];
  const controller = createContextWindowController({
    BrowserWindow: { getAllWindows: () => [owner, ...createdPanels] },
    createBrowserWindow: () => {
      const panel = createFakeWindow();
      createdPanels.push(panel);
      return panel;
    },
    nextWindowLabel: () => `context-${createdPanels.length + 1}`,
    resolveRuntimeConfig: () => ({}),
    mutateSettingsRoot: async () => {},
    emitToWindow: () => {},
    isQuitting: () => false,
    isMainWindow: (win) => win === owner,
    isBrowserPanelPopup: () => false,
    log: { warn: () => {} },
    platform,
  });

  controller.invoke(owner, 'desktop_open_context_window', { ownerId: OWNER_ID });
  return { owner, panel: createdPanels[0], controller };
};

test('on macOS, owner occlusion hide/show events do not hide or flicker the detached panel', () => {
  const { owner, panel } = setup({ platform: 'darwin' });

  owner.emit('hide');
  owner.emit('show');
  owner.emit('hide');
  owner.emit('show');

  expect(panel.calls).toEqual([]);
  expect(panel.isVisible()).toBe(true);
});

test('on macOS, explicit hideWindow and showWindow hide and restore the detached panel', () => {
  const { owner, panel } = setup({ platform: 'darwin' });

  hideWindow(owner, 'darwin');
  expect(panel.calls).toEqual(['hide']);
  expect(panel.isVisible()).toBe(false);

  showWindow(owner);
  expect(panel.calls).toEqual(['hide', 'showInactive']);
  expect(panel.isVisible()).toBe(true);
});

test('on macOS, showWindow does not showInactive a panel that was not hidden with owner', () => {
  const { owner, panel } = setup({ platform: 'darwin' });
  panel.visible = false;

  showWindow(owner);

  expect(panel.calls).toEqual([]);
});

test('on macOS, closing the panel stops following owner visibility changes', () => {
  const { owner, panel } = setup({ platform: 'darwin' });
  panel.close();
  panel.calls.length = 0;

  hideWindow(owner, 'darwin');
  showWindow(owner);

  expect(panel.calls).toEqual([]);
});

test('on Windows and Linux, the detached panel still follows owner hide and show events', () => {
  for (const platform of ['win32', 'linux']) {
    const { owner, panel } = setup({ platform });

    owner.emit('hide');
    expect(panel.calls).toEqual(['hide']);

    owner.emit('show');
    expect(panel.calls).toEqual(['hide', 'showInactive']);
  }
});
