import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { BROWSER_DEVICES_FILE, createBrowserDevices } from './browser-devices.js';

const record = { deviceId: 'browser-device-0001', token: 'oc_app_browser', apiUrl: 'https://api.example.test', encPub: 'enc', signPub: 'sign' };

describe.skipIf(process.platform === 'win32')('browser device records', () => {
  const dirs = [];
  afterEach(() => {
    vi.restoreAllMocks();
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  });

  it('never put a browser device token on disk readable by others, not even in the temporary file', () => {
    const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-browser-devices-'));
    dirs.push(dataDir);
    const browsers = createBrowserDevices({ dataDir, keys: { members: async () => null, status: () => [] } });
    const rename = fs.renameSync;
    const modes = [];
    vi.spyOn(fs, 'renameSync').mockImplementation((from, to) => {
      modes.push(fs.statSync(from).mode & 0o777);
      return rename(from, to);
    });
    const umask = process.umask(0);
    try {
      browsers.save('acc-1', 'key-1', record);
    } finally {
      process.umask(umask);
    }
    expect(modes).toEqual([0o600]);
    expect(fs.statSync(path.join(dataDir, BROWSER_DEVICES_FILE)).mode & 0o777).toBe(0o600);
  });
});
