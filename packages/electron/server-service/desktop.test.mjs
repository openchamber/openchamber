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

describe('when a rebuilt app replaces the running server', () => {
  test('the build id changes with the server code next to the service entry, so a rebuild never attaches to an older server', async () => {
    const { default: fs } = await import('node:fs');
    const { default: os } = await import('node:os');
    const { default: path } = await import('node:path');
    const { serviceBuildId } = await import('./desktop.mjs');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-build-id-'));
    try {
      const entry = path.join(dir, 'service.mjs');
      fs.writeFileSync(entry, 'export {};');
      const withoutServerBuild = serviceBuildId('2.9.0', entry);
      fs.writeFileSync(path.join(dir, 'server-build.json'), JSON.stringify({ server: 'aaaa' }));
      const first = serviceBuildId('2.9.0', entry);
      fs.writeFileSync(path.join(dir, 'server-build.json'), JSON.stringify({ server: 'bbbb' }));
      const second = serviceBuildId('2.9.0', entry);
      expect(first).not.toBe(withoutServerBuild);
      expect(second).not.toBe(first);
      expect(second.startsWith(withoutServerBuild)).toBe(true);
      fs.writeFileSync(path.join(dir, 'server-build.json'), '{"server":7}');
      expect(serviceBuildId('2.9.0', entry)).toBe(withoutServerBuild);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
