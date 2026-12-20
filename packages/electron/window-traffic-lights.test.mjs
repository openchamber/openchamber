import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { attachMacTrafficLightRefreshers, setMacTrafficLightHeaderHeight } from './window-traffic-lights.mjs';

const originalPlatform = process.platform;
const originalGetSystemVersion = process.getSystemVersion;
const appUrls = () => ['openchamber-ui://app', 'http://127.0.0.1:3000', undefined, 'https://host.test/team'];

beforeEach(() => {
  Object.defineProperty(process, 'platform', { value: 'darwin', configurable: true });
  process.getSystemVersion = () => '26.0';
});

afterEach(() => {
  Object.defineProperty(process, 'platform', { value: originalPlatform, configurable: true });
  process.getSystemVersion = originalGetSystemVersion;
});

const openWindow = (url) => {
  const window = new EventEmitter();
  window.webContents = Object.assign(new EventEmitter(), { mainFrame: { url } });
  window.isDestroyed = () => false;
  window.setWindowButtonVisibility = () => {};
  window.setWindowButtonPosition = (position) => { window.buttons = position; };
  attachMacTrafficLightRefreshers(window);
  window.emit('show');
  return window;
};
const report = (window, height, frame = window.webContents.mainFrame) => (
  setMacTrafficLightHeaderHeight(window, frame, height, appUrls)
);

test.each([
  'openchamber-ui://app/index.html?contextWindow=owner-123',
  'openchamber-ui://app/mini-chat.html?mode=draft',
  'http://127.0.0.1:3000/?session=ses_1',
  'https://host.test/team',
  'https://host.test/team/index.html',
])('the app page %s centers its own window buttons', (url) => {
  const window = openWindow(url);
  const other = openWindow(url);
  report(window, 60);
  expect(window.buttons).toEqual({ x: 14, y: 23 });
  expect(other.buttons).toEqual({ x: 14, y: 13 });
  window.emit('focus');
  expect(window.buttons).toEqual({ x: 14, y: 23 });
});

test.each([
  'https://elsewhere.test/',
  'https://host.test/',
  'https://host.test/teammate',
  'https://host.test/team/api/fs/raw?path=page.html',
  'openchamber-ui://other/index.html',
  'about:blank',
  '',
])('a page that is not the app cannot move the buttons: %s', (url) => {
  const window = openWindow(url);
  expect(() => report(window, 60)).toThrow('IPC not available for this origin');
  expect(window.buttons).toEqual({ x: 14, y: 13 });
});

test('an embedded, replaced or foreign frame cannot move the buttons', () => {
  const url = 'https://host.test/team';
  const window = openWindow(url);
  for (const frame of [{ url }, null, openWindow(url).webContents.mainFrame]) {
    expect(() => report(window, 60, frame)).toThrow('IPC not available for this origin');
  }
  expect(window.buttons).toEqual({ x: 14, y: 13 });
});

test.each([0, -1, 201, Infinity, NaN, '60', null, undefined])('refuses the height %p and keeps the last good one', (height) => {
  const window = openWindow('openchamber-ui://app/index.html');
  report(window, 60);
  expect(() => report(window, height)).toThrow('Invalid header height');
  expect(window.buttons).toEqual({ x: 14, y: 23 });
});

test('a committed document starts at the base position until it reports its height', () => {
  const window = openWindow('openchamber-ui://app/index.html');
  report(window, 60);
  window.webContents.emit('did-start-navigation');
  window.webContents.emit('did-navigate-in-page');
  expect(window.buttons).toEqual({ x: 14, y: 23 });

  window.webContents.mainFrame = { url: 'https://host.test/team' };
  window.webContents.emit('did-navigate');
  expect(window.buttons).toEqual({ x: 14, y: 13 });
  window.emit('focus');
  expect(window.buttons).toEqual({ x: 14, y: 13 });

  report(window, 80);
  expect(window.buttons).toEqual({ x: 14, y: 33 });
});
