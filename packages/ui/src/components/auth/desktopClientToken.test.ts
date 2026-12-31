import { describe, expect, test } from 'bun:test';
import { serveTestHttp } from '@/lib/test-http-server';

const windowTarget = new EventTarget();
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: Object.assign(windowTarget, { location: { origin: 'http://localhost:5180' } }),
});

const { getRuntimeBearerTokenSync } = await import('@/lib/runtime-auth');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { getActiveRelayTunnel, deactivateRelayTunnel } = await import('@/lib/relay/runtime-tunnel');
const { applyDesktopClientToken, captureRuntimeIdentity, installRenewedClientTokenAdoption } = await import('./desktopClientToken');

const renew = (apiBaseUrl: string, clientToken: string, detail: { owner?: string; isShared?: boolean } = {}) => {
  window.dispatchEvent(new CustomEvent('openchamber:client-token-renewed', { detail: { apiBaseUrl, clientToken, ...detail } }));
};

describe('a token another window of this app renewed', () => {
  test('signing in at a reused address keeps this window and its siblings working on the machine that answers', async () => {
    const realFetch = globalThis.fetch;
    Object.assign(globalThis, { fetch: async () => Response.json({ serverId: 'server-b' }) });
    const url = 'https://reused.example';
    let hosts = [{ id: 'a', url, label: 'a', serverId: 'server-a', clientToken: 'saved-token' }];
    Object.assign(window, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string, args?: { input: { hosts: typeof hosts } }) => {
          if (command === 'desktop_hosts_get') return { hosts };
          if (command === 'desktop_hosts_set') hosts = args?.input.hosts ?? [];
          return null;
        },
      },
    });
    try {
      const { buildRuntimeAuthHeaders } = await import('@/lib/runtime-auth');
      const authorization = async () => (await buildRuntimeAuthHeaders()).get('authorization');
      const open = () => switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'saved-token', runtimeKey: 'host:a', serverId: 'server-a' });
      open();
      expect(await authorization()).toBeNull();
      expect(await applyDesktopClientToken({ token: 'signed-in', serverId: 'server-b' }, captureRuntimeIdentity(), {})).toBe(true);
      expect(hosts).toMatchObject([{ serverId: 'server-b', clientToken: 'signed-in' }]);
      expect(await authorization()).toBe('Bearer signed-in');

      open();
      expect(await authorization()).toBeNull();
      installRenewedClientTokenAdoption();
      renew(url, 'signed-in');
      while (getRuntimeBearerTokenSync() !== 'signed-in') await new Promise((resolve) => setTimeout(resolve, 1));
      expect(await authorization()).toBe('Bearer signed-in');
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '' });
      globalThis.fetch = realFetch;
      Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
      Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    }
  });

  test('replaces the revoked token only for the server this window is on', () => {
    // Unlocking one window replaces this install's single client record on the
    // server, so every other window on that server holds a revoked token.
    switchRuntimeEndpoint({ apiBaseUrl: 'https://host-a.example/', clientToken: 'revoked-token', runtimeKey: 'host:a' });
    installRenewedClientTokenAdoption();

    renew('https://host-b.example', 'other-server-token');
    expect(getRuntimeBearerTokenSync()).toBe('revoked-token');

    renew('https://host-a.example', 'renewed-token');
    expect(getRuntimeBearerTokenSync()).toBe('renewed-token');
  });

  test('is not taken by the window of another machine saved at the same address', () => {
    const url = 'http://127.0.0.1:41000';
    installRenewedClientTokenAdoption();
    switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'token-b', runtimeKey: 'host:b' });
    renew(url, 'token-a', { owner: 'host:a', isShared: true });
    expect(getRuntimeBearerTokenSync()).toBe('token-b');
    renew(url, 'token-b2', { owner: 'host:b', isShared: true });
    expect(getRuntimeBearerTokenSync()).toBe('token-b2');

    switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'mini', runtimeKey: `url:${url}` });
    renew(url, 'token-a', { owner: 'host:a', isShared: true });
    expect(getRuntimeBearerTokenSync()).toBe('mini');
    renew(url, 'only', { owner: 'host:a', isShared: false });
    expect(getRuntimeBearerTokenSync()).toBe('only');

    switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'local-old', runtimeKey: 'local' });
    renew(url, 'local-new', { owner: 'local', isShared: true });
    expect(getRuntimeBearerTokenSync()).toBe('local-new');
  });
});

describe('a token issued by signing in on a machine reached through the relay', () => {
  test('replaces the refused token, is saved for that machine and leaves the relay connection open', async () => {
    // The relay address is the page's own origin: without the tunnel every request
    // lands on the desktop shell, which answers 503 for the machine.
    const relay = {
      relayUrl: 'wss://relay.example.com',
      serverId: 'server-1',
      hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'public-x', y: 'public-y' },
    };
    const host = { id: 'relay-1', label: 'Machine', url: 'relay://server-1', relay, clientToken: 'refused-token' };
    const saved: Array<{ id: string; clientToken?: string }> = [];
    let savedAsLocal = false;
    Object.assign(window, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string, args?: { input?: { hosts?: Array<{ id: string; clientToken?: string }> } }) => {
          if (command === 'desktop_hosts_get') {
            return { hosts: [host], defaultHostId: host.id, initialHostChoiceCompleted: true, localOrigin: window.location.origin };
          }
          if (command === 'desktop_hosts_set') {
            saved.push(...(args?.input?.hosts ?? []));
            if (args?.input && 'localClientToken' in args.input) savedAsLocal = true;
          }
          return null;
        },
      },
    });
    try {
      switchRuntimeEndpoint({ apiBaseUrl: window.location.origin, clientToken: host.clientToken, runtimeKey: 'host:relay-1', relay });
      const tunnel = getActiveRelayTunnel();
      expect(tunnel).not.toBeNull();

      expect(await applyDesktopClientToken({ token: 'signed-in-token' }, captureRuntimeIdentity(), {})).toBe(true);

      expect(getRuntimeBearerTokenSync()).toBe('signed-in-token');
      expect(getActiveRelayTunnel()).toBe(tunnel);

      // A renewal names a server by its address, and a relay window's address is the page,
      // which a dev build shares with the local server: that token belongs to another machine.
      installRenewedClientTokenAdoption();
      renew(window.location.origin, 'local-server-token');
      expect(getRuntimeBearerTokenSync()).toBe('signed-in-token');
      expect(getActiveRelayTunnel()).toBe(tunnel);
      // Saved for the machine, so the next window opens without asking again.
      expect(saved.map(({ id, clientToken }) => ({ id, clientToken }))).toEqual([{ id: 'relay-1', clientToken: 'signed-in-token' }]);
      expect(savedAsLocal).toBe(false);
    } finally {
      deactivateRelayTunnel();
      Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
      Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    }
  });
});

describe('signing in at an address two saved machines share', () => {
  test('saves the token and the server that answers for the window\'s own machine only', async () => {
    let answering: string | undefined = 'server-a-new';
    const answers = await serveTestHttp((_request, response) => { response.end(JSON.stringify({ serverId: answering })); });
    const url = answers.url.origin;
    const hosts = [
      { id: 'b', label: 'B', url, clientToken: 'token-b', serverId: 'server-b' },
      { id: 'a', label: 'A', url, clientToken: 'refused', serverId: 'server-a' },
    ];
    let saved: Array<{ id: string; clientToken?: string; serverId?: string }> = [];
    Object.assign(window, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string, args?: { input?: { hosts?: typeof saved } }) => {
          if (command === 'desktop_hosts_get') return { hosts, defaultHostId: 'a', initialHostChoiceCompleted: true, localOrigin: 'http://127.0.0.1:1' };
          if (command === 'desktop_hosts_set') saved = args?.input?.hosts ?? [];
          return null;
        },
      },
    });
    try {
      switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'refused', runtimeKey: 'host:a' });
      expect(await applyDesktopClientToken({ token: 'signed-in' }, captureRuntimeIdentity(), {})).toBe(true);
      expect(saved.map(({ id, clientToken, serverId }) => [id, clientToken, serverId])).toEqual([['b', 'token-b', 'server-b'], ['a', 'signed-in', 'server-a-new']]);

      switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'refused', runtimeKey: `url:${url}` });
      answering = 'server-a';
      expect(await applyDesktopClientToken({ token: 'from-mini-chat' }, captureRuntimeIdentity(), {})).toBe(true);
      expect(saved.map(({ id, clientToken }) => [id, clientToken])).toEqual([['b', 'token-b'], ['a', 'from-mini-chat']]);

      const before = saved;
      answering = 'server-a-new';
      hosts.forEach((host) => Reflect.deleteProperty(host, 'clientToken'));
      for (const runtimeKey of ['host:__env', 'host:removed']) {
        switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: null, runtimeKey });
        expect(await applyDesktopClientToken({ token: `from ${runtimeKey}` }, captureRuntimeIdentity(), {})).toBe(true);
        expect(saved).toBe(before);
      }
    } finally {
      answers.close();
      Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
      Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    }
  });
});

describe('signing in while another machine answers at the address', () => {
  test('keeps its token off the machine the window was opened for', async () => {
    let answering: string | undefined;
    const answers = await serveTestHttp((_request, response) => { response.end(JSON.stringify({ serverId: answering })); });
    const url = answers.url.origin;
    type Saved = { id: string; label: string; url: string; clientToken?: string; serverId?: string };
    let hosts: Saved[] = [];
    const writes: Saved[][] = [];
    Object.assign(window, {
      __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
      __OPENCHAMBER_DESKTOP__: {
        invoke: async (command: string, args?: { input?: { hosts?: Saved[] } }) => {
          if (command === 'desktop_hosts_get') return { hosts, defaultHostId: null, initialHostChoiceCompleted: true, localOrigin: 'http://127.0.0.1:1' };
          if (command === 'desktop_hosts_set') writes.push(args?.input?.hosts ?? []);
          return null;
        },
      },
    });
    const a = { id: 'a', label: 'A', url, clientToken: 'refused', serverId: 'server-a' };
    const b = { id: 'b', label: 'B', url: 'http://127.0.0.1:2', clientToken: 'old-b', serverId: 'server-b' };
    const signIn = async (runtimeKey: string, answeredBy: string | undefined, savedHosts: Saved[], serverId?: string) => {
      answering = answeredBy;
      hosts = savedHosts;
      writes.length = 0;
      const told: unknown[] = [];
      switchRuntimeEndpoint({ apiBaseUrl: url, clientToken: 'refused', runtimeKey });
      const signedIn = await applyDesktopClientToken({ token: 'new', serverId }, captureRuntimeIdentity(), {}, (machines) => told.push(machines));
      return { signedIn, told, tokens: writes.at(-1)?.map((host) => host.clientToken) ?? null, windowToken: getRuntimeBearerTokenSync() };
    };
    const refused = { signedIn: false, told: [{ answering: 'B', expected: 'A' }], tokens: ['refused', 'new'], windowToken: 'refused' };
    const signedInWith = (tokens: string[] | null) => ({ signedIn: true, told: [], tokens, windowToken: 'new' });
    const withoutId = { id: 'a', label: 'A', url, clientToken: 'refused' };
    try {
      expect(await signIn('host:a', 'server-b', [a, b])).toEqual(refused);
      expect(await signIn('host:a', 'server-b', [withoutId, { ...b, url }])).toEqual(refused);
      const { told } = await signIn('host:a', 'server-b', [{ ...a, label: 'https://user:pass@a.example/?token=secret' }, { ...b, label: 'https://user:pass@b.example/' }]);
      expect(told).toEqual([{ answering: 'https://b.example/', expected: 'https://a.example/?token=%5BREDACTED%5D' }]);
      expect(await signIn('host:a', 'server-b', [withoutId, b])).toEqual(signedInWith(['new', 'old-b']));
      expect(await signIn('host:a', 'reinstalled', [a, b])).toEqual(signedInWith(['new', 'old-b']));

      expect(await signIn('host:a', 'server-a', [a, b], 'server-b')).toEqual(refused);
      expect(await signIn('host:a', 'server-b', [a, b], 'server-a')).toEqual(signedInWith(['new', 'old-b']));

      for (const runtimeKey of [`url:${url}`, 'host:__env']) {
        expect(await signIn(runtimeKey, 'server-a', [a, b], 'server-b')).toEqual(signedInWith(['refused', 'new']));
        expect(await signIn(runtimeKey, 'server-a', [a, b])).toEqual(signedInWith(['new', 'old-b']));
        expect(await signIn(runtimeKey, 'server-b', [a, b])).toEqual(signedInWith(['refused', 'new']));
        expect(await signIn(runtimeKey, 'stranger', [a, b])).toEqual(signedInWith(null));
        expect(await signIn(runtimeKey, undefined, [a, b])).toEqual(signedInWith(null));
        expect(await signIn(runtimeKey, 'stranger', [withoutId, b])).toEqual(signedInWith(['new', 'old-b']));
      }
    } finally {
      answers.close();
      Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
      Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    }
  });
});
