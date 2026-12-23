import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workArea = { x: 0, y: 0, width: 1440, height: 1000 };
let displays = [{ workArea }];

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

mock.module('electron', () => ({
  app: { once: () => {}, isPackaged: false, getAppPath: () => '', getPath: () => dataDir, commandLine: { getSwitchValue: () => '' }, whenReady: async () => {} },
  BrowserWindow: class extends EventEmitter { show() {} focus() {} maximize() {} isDestroyed() { return false; } async loadURL() {} },
  nativeTheme: {},
  protocol: {},
  screen: {
    getDisplayMatching: (rect) => displays.reduce((best, display) => (
      overlap(display.workArea, rect) > overlap(best.workArea, rect) ? display : best
    )),
    getPrimaryDisplay: () => displays[0],
  },
}));
const { createEarlyWindow, takeEarlyWindow, buildMainWindowOptions, buildRendererAdditionalArguments, buildWindowChromeOptions, resolveSplashBackgroundColor, resolveMainWindowBounds, resolveRestoredWindowBounds, startLinuxWindowBlur } = await import('./early-startup.mjs');
const { readContextWindowState } = await import('./context-window.mjs');
const { linuxTransparencyPreference } = await import('./linux-window-blur.mjs');
const { installWindowBlurLog, takeWindowTransparencyFailure } = await import('./linux-window-blur-start.mjs');

const originalPlatform = process.platform;
const originalDataDir = process.env.OPENCHAMBER_DATA_DIR;
const originalTransparency = process.env.OPENCHAMBER_TRANSPARENT_WINDOW;
let dataDir;

const setPlatform = (platform) => {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true });
};

const writeSettings = (settings) => {
  fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify(settings));
};

const mainWindowOptions = () => buildMainWindowOptions({ bounds: null, backgroundColor: '#000000', additionalArguments: [] });

test.each(['darwin', 'win32'])('opaque %s windows start without blur but can enable it live', platform => {
  setPlatform(platform);
  const version = spyOn(os, 'release').mockReturnValue('10.0.22621');
  try {
    writeSettings({ desktopWindowTransparency: false });
    const options = mainWindowOptions();
    expect(options.backgroundColor).toBe('#000000');
    expect(options.vibrancy).toBeUndefined();
    expect(options.backgroundMaterial).toBeUndefined();
    expect(options.webPreferences.additionalArguments).toContain('--openchamber-window-transparency=0');
    writeSettings({});
    expect(mainWindowOptions().webPreferences.additionalArguments).toContain('--openchamber-window-transparency=1');
  } finally {
    version.mockRestore();
  }
});

beforeAll(() => {
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-early-startup-'));
  process.env.OPENCHAMBER_DATA_DIR = dataDir;
});

afterEach(() => {
  displays = [{ workArea }];
  setPlatform(originalPlatform);
  fs.rmSync(path.join(dataDir, 'settings.json'), { force: true });
  if (originalTransparency === undefined) delete process.env.OPENCHAMBER_TRANSPARENT_WINDOW;
  else process.env.OPENCHAMBER_TRANSPARENT_WINDOW = originalTransparency;
});

afterAll(() => {
  if (originalDataDir === undefined) delete process.env.OPENCHAMBER_DATA_DIR;
  else process.env.OPENCHAMBER_DATA_DIR = originalDataDir;
  fs.rmSync(dataDir, { recursive: true, force: true });
});

// Electron reads a present `frame: undefined` as false, so every case pins a
// boolean: only `true` gives the window the window manager's title bar.
test('Linux with the system title bar setting asks for the window manager frame', () => {
  setPlatform('linux');
  writeSettings({ desktopLinuxNativeFrame: true });
  const options = mainWindowOptions();
  expect(options.frame).toBe(true);
  expect(options.titleBarStyle).toBe('default');
});

test('Linux without the setting keeps the frameless window with the app title bar', () => {
  setPlatform('linux');
  const options = mainWindowOptions();
  expect(options.frame).toBe(false);
  expect(options.titleBarStyle).toBe('hidden');
});

test('Windows stays frameless even when the Linux setting is saved', () => {
  setPlatform('win32');
  writeSettings({ desktopLinuxNativeFrame: true });
  const options = mainWindowOptions();
  expect(options.frame).toBe(false);
  expect(options.titleBarStyle).toBe('hidden');
});

test.each([
  ['10.0.19045', false],
  ['10.0.22000', false],
  ['10.0.22621', true],
  ['10.0.26300', true],
])('Windows %s clears the canvas only when the window has Acrylic', (release, supported) => {
  setPlatform('win32');
  const version = spyOn(os, 'release').mockReturnValue(release);
  try {
    const options = mainWindowOptions();
    expect(options.backgroundMaterial).toBe(supported ? 'acrylic' : undefined);
    expect(options.backgroundColor).toBe(supported ? '#00000000' : '#000000');
    expect(options.webPreferences.additionalArguments.includes('--openchamber-acrylic=1')).toBe(supported);
    expect(options.transparent).toBe(false);
  } finally {
    version.mockRestore();
  }
});

test.each([
  ['behind the blur helper', true, { supported: true, active: true }, '1'],
  ['turned off since launch', false, { supported: true, active: true }, '0'],
  ['turned on since launch', true, { supported: true, active: false }, '0'],
  ['without blur support', true, { supported: false, active: false }, null],
])('Linux window %s', async (_name, enabled, blur, transparency) => {
  setPlatform('linux');
  await linuxTransparencyPreference(dataDir).write(enabled);
  await startLinuxWindowBlur(async () => ({ ...blur, restore: () => {} }));
  try {
    const options = mainWindowOptions();
    const args = options.webPreferences.additionalArguments;
    expect(options.transparent).toBe(blur.active);
    expect(options.backgroundColor).toBe(transparency === '1' ? '#00000000' : '#000000');
    expect(args.includes('--openchamber-acrylic=1')).toBe(blur.active);
    expect(args.find((arg) => arg.startsWith('--openchamber-window-transparency='))?.split('=')[1] ?? null).toBe(transparency);
    // Mini Chat is opaque and keeps its shadow.
    expect(buildWindowChromeOptions().transparent).toBe(false);
  } finally {
    await linuxTransparencyPreference(dataDir).write(false);
    await startLinuxWindowBlur(async () => ({ supported: false, active: false, restore: () => {} }));
  }
});

describe('a start with Linux window transparency on', () => {
  const lines = [];
  const attempts = [];
  let exitListener;
  let once;
  const preference = () => linuxTransparencyPreference(dataDir);
  const start = () => startLinuxWindowBlur(async ({ enabled }) => {
    attempts.push(enabled);
    return { supported: true, active: enabled, restore: () => {} };
  });
  const messages = () => lines.splice(0).map((line) => line[1]);

  beforeEach(async () => {
    setPlatform('linux');
    attempts.length = 0;
    const log = (level) => (...line) => lines.push([level, ...line]);
    installWindowBlurLog({ warn: log('warn'), error: log('error') });
    once = spyOn(process, 'once').mockImplementation((event, listener) => {
      if (event === 'exit') exitListener = listener;
      return process;
    });
    await preference().write(true);
  });
  afterEach(async () => {
    exitListener?.();
    once.mockRestore();
    setPlatform('linux');
    await preference().write(false);
    await start();
    takeEarlyWindow();
    lines.length = 0;
  });

  test('that never showed a window turns the setting off next time and says so once', async () => {
    await start();
    await start();
    expect(attempts).toEqual([true, false]);
    expect(preference().read()).toBe(false);
    expect(messages()).toEqual(['[window-blur] the last start with window transparency on never showed a window; turning it off']);
    expect([takeWindowTransparencyFailure(), takeWindowTransparencyFailure()]).toEqual([true, false]);

    await start();
    expect(messages()).toEqual([]);
    expect(takeWindowTransparencyFailure()).toBe(false);
  });

  test('that showed its window keeps the setting, even when the app is killed', async () => {
    await start();
    createEarlyWindow().browserWindow.emit('ready-to-show');
    await start();
    expect(attempts).toEqual([true, true]);
    expect(preference().read()).toBe(true);
    expect(takeWindowTransparencyFailure()).toBe(false);
    expect(messages()).toEqual(['[window-blur] the app did not quit normally last time, with window transparency on']);
  });

  test('that is quit before its window shows keeps the setting', async () => {
    await start();
    exitListener();
    await start();
    expect(attempts).toEqual([true, true]);
    expect(takeWindowTransparencyFailure()).toBe(false);
    expect(messages()).toEqual([]);
  });

  test('that opens no window in the background keeps the setting', async () => {
    process.argv.push('--background');
    try {
      await start();
      await Promise.resolve();
    } finally {
      process.argv.pop();
    }
    await start();
    expect(attempts).toEqual([true, true]);
  });

  test('goes without the helper when it cannot be recorded', async () => {
    const write = spyOn(fs, 'writeFileSync').mockImplementation(() => { throw new Error('read-only'); });
    try {
      await start();
    } finally {
      write.mockRestore();
    }
    expect(attempts).toEqual([false]);
    expect(preference().read()).toBe(true);
    expect(messages()).toEqual(['[window-blur] could not record the start']);
  });
});

test('macOS keeps the hidden title bar with its traffic lights', () => {
  setPlatform('darwin');
  writeSettings({ desktopLinuxNativeFrame: true });
  const options = mainWindowOptions();
  expect(options.frame).toBe(false);
  expect(options.titleBarStyle).toBe('hidden');
  expect(options.trafficLightPosition).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
});

test.each([
  ['linux', false, '1', true],
  ['linux', true, '1', false],
  ['linux', false, '', false],
  ['linux', false, 'true', false],
  ['win32', false, '1', false],
  ['darwin', false, '1', false],
])('window and renderer agree on native transparency for %s with native frame %s and opt-in %s', (platform, nativeFrame, requested, expected) => {
  setPlatform(platform);
  writeSettings({ desktopLinuxNativeFrame: nativeFrame });
  process.env.OPENCHAMBER_TRANSPARENT_WINDOW = requested;
  expect(mainWindowOptions().transparent).toBe(expected);
  expect(buildWindowChromeOptions().transparent).toBe(expected);
  expect(buildRendererAdditionalArguments()).toContain(`--openchamber-transparent-window=${expected ? '1' : '0'}`);
  if (expected) expect(resolveSplashBackgroundColor()).toBe('#00000000');
});

test('ignores the work-area size an older build saved while maximized', () => {
  writeSettings({
    desktopWindowState: { x: -7, y: -7, width: 1612, height: 1043, maximized: true, fullscreen: false },
  });
  expect(resolveMainWindowBounds()).toEqual({ bounds: { x: 0, y: 0, width: 1280, height: 800 }, maximized: true });
});

test('ignores a display size an older build saved while fullscreen', () => {
  writeSettings({
    desktopWindowState: { x: 0, y: 0, width: 1600, height: 1000, maximized: false, fullscreen: true },
  });
  expect(resolveMainWindowBounds()).toEqual({ bounds: { x: 0, y: 0, width: 1280, height: 800 }, maximized: false });
});

test('restores the windowed size saved while maximized', () => {
  writeSettings({
    desktopWindowState: { x: 120, y: 120, width: 1200, height: 800, maximized: true, fullscreen: false, boundsSource: 'normal' },
  });
  expect(resolveMainWindowBounds()).toEqual({ bounds: { x: 120, y: 120, width: 1200, height: 800 }, maximized: true });
});

test('restores a windowed size that predates the marker', () => {
  writeSettings({
    desktopWindowState: { x: 120, y: 120, width: 1200, height: 800, maximized: false, fullscreen: false },
  });
  expect(resolveMainWindowBounds()).toEqual({ bounds: { x: 120, y: 120, width: 1200, height: 800 }, maximized: false });
});

test('restores a small saved window at the restore floor', () => {
  writeSettings({
    desktopWindowState: { x: 120, y: 120, width: 800, height: 520, maximized: false, fullscreen: false, boundsSource: 'normal' },
  });
  expect(resolveMainWindowBounds()).toEqual({ bounds: { x: 120, y: 120, width: 900, height: 560 }, maximized: false });
});

test('ignores the display size an older build saved for a fullscreen panel window', () => {
  const saved = readContextWindowState({
    owners: [],
    bounds: { x: 0, y: 0, width: 1600, height: 1000, maximized: false, fullscreen: true },
  });
  expect(resolveRestoredWindowBounds(saved.bounds)).toEqual({ x: 0, y: 0, width: 1280, height: 800 });
});

test('keeps an older maximized window on its narrow display next to a wider one', () => {
  const portrait = { x: -600, y: 0, width: 600, height: 1000 };
  displays = [{ workArea }, { workArea: portrait }];
  writeSettings({
    desktopWindowState: { x: -600, y: 0, width: 600, height: 1000, maximized: true, fullscreen: false },
  });
  expect(resolveMainWindowBounds().bounds).toEqual({ x: -600, y: 0, width: 800, height: 800 });
});
