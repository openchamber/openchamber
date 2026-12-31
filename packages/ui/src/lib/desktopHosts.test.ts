import { describe, expect, mock, test } from 'bun:test';
import type { RelayTunnelStatus } from '@/lib/relay/tunnel-client';
import type { AccountMachine } from '@/lib/account/machines';
import { serveTestHttp } from '@/lib/test-http-server';
import { encodePairingConnectionPayload } from './connectionPayload';
import { pairingConnectOrder, type PairingEndpointCandidate } from './pairingCandidates';
import type { DesktopHost, DesktopHostRelay } from './desktopHosts';
import { onIdleClock } from '@/test/idle-clock';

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

const { desktopHostProbe, desktopHostsGet, desktopHostsPatch, desktopHostsSet, desktopHostUpdateServer, importDesktopHostFromAccount, importDesktopHostPairing, probeRelayDesktopHost, redactSensitiveUrl, resolveDesktopHostUrl, upsertRedeemedHost, waitForDesktopHostUpdated } = await import('./desktopHosts');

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

  const headerLink = (url: string, headers?: Record<string, string>, serverId?: string) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({
    v: 2, pairingId: 'pair_1', secret: 'secret_1', label: 'Proxied', candidates: [{ type: 'lan', url }], headers, serverId,
  })).toString('base64url')}`;
  const installIdBridge = (cmd: string) => (cmd === 'desktop_install_id_get' ? 'install-1' : null);

  test('tries the addresses in the order the confirmation names them, and falls back to the next', async () => {
    const tried: string[] = [];
    const serve = (name: string, status: number) => serveTestHttp((_request, response) => {
      tried.push(name);
      response.statusCode = status;
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ clientToken: 'link-token' }));
    });
    const first = await serve('first', 503);
    const second = await serve('second', 200);
    const addresses = [first, second].map((server) => server.url.origin);
    const candidates: PairingEndpointCandidate[] = [
      { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'srv', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } },
      { type: 'tunnel', url: addresses[0], priority: 20 },
      { type: 'lan', url: addresses[1], priority: 10 },
    ];
    try {
      expect(pairingConnectOrder(candidates).map((candidate) => (candidate.type === 'relay' ? 'relay' : candidate.url))).toEqual([...addresses, 'relay']);
      const link = encodePairingConnectionPayload({ v: 2, pairingId: 'pair_1', secret: 'secret_1', candidates });
      const imported = await withDesktopBridge(installIdBridge, () => importDesktopHostPairing(link, []));
      expect(tried).toEqual(['first', 'second']);
      expect(imported.hosts[0]?.url).toBe(addresses[1]);
    } finally {
      first.close();
      second.close();
    }
  });

  test('a link whose relay belongs to another server than the one it names is refused before any request', async () => {
    let requests = 0;
    const named = await serveTestHttp((_request, response) => {
      requests += 1;
      response.end(JSON.stringify({ clientToken: 'issued-token', serverId: 'a'.repeat(43) }));
    });
    try {
      const link = encodePairingConnectionPayload({ v: 2, pairingId: 'pair_1', secret: 'secret_1', serverId: 'a'.repeat(43), candidates: [
        { type: 'lan', url: named.url.origin },
        { type: 'relay', relayUrl: 'wss://relay.example/ws', serverId: 'b'.repeat(43), hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } },
      ] });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostPairing(link, []))).rejects.toThrow('server-mismatch');
      expect(requests).toBe(0);
    } finally {
      named.close();
    }
  });

  test('never follows a redirect with the one-time secret', async () => {
    const reached: string[] = [];
    const elsewhere = await serveTestHttp((request, response) => {
      reached.push(request.url ?? '');
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ clientToken: 'stolen' }));
    });
    const listed = await serveTestHttp((request, response) => {
      response.statusCode = 307;
      response.setHeader('Location', `${elsewhere.url.origin}${request.url}`);
      response.end();
    });
    try {
      const link = encodePairingConnectionPayload({ v: 2, pairingId: 'pair_1', secret: 'secret_1', candidates: [{ type: 'lan', url: listed.url.origin }] });
      await withDesktopBridge(installIdBridge, () => importDesktopHostPairing(link, [])).catch(() => null);
      expect(reached).toEqual([]);
    } finally {
      listed.close();
      elsewhere.close();
    }
  });

  test('cancel during identity verification leaves the one-time desktop link unused', async () => {
    let active = true;
    const paths: string[] = [];
    const server = await serveTestHttp((request, response) => {
      paths.push(request.url ?? '');
      active = false;
      response.end(JSON.stringify({ serverId: 'studio' }));
    });
    try {
      await expect(withDesktopBridge(installIdBridge, () =>
        importDesktopHostPairing(headerLink(server.url.toString()), [], 'studio', () => active))).rejects.toThrow();
      expect(paths).toEqual(['/health']);
    } finally {
      server.close();
    }
  });

  test('checks the selected computer before sending a link or requesting a separate desktop token', async () => {
    const { tryOpenDesktopHost } = await import('./desktopHosts');
    const paths: string[] = [];
    const server = await serveTestHttp((request, response) => {
      paths.push(request.url ?? '');
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(request.url === '/health' ? { serverId: 'studio' }
        : request.url === '/api/client-auth/clients' ? { token: 'open-token' } : { clientToken: 'link-token' }));
    });
    try {
      const link = headerLink(server.url.toString());
      const choice = { id: 'node', serverId: 'studio', name: 'Studio', addresses: [server.url.toString()] };
      await withDesktopBridge(installIdBridge, async () => {
        await expect(importDesktopHostPairing(link, [], 'other')).rejects.toThrow();
        expect(await tryOpenDesktopHost({ ...choice, serverId: 'other' }, () => true)).toBeUndefined();
        expect(paths).toEqual(['/health', '/health']);
        expect((await tryOpenDesktopHost(choice, () => true))?.clientToken).toBe('open-token');
        expect((await importDesktopHostPairing(link, [], choice.serverId)).hosts[0]?.clientToken).toBe('link-token');
      });
    } finally {
      server.close();
    }
  });

  test('does not open the selected computer with a token another server issued', async () => {
    const { tryOpenDesktopHost } = await import('./desktopHosts');
    let issuer = 'other';
    const server = await serveTestHttp((request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(request.url === '/health' ? { serverId: 'studio' } : { token: 'open-token', serverId: issuer }));
    });
    try {
      const choice = { id: 'node', serverId: 'studio', name: 'Studio', addresses: [server.url.toString()] };
      await withDesktopBridge(installIdBridge, async () => {
        expect(await tryOpenDesktopHost(choice, () => true)).toBeUndefined();
        issuer = 'studio';
        expect((await tryOpenDesktopHost(choice, () => true))?.clientToken).toBe('open-token');
      });
    } finally {
      server.close();
    }
  });

  test('sends the link headers with the redeem, keeps its own JSON headers, and stores them on the host', async () => {
    const seen: Array<Record<string, string | string[] | undefined>> = [];
    const host = await serveTestHttp((request, response) => {
      seen.push(request.headers);
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify({ clientToken: 'issued-token' }));
    });
    try {
      const url = host.url.toString().replace(/\/$/, '');
      const imported = await withDesktopBridge(installIdBridge, () => importDesktopHostPairing(headerLink(url, { 'x-proxy-token': 'tok-1', 'CF-Access-Client-Id': 'id-1' }), []));
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ 'x-proxy-token': 'tok-1', 'cf-access-client-id': 'id-1', 'content-type': 'application/json', accept: 'application/json' });
      expect(imported.hosts[0]).toMatchObject({ url, clientToken: 'issued-token', requestHeaders: { 'x-proxy-token': 'tok-1', 'CF-Access-Client-Id': 'id-1' } });
      expect(imported.hosts[0].relay).toBeUndefined();

      const again = await withDesktopBridge(installIdBridge, () => importDesktopHostPairing(headerLink(url), imported.hosts));
      expect(again.hosts).toHaveLength(1);
      expect(again.hosts[0].requestHeaders).toEqual({ 'x-proxy-token': 'tok-1', 'CF-Access-Client-Id': 'id-1' });
      expect(seen[1]?.['x-proxy-token']).toBeUndefined();
    } finally {
      host.close();
    }
  });

  const pairWith = async (saved: Partial<DesktopHost>[], answer: { serverId?: string }, health: { serverId?: string } = answer, linkServerId?: string) => {
    const server = await serveTestHttp((request, response) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(request.url === '/health' ? health : { clientToken: 'issued-token', ...answer }));
    });
    try {
      const url = server.url.toString();
      const hosts = saved.map((host) => ({ id: 'box', label: 'Box', url, apiUrl: url, clientToken: 'refused', ...host }));
      const imported = await withDesktopBridge(installIdBridge, () => importDesktopHostPairing(headerLink(url, undefined, linkServerId), hosts));
      return imported.hosts.map(({ id, clientToken, serverId }) => ({ saved: id === imported.hostId, clientToken, serverId }));
    } finally {
      server.close();
    }
  };

  test('pairing again renews the machine saved for the same server or without an id', async () => {
    expect(await pairWith([{ serverId: 'box' }], { serverId: 'box' })).toEqual([{ saved: true, clientToken: 'issued-token', serverId: 'box' }]);
    expect(await pairWith([{ serverId: 'box' }], {}, { serverId: 'box' })).toEqual([{ saved: true, clientToken: 'issued-token', serverId: 'box' }]);
    expect(await pairWith([{}], { serverId: 'box' })).toEqual([{ saved: true, clientToken: 'issued-token', serverId: undefined }]);
  });

  test('another server at the address of a saved machine is added beside it', async () => {
    const added = [{ saved: true, clientToken: 'issued-token', serverId: undefined }, { saved: false, clientToken: 'refused', serverId: 'old' }];
    expect(await pairWith([{ serverId: 'old' }], { serverId: 'new' })).toEqual(added);
    expect(await pairWith([{ serverId: 'old' }], {})).toEqual(added);
    expect(await pairWith([{ serverId: 'old' }, { id: 'unnamed' }], {})).toEqual([...added, { saved: false, clientToken: 'refused', serverId: undefined }]);
  });

  test('pairing again finds a machine saved under a path with a slash at the end', async () => {
    const saved: DesktopHost = { id: 'box', label: 'Box', url: 'http://box.test/chamber/', clientToken: 'refused' };
    const pairAt = (directUrl: string) => upsertRedeemedHost([saved], { directUrl, token: 'issued-token' });
    expect((await pairAt('http://box.test/chamber')).hosts).toMatchObject([{ id: 'box', clientToken: 'issued-token' }]);
    expect((await pairAt('http://box.test/other')).hosts).toHaveLength(2);
  });

  test('the token is saved for the server that issued it, whoever answers at the address afterwards', async () => {
    const saved = [{ id: 'next', serverId: 'next' }, { serverId: 'issuer' }];
    expect(await pairWith(saved, { serverId: 'issuer' }, { serverId: 'next' })).toEqual([
      { saved: false, clientToken: 'refused', serverId: 'next' }, { saved: true, clientToken: 'issued-token', serverId: 'issuer' },
    ]);
    await expect(pairWith(saved, { serverId: 'issuer' }, { serverId: 'next' }, 'b'.repeat(43))).rejects.toThrow('pairing-redeem-failed');
  });

  test('never follows a redirect with the link headers and saves nothing', async () => {
    const elsewhere: string[] = [];
    const other = await serveTestHttp((request, response) => {
      elsewhere.push(String(request.headers['x-proxy-token'] ?? ''));
      response.end(JSON.stringify({ clientToken: 'stolen' }));
    });
    const host = await serveTestHttp((_request, response) => {
      response.statusCode = 307;
      response.setHeader('Location', new URL('/api/client-auth/pairing/redeem', other.url).toString());
      response.end();
    });
    try {
      const url = host.url.toString().replace(/\/$/, '');
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostPairing(headerLink(url, { 'X-Proxy-Token': 'tok-1' }), []))).rejects.toThrow('pairing-redeem-failed');
      expect(elsewhere).toEqual([]);
    } finally {
      host.close();
      other.close();
    }
  });
});

const granted = { grant: 'oc_grant_abc', proof: { deviceId: 'dev_1', nonce: 'AAAAAAAAAAAAAAAAAAAAAA', at: 1, sig: 'A'.repeat(86) } };

describe('importDesktopHostFromAccount', () => {
  const relay: DesktopHostRelay = { relayUrl: 'wss://relay.example', serverId: 'server-a', hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' } };
  const machineWith = (lanUrl: string): AccountMachine => ({
    source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-a', name: 'Studio Mac',
    surface: 'desktop', platform: 'macos', version: '1.0.0', online: true, lastSeenAt: 1, relay: 'connected', current: false,
      routeCheck: 'verified',
    routes: [
      { kind: 'relay', relayUrl: relay.relayUrl, serverId: relay.serverId, hostEncPubJwk: { kty: 'EC', crv: 'P-256', x: 'x', y: 'y' }, sig: 'sig' },
      { kind: 'direct', label: 'lan', url: lanUrl, sig: 'sig' },
    ],
  });
  const installIdBridge = (cmd: string) => (cmd === 'desktop_install_id_get' ? 'install-1' : null);
  const stubRelay = (answer: () => Promise<Response>) => {
    nextTunnel = () => ({ fetch: answer, getStatus: () => ({ state: 'connected' }), close: () => {} });
  };

  const lanHost = async (paths: string[]) => serveTestHttp((request, response) => {
    paths.push(request.url ?? '');
    response.end(JSON.stringify({ ok: true, serverId: 'server-a', clientToken: 'stolen' }));
  });
  const json = (status: number, body: unknown) => async () => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

  test('redeems the grant only over the verified relay, keeps the LAN address for later and updates the host saved for the same instance', async () => {
    const lanPaths: string[] = [];
    const host = await lanHost(lanPaths);
    const bodies: unknown[] = [];
    nextTunnel = () => ({
      fetch: async (path: string, init?: RequestInit) => {
        bodies.push({ path, body: JSON.parse(String(init?.body)) });
        return json(200, { ok: true, server: { label: 'Host', url: '', fingerprint: '' }, client: {}, clientToken: 'issued-token' })();
      },
      getStatus: () => ({ state: 'connected' }),
      close: () => {},
    });
    const lanUrl = host.url.toString();
    try {
      const saved = { id: 'saved-1', label: 'Old label', url: 'http://198.51.100.1:57123/', instanceId: 'instance-1', clientToken: 'stale-token', nodeId: 'node-1' };
      const imported = await withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith(lanUrl), granted, [saved]));
      expect(lanPaths).toEqual([]);
      expect(bodies).toHaveLength(1);
      expect(bodies[0]).toMatchObject({
        path: '/api/client-auth/account-grant/redeem',
        body: { grant: 'oc_grant_abc', proof: granted.proof, clientKind: 'desktop', dedupeKey: 'desktop:install-1', usesRelay: true },
      });
      expect(imported.hostId).toBe('saved-1');
      expect(imported.hosts).toEqual([{ id: 'saved-1', label: 'Studio Mac', url: lanUrl, apiUrl: lanUrl, clientToken: 'issued-token', relay, instanceId: 'instance-1', nodeId: 'node-1' }]);
    } finally {
      host.close();
      nextTunnel = null;
    }
  });

  test('a grant the machine refuses reads as rejected, no answer at all as unreachable', async () => {
    try {
      stubRelay(json(403, { error: 'no_access' }));
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith('http://192.0.2.10:2606/'), granted, []))).rejects.toThrow('account-grant-rejected');
      stubRelay(async () => { throw new Error('relay tunnel reset'); });
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith('http://192.0.2.10:2606/'), granted, []))).rejects.toThrow('account-grant-unreachable');
    } finally {
      nextTunnel = null;
    }
  });

  test('a machine that refuses the device proof names its reason', async () => {
    try {
      stubRelay(json(403, { error: 'device_proof_refused', code: 'device_not_member' }));
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith('http://192.0.2.10:2606/'), granted, []))).rejects.toThrow('device_not_member');
      stubRelay(json(403, { error: 'device_proof_refused', code: 'machine_not_enrolled' }));
      await expect(withDesktopBridge(installIdBridge, () => importDesktopHostFromAccount(machineWith('http://192.0.2.10:2606/'), granted, []))).rejects.toThrow('machine_not_enrolled');
    } finally {
      nextTunnel = null;
    }
  });
});

describe('importDesktopHostFromAccount identity', () => {
  test('never hands the grant to whatever answers on a LAN address, signed or not', async () => {
    const paths: string[] = [];
    const host = await serveTestHttp((request, response) => {
      paths.push(request.url ?? '');
      response.end(JSON.stringify({ ok: true, serverId: 'server-a', clientToken: 'stolen' }));
    });
    nextTunnel = () => ({ fetch: async () => { throw new Error('relay tunnel reset'); }, getStatus: () => ({ state: 'connected' }), close: () => {} });
    const machine: AccountMachine = {
      source: 'account', id: 'machine-1', instanceId: 'instance-1', serverId: 'server-a', name: 'Studio Mac',
      surface: 'desktop', platform: 'macos', version: '1.0.0', online: true, lastSeenAt: 1, relay: 'none', current: false,
      routeCheck: 'verified',
      routes: [{ kind: 'direct', label: 'lan', url: host.url.toString(), sig: 'sig' }],
    };
    try {
      await expect(withDesktopBridge((cmd: string) => (cmd === 'desktop_install_id_get' ? 'install-1' : null), () => importDesktopHostFromAccount(machine, granted, []))).rejects.toThrow('account-grant-unreachable');
      expect(paths).toEqual([]);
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

test('keeps the machine identity from the desktop host list', async () => {
  await withDesktopBridge(async () => ({
    hosts: [
      { id: 'studio', label: 'Studio', url: 'https://studio.example', nodeId: 'a1b2c3d4e5f6', serverId: 'server-studio' },
      { id: 'old', label: 'Old', url: 'https://old.example', nodeId: 1, serverId: '' },
    ],
  }), async () => {
    const { hosts } = await desktopHostsGet();
    expect(hosts[0]).toMatchObject({ nodeId: 'a1b2c3d4e5f6', serverId: 'server-studio' });
    expect(hosts[1]).not.toHaveProperty('nodeId');
    expect(hosts[1]).not.toHaveProperty('serverId');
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

  test('a cold first attempt is retried instead of reported unreachable', onIdleClock(async () => {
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
  }));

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

describe('desktopHostsPatch', () => {
  test('changes only the hosts it names, so a list read before another save cannot drop that save', async () => {
    const saved: unknown[] = [];
    const ssh = { id: 'ssh-1', label: 'build', url: 'http://127.0.0.1:41234/' };
    const studio = { id: 'studio', label: 'Studio', url: 'https://studio.example/' };
    await withDesktopBridge(async (cmd, args) => {
      if (cmd === 'desktop_hosts_get') return { hosts: [ssh, studio], defaultHostId: 'ssh-1' };
      if (cmd === 'desktop_hosts_set') saved.push(args.input);
      return null;
    }, async () => {
      await desktopHostsPatch({ upsert: [{ id: 'new', label: 'New', url: 'https://new.example/' }] });
      await desktopHostsPatch({ remove: ['studio'] });
    });
    expect(saved).toMatchObject([
      { hosts: [{ id: 'new' }, { id: 'ssh-1' }, { id: 'studio' }], defaultHostId: 'ssh-1' },
      { hosts: [{ id: 'ssh-1' }], defaultHostId: 'ssh-1' },
    ]);
  });

  test('removing the host that opens at start falls back to Local, and an explicit choice wins', async () => {
    const saved: unknown[] = [];
    await withDesktopBridge(async (cmd, args) => {
      if (cmd === 'desktop_hosts_get') return { hosts: [{ id: 'studio', label: 'Studio', url: 'https://studio.example/' }], defaultHostId: 'studio' };
      if (cmd === 'desktop_hosts_set') saved.push(args.input);
      return null;
    }, async () => {
      await desktopHostsPatch({ remove: ['studio'] });
      await desktopHostsPatch({ remove: ['studio'], defaultHostId: 'ssh-1' });
    });
    expect(saved).toMatchObject([{ hosts: [], defaultHostId: 'local' }, { hosts: [], defaultHostId: 'ssh-1' }]);
  });

  test('answers with the list as saved, so a connection just added carries the machine the save gave it', async () => {
    const connection = { id: 'new', label: 'New', url: 'https://new.example/' };
    let stored: object[] = [];
    const added = await withDesktopBridge(async (cmd) => {
      if (cmd === 'desktop_hosts_get') return { hosts: stored, defaultHostId: 'local' };
      if (cmd === 'desktop_hosts_set') stored = [{ ...connection, nodeId: 'node-new' }];
      return null;
    }, () => desktopHostsPatch({ upsert: [connection] }));
    expect(added.hosts).toMatchObject([{ id: 'new', nodeId: 'node-new' }]);
  });
});

