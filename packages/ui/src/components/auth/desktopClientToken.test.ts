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

const renew = (apiBaseUrl: string, clientToken: string) => {
  window.dispatchEvent(new CustomEvent('openchamber:client-token-renewed', { detail: { apiBaseUrl, clientToken } }));
};

describe('a token another window of this app renewed', () => {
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

      expect(await applyDesktopClientToken('signed-in-token', captureRuntimeIdentity(), {})).toBe(true);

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
    const answers = await serveTestHttp((_request, response) => { response.end(JSON.stringify({ serverId: 'server-a-new' })); });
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
      expect(await applyDesktopClientToken('signed-in', captureRuntimeIdentity(), {})).toBe(true);
      expect(saved.map(({ id, clientToken, serverId }) => [id, clientToken, serverId])).toEqual([['b', 'token-b', 'server-b'], ['a', 'signed-in', 'server-a-new']]);
    } finally {
      answers.close();
      Reflect.deleteProperty(window, '__OPENCHAMBER_ELECTRON__');
      Reflect.deleteProperty(window, '__OPENCHAMBER_DESKTOP__');
    }
  });
});
