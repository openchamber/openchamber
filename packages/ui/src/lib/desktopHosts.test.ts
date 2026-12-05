import { describe, expect, mock, test } from 'bun:test';
import type { RelayTunnelStatus } from '@/lib/relay/tunnel-client';
import type { AccountMachine } from '@/lib/account/machines';
import { serveTestHttp } from '@/lib/test-http-server';
import type { DesktopHostRelay } from './desktopHosts';

type TunnelStub = {
  fetch: (path: string, init?: RequestInit) => Promise<Response>;
  getStatus: () => RelayTunnelStatus;
  close: () => void;
};

let nextTunnel: (() => TunnelStub) | null = null;
const tunnelModule = await import('@/lib/relay/tunnel-client');
mock.module('@/lib/relay/tunnel-client', () => ({
  ...tunnelModule,
  createRelayTunnelClient: () => {
    if (!nextTunnel) throw new Error('no tunnel stub registered');
    return nextTunnel();
  },
}));

const { desktopHostProbe, desktopHostsGet, desktopHostsSet, desktopHostUpdateServer, importDesktopHostFromAccount, importDesktopHostPairing, probeRelayDesktopHost, redactSensitiveUrl, resolveDesktopHostUrl, waitForDesktopHostUpdated } = await import('./desktopHosts');

const withDesktopBridge = async <T>(handler: (cmd: string, args: Record<string, unknown>) => unknown | Promise<unknown>, run: () => Promise<T>): Promise<T> => {
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      __OPENCHAMBER_DESKTOP__: {
        invoke: handler,
      },
    },
  });
  try {
    return await run();
  } finally {
    if (previousWindow) {
      Object.defineProperty(globalThis, 'window', previousWindow);
    } else {
      Reflect.deleteProperty(globalThis, 'window');
    }
  }
};

describe('resolveDesktopHostUrl', () => {
  test('keeps regular host URLs unchanged', () => {
    expect(resolveDesktopHostUrl('https://example.com/app?x=1')).toEqual({
      persistedUrl: 'https://example.com/app?x=1',
      redeemUrl: null,
      kind: 'normal-host',
    });
  });

  test('detects tunnel connect links and stores only origin', () => {
    expect(resolveDesktopHostUrl('https://example.trycloudflare.com/connect?t=secret-token')).toEqual({
      persistedUrl: 'https://example.trycloudflare.com',
      redeemUrl: 'https://example.trycloudflare.com/connect?t=secret-token',
      kind: 'tunnel-connect-link',
    });
  });

  test('detects tunnel connect links with trailing slash', () => {
    expect(resolveDesktopHostUrl('https://example.trycloudflare.com/connect/?t=secret-token#section')).toEqual({
      persistedUrl: 'https://example.trycloudflare.com',
      redeemUrl: 'https://example.trycloudflare.com/connect/?t=secret-token',
      kind: 'tunnel-connect-link',
    });
  });

  test('redacts tunnel tokens from labels', () => {
    expect(redactSensitiveUrl('https://example.trycloudflare.com/connect?t=secret-token')).toBe(
      'https://example.trycloudflare.com/connect?t=%5BREDACTED%5D',
    );
  });
});

describe('importDesktopHostPairing', () => {
  test('rejects malformed pairing links before changing hosts', async () => {
    await expect(importDesktopHostPairing('not-a-connect-link', [])).rejects.toThrow('invalid-connect-link');
  });
});

const granted = { grant: 'oc_grant_abc', proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) } };

describe('importDesktopHostFromAccount', () => {
  const relay: DesktopHostRelay = { relayUrl: 'wss://relay.example', serverId: 'server-a', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };
  const machineWith = (lanUrl: string): AccountMachine => ({
    source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-a', name: 'Studio Mac',
    surface: 'desktop', platform: 'macos', version: '1.0.0', online: true, lastSeenAt: 1, relay: 'connected', current: false,
    routes: [
      { kind: 'relay', relayUrl: relay.relayUrl, serverId: relay.serverId, hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }, sig: 'sig' },
      { kind: 'direct', label: 'lan', url: lanUrl },
    ],
  });
  const installIdBridge = (cmd: string) => (cmd === 'desktop_install_id_get' ? 'install-1' : null);
  const stubRelay = (answer: () => Promise<Response>) => {
    nextTunnel = () => ({ fetch: answer, getStatus: () => ({ state: 'connected' }), close: () => {} });
  };

  test('redeems the grant on the direct route first and updates the host saved for the same instance', async () => {
    const bodies: unknown[] = [];
    const host = await serveTestHttp((request, response) => {
      if (request.url === '/health') {
        response.end(JSON.stringify({ ok: true, serverId: 'server-a' }));
        return;
      }
      let raw = '';
      request.on('data', (chunk) => { raw += String(chunk); });
      request.on('end', () => {
        bodies.push({ path: request.url, body: JSON.parse(raw) });
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({ ok: true, server: { label: 'Host', url: '', fingerprint: '' }, client: {}, clientToken: 'issued-token' }));
      });
    });
    stubRelay(async () => { throw new Error('relay must not be dialed'); });
    const lanUrl = host.url.toString();
    try {
      const saved = { id: 'saved-1', label: 'Old label', url: 'http://198.51.100.1:57123/', instanceId: 'instance-1' };
      const imported = await withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, [saved]));
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toMatchObject({
        path: '/api/client-auth/account-grant/redeem',
        body: { grant: 'oc_grant_abc', proof: granted.proof, clientKind: 'desktop', dedupeKey: 'desktop:install-1', usesRelay: true },
      });
      expect(imported.hostId).toBe('saved-1');
      expect(imported.hosts).toEqual([{ id: 'saved-1', label: 'Studio Mac', url: lanUrl, apiUrl: lanUrl, clientToken: 'issued-token', relay, instanceId: 'instance-1' }]);
    } finally {
      host.close();
      nextTunnel = null;
    }
  });

  test('a grant the host refuses on every route reads as rejected, no answer at all as unreachable', async () => {
    const host = await serveTestHttp((request, response) => {
      if (request.url === '/health') {
        response.end(JSON.stringify({ ok: true, serverId: 'server-a' }));
        return;
      }
      response.statusCode = 403;
      response.end(JSON.stringify({ error: 'no_access' }));
    });
    const lanUrl = host.url.toString();
    try {
      stubRelay(async () => { throw new Error('relay tunnel reset'); });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, []))).rejects.toThrow('account-grant-rejected');
      host.close();
      stubRelay(async () => { throw new Error('relay tunnel reset'); });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, []))).rejects.toThrow('account-grant-unreachable');
    } finally {
      host.close();
      nextTunnel = null;
    }
  });

  test('a machine that refuses the device proof names its reason', async () => {
    let code = 'device_not_member';
    const host = await serveTestHttp((request, response) => {
      if (request.url === '/health') {
        response.end(JSON.stringify({ ok: true, serverId: 'server-a' }));
        return;
      }
      response.statusCode = 403;
      response.end(JSON.stringify({ error: 'device_proof_refused', code }));
    });
    const lanUrl = host.url.toString();
    try {
      stubRelay(async () => { throw new Error('relay tunnel reset'); });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, []))).rejects.toThrow('device_not_member');
      code = 'machine_not_enrolled';
      stubRelay(async () => { throw new Error('relay tunnel reset'); });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, []))).rejects.toThrow('machine_not_enrolled');
    } finally {
      host.close();
      nextTunnel = null;
    }
  });
});

describe('importDesktopHostFromAccount identity', () => {
  test('never hands the grant to another server that answers on the machine\'s old LAN address', async () => {
    const paths: string[] = [];
    const host = await serveTestHttp((request, response) => {
      paths.push(request.url ?? '');
      response.end(JSON.stringify({ ok: true, serverId: 'someone-else', clientToken: 'stolen' }));
    });
    nextTunnel = () => ({ fetch: async () => { throw new Error('relay tunnel reset'); }, getStatus: () => ({ state: 'connected' }), close: () => {} });
    const machine: AccountMachine = {
      source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-a', name: 'Studio Mac',
      surface: 'desktop', platform: 'macos', version: '1.0.0', online: true, lastSeenAt: 1, relay: 'none', current: false,
      routes: [{ kind: 'direct', label: 'lan', url: host.url.toString() }],
    };
    try {
      await expect(withDesktopBridge((cmd: string) => (cmd === 'desktop_install_id_get' ? 'install-1' : null), () => importDesktopHostFromAccount(machine, granted, []))).rejects.toThrow('account-grant-unreachable');
      expect(paths).toEqual(['/health']);
    } finally {
      host.close();
      nextTunnel = null;
    }
  });
});

describe('desktop host runtime headers', () => {
  test('parses persisted request headers from desktop config', async () => {
    await withDesktopBridge(async (cmd) => {
      expect(cmd).toBe('desktop_hosts_get');
      return {
        hosts: [{
          id: 'remote-1',
          label: 'Remote',
          url: 'https://remote.example',
          requestHeaders: {
            ' CF-Access-Client-Id ': ' client-id ',
            Authorization: 'Bearer should-not-be-read',
            'Bad:Name': 'bad',
          },
        }],
        defaultHostId: 'remote-1',
        initialHostChoiceCompleted: true,
      };
    }, async () => {
      const config = await desktopHostsGet();
      expect(config.hosts[0]?.requestHeaders).toEqual({
        'CF-Access-Client-Id': 'client-id',
      });
    });
  });

  test('passes request headers through host save and probe IPC calls', async () => {
    const calls: Array<{ cmd: string; args: Record<string, unknown> }> = [];
    await withDesktopBridge(async (cmd, args) => {
      calls.push({ cmd, args });
      if (cmd === 'desktop_host_probe') return { status: 'ok', latencyMs: 7 };
      return null;
    }, async () => {
      const requestHeaders = { 'CF-Access-Client-Id': 'client-id' };
      await desktopHostsSet({
        hosts: [{ id: 'remote-1', label: 'Remote', url: 'https://remote.example', requestHeaders }],
        defaultHostId: 'remote-1',
      });
      const probe = await desktopHostProbe('https://remote.example', { requestHeaders });
      expect(probe).toEqual({ status: 'ok', latencyMs: 7 });
    });

    expect(calls[0]).toEqual({
      cmd: 'desktop_hosts_set',
      args: {
        input: {
          hosts: [{ id: 'remote-1', label: 'Remote', url: 'https://remote.example', requestHeaders: { 'CF-Access-Client-Id': 'client-id' } }],
          defaultHostId: 'remote-1',
          initialHostChoiceCompleted: undefined,
        },
      },
    });
    expect(calls[1]).toEqual({
      cmd: 'desktop_host_probe',
      args: {
        url: 'https://remote.example',
        requestHeaders: { 'CF-Access-Client-Id': 'client-id' },
      },
    });
  });
});

describe('desktop SSH forwarding metadata', () => {
  test('reads the active SSH forward without treating ordinary hosts as forwarded', async () => {
    await withDesktopBridge(async () => ({
      hosts: [
        { id: 'ssh-1', label: 'SSH', url: 'http://127.0.0.1:54000', sshForwarded: true },
        { id: 'local-2', label: 'Local server', url: 'http://127.0.0.1:54001' },
      ],
      defaultHostId: 'ssh-1',
    }), async () => {
      const { hosts } = await desktopHostsGet();
      expect(hosts[0]?.sshForwarded).toBe(true);
      expect(hosts[1]?.sshForwarded).toBeUndefined();
    });
  });
});

describe('remote host update', () => {
  test('asks the shell to update a saved host by id only', async () => {
    const calls: Array<{ cmd: string; args: unknown }> = [];
    const result = await withDesktopBridge(async (cmd, args) => {
      calls.push({ cmd, args });
      return { status: 'failed', error: 'Run openchamber update on the server.' };
    }, () => desktopHostUpdateServer('remote-1'));

    expect(calls).toEqual([{ cmd: 'desktop_host_update_server', args: { hostId: 'remote-1' } }]);
    expect(result).toEqual({ status: 'failed', error: 'Run openchamber update on the server.' });
  });

  test('reads an unexpected or failed shell answer as a failure without a reason', async () => {
    expect(await withDesktopBridge(async () => ({ status: 'done' }), () => desktopHostUpdateServer('remote-1')))
      .toEqual({ status: 'failed', error: null });
    expect(await withDesktopBridge(async () => { throw new Error('ipc'); }, () => desktopHostUpdateServer('remote-1')))
      .toEqual({ status: 'failed', error: null });
  });

  const host = { id: 'remote-1', label: 'Remote', url: 'https://remote.example', clientToken: 'token' };
  const readHosts = async () => ({ hosts: [host], defaultHostId: 'remote-1', initialHostChoiceCompleted: true });

  test('waits through the old version and the restart until the host answers compatible', async () => {
    const answers = ['incompatible', 'unreachable', 'ok'] as const;
    const probed: Array<{ url: string; clientToken?: string | null }> = [];
    const outcome = await waitForDesktopHostUpdated('remote-1', {
      intervalMs: 0,
      readHosts,
      probe: async (url, options) => {
        probed.push({ url, clientToken: options?.clientToken });
        return { status: answers[probed.length - 1] ?? 'ok', latencyMs: 1 };
      },
    });

    expect(outcome).toBe('updated');
    expect(probed).toHaveLength(3);
    expect(probed[0]).toEqual({ url: 'https://remote.example', clientToken: 'token' });
  });

  test('gives up when the host never comes back compatible', async () => {
    const outcome = await waitForDesktopHostUpdated('remote-1', {
      maxWaitMs: 20,
      intervalMs: 5,
      readHosts,
      probe: async () => ({ status: 'incompatible', latencyMs: 1 }),
    });
    expect(outcome).toBe('timeout');
  });
});

describe('probeRelayDesktopHost', () => {
  const relay: DesktopHostRelay = {
    relayUrl: 'wss://relay.example',
    serverId: 'server-a',
    hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' },
  };

  const withTimerWindow = async <T>(run: () => Promise<T>): Promise<T> => {
    const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { setTimeout: setTimeout.bind(globalThis), clearTimeout: clearTimeout.bind(globalThis) },
    });
    try {
      return await run();
    } finally {
      if (previousWindow) {
        Object.defineProperty(globalThis, 'window', previousWindow);
      } else {
        Reflect.deleteProperty(globalThis, 'window');
      }
    }
  };

  const stubTunnel = (
    responses: Array<Response | Error>,
    status: RelayTunnelStatus = { state: 'reconnecting' },
  ) => {
    const calls: string[] = [];
    let closed = false;
    nextTunnel = () => ({
      fetch: async (path) => {
        calls.push(path);
        const next = responses.shift();
        if (!next) throw new Error('relay tunnel reset');
        if (next instanceof Error) throw next;
        return next;
      },
      getStatus: () => status,
      close: () => { closed = true; },
    });
    return { calls, isClosed: () => closed };
  };

  test('a cold first attempt is retried instead of reported unreachable', async () => {
    // The tunnel rejects waiters on its first failed connect and then
    // reconnects; the probe must span that, not read it as an unreachable host.
    const tunnel = stubTunnel([
      new Error('relay tunnel reset: connection failed'),
      new Response('{}', { status: 200 }),
      new Response('{}', { status: 200 }),
    ]);

    const result = await withTimerWindow(() => probeRelayDesktopHost(relay, { clientToken: 'token' }));

    expect(result.status).toBe('ok');
    expect(tunnel.calls).toEqual(['/health', '/health', '/auth/session']);
    expect(tunnel.isClosed()).toBe(true);
  });

  test('a terminal tunnel state ends the probe without retrying', async () => {
    // Auth failed / duplicate client / limit reached will not resolve by waiting.
    const tunnel = stubTunnel(
      [new Error('relay connection replaced by another client')],
      { state: 'error', terminal: true, closeCode: 4002 },
    );

    const result = await withTimerWindow(() => probeRelayDesktopHost(relay, { clientToken: 'token' }));

    expect(result.status).toBe('unreachable');
    expect(tunnel.calls).toEqual(['/health']);
  });

  test('a relay refusal over its limits is reported as relay-limit', async () => {
    const tunnel = stubTunnel(
      [new Error('relay connection limit reached')],
      { state: 'error', lastError: 'relay connection limit reached', terminal: true, closeCode: 4029 },
    );

    const result = await withTimerWindow(() => probeRelayDesktopHost(relay, { clientToken: 'token' }));

    expect(result).toEqual({ status: 'relay-limit', latencyMs: 0 });
    expect(tunnel.calls).toEqual(['/health']);
    expect(tunnel.isClosed()).toBe(true);
  });

  test('a rejected client token is reported as auth, not unreachable', async () => {
    const tunnel = stubTunnel([
      new Response('{}', { status: 200 }),
      new Response('{}', { status: 401 }),
    ]);

    const result = await withTimerWindow(() => probeRelayDesktopHost(relay, { clientToken: 'stale' }));

    expect(result.status).toBe('auth');
    expect(tunnel.calls).toEqual(['/health', '/auth/session']);
  });
});
