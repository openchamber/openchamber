import { describe, expect, test } from 'bun:test';

import { isServerServiceEnabled, serverServiceSwitch } from './desktop.mjs';

describe('which server the desktop app runs', () => {
  test('a packaged app runs the server as its own process, except from an AppImage', () => {
    expect(isServerServiceEnabled({ env: {}, packaged: true, platform: 'darwin' })).toBe(true);
    expect(isServerServiceEnabled({ env: {}, packaged: true, platform: 'win32' })).toBe(true);
    expect(isServerServiceEnabled({ env: {}, packaged: true, platform: 'linux' })).toBe(true);
    expect(isServerServiceEnabled({ env: { APPIMAGE: '/tmp/OpenChamber.AppImage' }, packaged: true, platform: 'linux' })).toBe(false);
    expect(isServerServiceEnabled({ env: {}, packaged: false, platform: 'darwin' })).toBe(false);
  });

  test('OPENCHAMBER_DESKTOP_SERVICE turns it on or off for diagnostics', () => {
    expect(isServerServiceEnabled({ env: { OPENCHAMBER_DESKTOP_SERVICE: '0' }, packaged: true, platform: 'darwin' })).toBe(false);
    expect(isServerServiceEnabled({ env: { OPENCHAMBER_DESKTOP_SERVICE: '1' }, packaged: false, platform: 'darwin' })).toBe(true);
    expect(serverServiceSwitch({ OPENCHAMBER_DESKTOP_SERVICE: '0' })).toBe('off');
    expect(serverServiceSwitch({ OPENCHAMBER_DESKTOP_SERVICE: 'yes' })).toBe('default');
  });
});
