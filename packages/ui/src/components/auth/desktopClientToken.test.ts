import { describe, expect, test } from 'bun:test';

const windowTarget = new EventTarget();
Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: Object.assign(windowTarget, { location: { origin: 'openchamber-ui://app' } }),
});

const { getRuntimeBearerTokenSync } = await import('@/lib/runtime-auth');
const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
const { installRenewedClientTokenAdoption } = await import('./desktopClientToken');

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
