import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { linuxTransparencyPreference } from './linux-window-blur.mjs';
import { startWindowBlur } from './linux-window-blur-start.mjs';
import { attachWindowEvents, isNativeWindowVisible, setWindowTheme } from './window-events.mjs';

test('opening a light Mac instance leaves a system-following window on the OS scheme', () => {
  const nativeTheme = { themeSource: 'dark' };
  const main = { isDestroyed: () => false };
  const external = { isDestroyed: () => false };
  const desktop = {
    platform: 'darwin', app: { isPackaged: false }, nativeTheme,
    setAppearance: (window, _directory, source) => { window.appearance = source; },
  };
  setWindowTheme(main, 'system', desktop);
  setWindowTheme(external, 'light', desktop);
  assert.equal(nativeTheme.themeSource, 'system');
  assert.equal(main.appearance, 'system');
  assert.equal(external.appearance, 'light');
  setWindowTheme(main, 'dark', desktop);
  assert.equal(nativeTheme.themeSource, 'system');
  assert.equal(main.appearance, 'dark');
  assert.equal(external.appearance, 'light');
});

test('native visibility follows show, hide and minimize independently of focus', () => {
  const window = new EventEmitter();
  let visible = true;
  let minimized = false;
  let destroyed = false;
  Object.assign(window, {
    isVisible: () => visible,
    isMinimized: () => minimized,
    isDestroyed: () => destroyed,
  });
  const reported = [];
  const focus = [];
  attachWindowEvents(window, (target, event, detail) => {
    assert.equal(target, window);
    if (event === 'openchamber:window-focus') {
      focus.push(detail);
      return;
    }
    assert.equal(event, 'openchamber:window-visibility');
    reported.push(detail);
  });
  assert.equal(isNativeWindowVisible(window), true);
  window.emit('blur');
  window.emit('focus');
  assert.deepEqual(reported, []);
  assert.deepEqual(focus, [false, true]);
  minimized = true;
  window.emit('minimize');
  minimized = false;
  window.emit('restore');
  visible = false;
  window.emit('hide');
  visible = true;
  window.emit('show');
  assert.deepEqual(reported, [false, true, false, true]);
  destroyed = true;
  assert.equal(isNativeWindowVisible(window), false);
});

test('fullscreen transitions notify the renderer even without a resize event', () => {
  const window = new EventEmitter();
  const reported = [];
  attachWindowEvents(window, (target, event) => {
    assert.equal(target, window);
    reported.push(event);
  }, 'darwin');

  window.emit('enter-full-screen');
  window.emit('leave-full-screen');

  assert.deepEqual(reported, [
    'openchamber:window-resized',
    'openchamber:window-resized',
  ]);
});

test('macOS resizes still notify the renderer to refresh titlebar geometry', () => {
  const window = new EventEmitter();
  const reported = [];
  attachWindowEvents(window, (_target, event) => reported.push(event), 'darwin');

  window.emit('resize');

  assert.deepEqual(reported, ['openchamber:window-resized']);
});

test('fullscreen layout refreshes remain macOS-only', () => {
  const window = new EventEmitter();
  const reported = [];
  attachWindowEvents(window, (_target, event) => reported.push(event), 'win32');

  window.emit('resize');
  window.emit('enter-full-screen');
  window.emit('leave-full-screen');

  assert.deepEqual(reported, []);
});

test('Linux saves transparency for the next launch when this one has no blur', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-window-transparency-'));
  const sent = [];
  let handle;
  const mainFrame = {};
  const window = Object.assign(new EventEmitter(), {
    isDestroyed: () => false,
    setBackgroundColor: () => assert.fail('an opaque window was cleared'),
    webContents: {
      mainFrame,
      ipc: { handle: (channel, handler) => { if (channel === 'openchamber:window-transparency') handle = handler; } },
      send: (_channel, value) => sent.push(value),
    },
  });
  attachWindowEvents(window, () => {}, 'linux', {
    app: { isPackaged: false, getPath: () => userData },
    isLocalSender: () => true,
    readSettingsRoot: () => assert.fail('settings.json may not be the right one at launch'),
    mutateSettingsRoot: () => assert.fail('settings.json may not be the right one at launch'),
    windowBlur: { supported: true, active: false },
  });
  const event = { senderFrame: mainFrame };
  assert.equal(await handle(event), false);
  assert.equal(await handle(event, true), 'after-restart');
  assert.equal(linuxTransparencyPreference(userData).read(), true);
  assert.equal(await handle(event), 'after-restart');
  assert.equal(await handle(event, false), false);
  assert.deepEqual(sent, ['after-restart', false]);
  window.emit('closed');
  fs.rmSync(userData, { recursive: true, force: true });
});

test('Linux tells only the local page, once, that the last start failed', async () => {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-window-transparency-'));
  await linuxTransparencyPreference(userData).write(true);
  fs.writeFileSync(path.join(userData, 'window-transparency-start'), 'starting');
  await startWindowBlur({ userData, connect: async () => ({ supported: true, active: false }) });

  const handlers = new Map();
  const mainFrame = {};
  let local = true;
  const window = Object.assign(new EventEmitter(), {
    webContents: { mainFrame, ipc: { handle: (channel, handler) => handlers.set(channel, handler) } },
  });
  attachWindowEvents(window, () => {}, 'linux', {
    app: { isPackaged: false, getPath: () => userData },
    isLocalSender: () => local,
    windowBlur: { supported: true, active: false },
  });
  const ask = (senderFrame = mainFrame) => handlers.get('openchamber:take-window-transparency-failure')({ senderFrame });
  assert.throws(() => ask({}), /Local main frame required/);
  local = false;
  assert.throws(() => ask(), /Local main frame required/);
  local = true;
  assert.deepEqual([ask(), ask()], [true, false]);
  window.emit('closed');
  fs.rmSync(userData, { recursive: true, force: true });
});
