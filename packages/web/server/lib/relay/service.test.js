import { describe, it, expect, vi } from 'vitest';
import crypto from 'node:crypto';
import express from 'express';

import { createRelayService } from './service.js';

const makeService = (options = {}) => {
  // In-memory key store with a pre-seeded signing key so the service never
  // regenerates the serverId during the test.
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const keySlots = {
    signing: {
      privateJwk: privateKey.export({ format: 'jwk' }),
      publicJwk: publicKey.export({ format: 'jwk' }),
    },
  };
  let keyGeneration = 0;
  const relayKeyStore = {
    getOrCreate: async (slot, generate) => (keySlots[slot] ??= await generate()),
    reset: async () => {
      delete keySlots.signing;
      delete keySlots.encryption;
      keyGeneration += 1;
    },
    generation: () => keyGeneration,
  };
  let settings = {
    privateRelay: { enabled: true, relayUrl: 'wss://relay.example.test/ws' },
    ...options.settings,
  };
  const hostLock = {
    tryClaim: vi.fn(() => true),
    forceClaim: vi.fn(() => true),
    otherLiveClaimant: vi.fn(() => null),
    release: vi.fn(),
  };
  const service = createRelayService({
    crypto,
    readSettingsFromDiskMigrated: async () => settings,
    updateSettingsFromDisk: async (mutate) => { settings = await mutate(settings); return settings; },
    relayKeyStore,
    getLocalPort: () => 0,
    hasRelayDemand: options.hasRelayDemand ?? (async () => true),
    hostLock,
    allowPassiveHost: options.allowPassiveHost,
    logger: { warn: () => {} },
  });
  return { service, hostLock, getSettings: () => settings };
};

describe('relay service identity reset', () => {
  it('gives this copy a new server id', async () => {
    const { service } = makeService();
    try {
      const before = await service.getServerId();
      await service.resetIdentity();
      const after = await service.getServerId();
      expect(after).not.toBe(before);
      expect((await service.getStatus()).serverId).toBe(after);
    } finally {
      service.stop();
    }
  });
});

describe('relay service passive hosting', () => {
  it('rejects a different relay before writing settings or claiming the host', async () => {
    const { service, hostLock, getSettings } = makeService();
    const before = getSettings();
    const app = express();
    const server = app.listen(0, '127.0.0.1');
    service.registerRoutes(app, server);
    try {
      await new Promise(resolve => server.once('listening', resolve));
      const enable = () => fetch(`http://127.0.0.1:${server.address().port}/api/openchamber/relay/enable`, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ relayUrl: 'ws://127.0.0.1:2/ws' }),
      });
      vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '1');
      vi.stubEnv('OPENCHAMBER_RELAY_URL', 'ws://127.0.0.1:1/ws');
      const denied = await enable();
      expect(denied.status).toBe(403);
      expect(await denied.json()).toMatchObject({ code: 'enterprise_mode' });
      expect(getSettings()).toBe(before);
      expect(hostLock.forceClaim).not.toHaveBeenCalled();
      vi.stubEnv('OPENCHAMBER_ENTERPRISE_MODE', '0');
      vi.stubEnv('OPENCHAMBER_RELAY_URL', '');
      expect((await enable()).status).toBe(200);
      expect(getSettings().privateRelay.relayUrl).toBe('ws://127.0.0.1:2/ws');
    } finally {
      vi.unstubAllEnvs();
      await service.stop();
      server.close();
    }
  });

  it('never claims or starts the host passively when passive hosting is disabled', async () => {
    const { service, hostLock } = makeService({ allowPassiveHost: false });
    try {
      await service.startIfEnabled();
      let status = await service.getStatus();
      expect(status.state).toBe('standby');
      expect(hostLock.tryClaim).not.toHaveBeenCalled();
      expect(hostLock.forceClaim).not.toHaveBeenCalled();

      await service.reconcile();
      status = await service.getStatus();
      expect(status.state).toBe('standby');
      expect(status.lastError).toContain('passive relay hosting is disabled');
      expect(hostLock.tryClaim).not.toHaveBeenCalled();
    } finally {
      service.stop();
    }
  });

  it('in enterprise mode runs only on a relay pinned by OPENCHAMBER_RELAY_URL', async () => {
    process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
    delete process.env.OPENCHAMBER_RELAY_URL;
    const blocked = makeService();
    try {
      await blocked.service.startIfEnabled();
      await blocked.service.reconcile();
      const status = await blocked.service.getStatus();
      expect(status).toMatchObject({ state: 'disabled', blockedByEnterprise: true });
      expect(blocked.hostLock.tryClaim).not.toHaveBeenCalled();
      expect(await blocked.service.getPairingCandidate()).toBeNull();
      await expect(blocked.service.ensureEnabledForPairing()).rejects.toMatchObject({ statusCode: 403 });
      expect(blocked.hostLock.forceClaim).not.toHaveBeenCalled();

      process.env.OPENCHAMBER_RELAY_URL = 'wss://relay.company.test/ws';
      const own = makeService();
      try {
        const candidate = await own.service.ensureEnabledForPairing();
        expect(candidate).toMatchObject({ type: 'relay', relayUrl: 'wss://relay.company.test/ws' });
        expect((await own.service.getStatus()).blockedByEnterprise).toBe(false);
      } finally {
        own.service.stop();
      }
    } finally {
      blocked.service.stop();
      delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
      delete process.env.OPENCHAMBER_RELAY_URL;
    }
  });

  it('offers the relay route while the relay is off, never where enterprise mode blocks it', async () => {
    const { service } = makeService({ settings: { privateRelay: { enabled: false, relayUrl: 'wss://relay.example.test/ws' } } });
    try {
      expect(await service.getPairingCandidate()).toBeNull();
      const route = await service.getRouteCandidate();
      expect(route).toMatchObject({ type: 'relay', relayUrl: 'wss://relay.example.test/ws', serverId: await service.getServerId() });
      expect(route.hostEncPubJwk).toMatchObject({ kty: 'EC' });
      expect((await service.getStatus()).state).toBe('disabled');
      process.env.OPENCHAMBER_ENTERPRISE_MODE = '1';
      delete process.env.OPENCHAMBER_RELAY_URL;
      expect(await service.getRouteCandidate()).toBeNull();
    } finally {
      delete process.env.OPENCHAMBER_ENTERPRISE_MODE;
      service.stop();
    }
  });

  it('force-claims for an explicit pairing even when passive hosting is disabled', async () => {
    const { service, hostLock } = makeService({ allowPassiveHost: false });
    try {
      const candidate = await service.ensureEnabledForPairing();
      expect(candidate?.type).toBe('relay');
      expect(hostLock.forceClaim).toHaveBeenCalled();
    } finally {
      service.stop();
    }
  });
});

describe('relay service state listeners', () => {
  it('tells listeners when the relay state changes, so the account heartbeat can report it at once', async () => {
    const { service } = makeService({ allowPassiveHost: false });
    const states = [];
    const unsubscribe = service.subscribeState((state) => states.push(state));
    try {
      await service.ensureEnabledForPairing();
      expect(states.length).toBeGreaterThan(0);
      expect(states[0]).not.toBe('disabled');
      service.stop();
      expect(states.at(-1)).toBe('disabled');
      unsubscribe();
      const seen = states.length;
      await service.ensureEnabledForPairing();
      expect(states.length).toBe(seen);
    } finally {
      service.stop();
    }
  });
});

describe('relay service lifecycle', () => {
  it('starts one host when two reconciles with demand overlap', async () => {
    const { service, hostLock } = makeService();
    try {
      await Promise.all([service.reconcile(), service.reconcile()]);
      expect(hostLock.tryClaim).toHaveBeenCalledTimes(1);
    } finally {
      await service.stop();
    }
  });

  it('keeps the host a newer wake started when an older reconcile saw no demand', async () => {
    let demand = false;
    let release;
    let held = new Promise((resolve) => { release = resolve; });
    const { service } = makeService({
      hasRelayDemand: async () => {
        if (held) {
          const wait = held;
          held = null;
          await wait;
          return false;
        }
        return demand;
      },
    });
    try {
      const older = service.reconcile();
      demand = true;
      const newer = service.reconcile();
      release();
      await Promise.all([older, newer]);
      expect((await service.getStatus()).state).not.toBe('disabled');
    } finally {
      await service.stop();
    }
  });
});
