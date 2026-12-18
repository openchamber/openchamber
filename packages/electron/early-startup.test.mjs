import { afterAll, afterEach, beforeAll, expect, mock, spyOn, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const workArea = { x: 0, y: 0, width: 1440, height: 1000 };
let displays = [{ workArea }];

const overlap = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
  * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));

mock.module('electron', () => ({
  app: { isPackaged: false, getAppPath: () => '' },
  BrowserWindow: class {},
  nativeTheme: {},
  protocol: {},
  screen: {
    getDisplayMatching: (rect) => displays.reduce((best, display) => (
      overlap(display.workArea, rect) > overlap(best.workArea, rect) ? display : best
    )),
    getPrimaryDisplay: () => displays[0],
  },
}));
const { buildMainWindowOptions, buildRendererAdditionalArguments, buildWindowChromeOptions, resolveSplashBackgroundColor, resolveMainWindowBounds, resolveRestoredWindowBounds } = await import('./early-startup.mjs');
const { readContextWindowState } = await import('./context-window.mjs');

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
