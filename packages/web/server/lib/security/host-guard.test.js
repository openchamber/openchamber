import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { guardServerHosts, isRebindSafeHost } from './host-guard.js';

describe('isRebindSafeHost', () => {
  it('accepts names a public website cannot point at this machine', () => {
    for (const host of [undefined, 'localhost:3000', '127.0.0.1:3000', '[::1]:3000', '192.168.1.20', 'app.localhost', 'mybox.local', 'openchamber:3000', 'nas.home.arpa', 'LOCALHOST.']) {
      expect(isRebindSafeHost(host), String(host)).toBe(true);
    }
  });

  it('refuses public names unless the administrator trusted them', () => {
    expect(isRebindSafeHost('evil.example:3000')).toBe(false);
    expect(isRebindSafeHost('localhost.evil.example')).toBe(false);
    expect(isRebindSafeHost('oc.corp.example')).toBe(false);
    expect(isRebindSafeHost('oc.corp.example:3000', new Set(['oc.corp.example']))).toBe(true);
  });
});

describe('guardServerHosts', () => {
  let server;
  afterEach(() => new Promise((resolve) => (server ? server.close(() => resolve()) : resolve())));

  const start = async ({ active }) => {
    server = http.createServer((_req, res) => res.end('ok'));
    guardServerHosts(server, {
      isActive: () => active,
      trustedHostnames: new Set(['oc.corp.example']),
      rejectUpgrade: (socket) => socket.destroy(),
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return server.address().port;
  };

  const statusFor = (port, host) => new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: '/', headers: { host } }, (res) => {
      res.resume();
      resolve(res.statusCode);
    }).on('error', reject);
  });

  it('refuses a rebinding host without a password and serves local and trusted hosts', async () => {
    const port = await start({ active: true });
    expect(await statusFor(port, `evil.example:${port}`)).toBe(403);
    expect(await statusFor(port, `localhost:${port}`)).toBe(200);
    expect(await statusFor(port, 'oc.corp.example')).toBe(200);
  });

  it('leaves every host to the password check when a password is set', async () => {
    const port = await start({ active: false });
    expect(await statusFor(port, `evil.example:${port}`)).toBe(200);
  });
});
