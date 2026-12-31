import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { pinnedRelayUrl, normalizeRelayUrl } from '../../relay-url.js';
import { isEnterpriseMode, pinnedRelayUrlOf, readEnterprisePolicy } from '../enterprise-mode.js';
import { createKeyedSerializer } from '../shared/keyed-serializer.js';
import { describeRelayError, startRelayHost } from './host-client.js';
import { createRelayIdentityRuntime } from './identity.js';
import { consumeRelayProof } from './provenance.js';
import type { RequestHandler } from '../shared/http-contracts.js';
import type { createRelayService as Create, RelayPairingCandidate, RelayServiceDependencies, RelayServiceStatus, RelayStatus } from '../../../contracts/lib/relay/service.js';
export type * from '../../../contracts/lib/relay/service.js';
export { DEFAULT_RELAY_URL, normalizeRelayUrl, pinnedRelayUrl } from '../../relay-url.js';

const blocked = 'In enterprise mode the relay runs on your own endpoint: set relayUrl in the policy file or OPENCHAMBER_RELAY_URL to a self-hosted relay.';
export const relayBlockedByEnterprise = () => isEnterpriseMode() && pinnedRelayUrl() === null;
const config = z.object({ enabled: z.unknown(), relayUrl: z.string().catch('') });
const incoming = z.object({ relayUrl: z.string() });
const failure = z.object({ message: z.unknown() });
type Lease = { hosting: boolean; state: string; free: number | null };
const claim = binding<(lock: RelayServiceDependencies['hostLock'], mode: 'force' | 'try' | 'watch', passive: boolean, lease?: Lease) =>
  'start' | 'standby' | 'passive' | 'release' | 'takeover' | null>('account.relayClaim');
export const createRelayService: typeof Create = ({
  crypto, relayKeyStore, getLocalPort, readSettings, updateSettingsFromDisk, onShareState, onHookEvent,
  hostLock = null, allowPassiveHost = true, logger = console, hasRelayDemand = async () => false,
}) => {
  const { getRelayIdentity } = createRelayIdentityRuntime({ crypto, relayKeyStore });
  const serialize = createKeyedSerializer();
  const run = <T>(task: () => Promise<T>) => serialize('relay', task);
  const listeners = new Set<(state: string) => void>();
  const lease: Lease = { hosting: false, state: 'disabled', free: null };
  let host: ReturnType<typeof startRelayHost> | undefined;
  let status: RelayServiceStatus = { state: 'disabled', lastError: null, connectedClients: 0 };
  let watch: NodeJS.Timeout | undefined;
  function publish(next: RelayServiceStatus) {
    const changed = status.state !== next.state;
    status = next;
    if (changed) listeners.forEach(listener => listener(next.state));
  }
  async function read() {
    const stored = config.safeParse((await readSettings())?.privateRelay).data;
    const override = pinnedRelayUrl();
    return { enabled: stored?.enabled === true, relayUrl: override ?? normalizeRelayUrl(stored?.relayUrl), relayUrlLocked: override !== null };
  }
  async function save(enabled: boolean, url: string) {
    await updateSettingsFromDisk(settings => ({ ...settings, privateRelay: { enabled, relayUrl: normalizeRelayUrl(url) } }));
  }
  function disconnect() { host?.stop(); host = undefined; }
  function stop() {
    clearInterval(watch);
    watch = undefined;
    lease.free = null;
    disconnect();
    hostLock?.release();
    publish({ state: 'disabled', lastError: null, connectedClients: 0 });
  }
  function standby() {
    const owner = hostLock?.otherLiveClaimant();
    const label = owner?.host ? ` (pid ${owner.pid} on ${owner.host})` : '';
    publish({ state: 'standby', lastError: `relay host is owned by another OpenChamber process sharing this data dir${label}`, connectedClients: 0 });
  }
  function observe(url: string) {
    if (!hostLock || watch) return;
    watch = setInterval(async () => {
      try {
        lease.hosting = Boolean(host);
        lease.state = status.state;
        const change = claim(hostLock, 'watch', allowPassiveHost, lease);
        if (change === 'release') {
          logger.warn('[Relay] host claim taken by another instance — standing down');
          disconnect();
          standby();
        } else if (change === 'takeover') {
          logger.warn('[Relay] host claim stayed free — taking over the relay host');
          await run(() => start(url));
        }
      } catch (error) { logger.warn(`[Relay] claim watch failed: ${describeRelayError(error)}`); }
    }, 30000).unref();
  }
  async function start(url: string, mode: 'force' | 'try' = 'try') {
    if (host) return;
    if (relayBlockedByEnterprise()) { publish({ state: 'disabled', lastError: blocked, connectedClients: 0 }); return; }
    const action = claim(hostLock, mode, allowPassiveHost);
    if (action === 'passive') {
      publish({ state: 'standby', connectedClients: 0,
        lastError: 'passive relay hosting is disabled on this instance — enable the relay or create a pairing link to host here' });
      return;
    }
    if (action === 'standby') { standby(); observe(url); return; }
    const identity = await getRelayIdentity();
    const policy = readEnterprisePolicy();
    const override = pinnedRelayUrlOf(policy);
    if (policy.enterpriseMode && !override) {
      stop();
      publish({ state: 'disabled', lastError: blocked, connectedClients: 0 });
      return;
    }
    const relayUrl = override ?? url;
    host = startRelayHost({ identity, relayUrl, getLocalPort, logger, onShareState, onHookEvent, onStatus: publish });
    publish(host.getStatus());
    observe(relayUrl);
  }
  async function getStatus(): Promise<RelayStatus> {
    const { enabled, relayUrl, relayUrlLocked } = await read();
    const { serverId } = await getRelayIdentity();
    const live = host?.getStatus() ?? status;
    const result: RelayStatus = {
      enabled, state: host || live.state === 'standby' ? live.state : 'disabled', serverId,
      connectedClients: live.connectedClients, relayUrl, relayUrlLocked, blockedByEnterprise: relayBlockedByEnterprise(),
      identityConflict: host ? live.identityConflict : false,
    };
    if (live.lastError) result.lastError = live.lastError;
    return result;
  }
  async function candidate(): Promise<RelayPairingCandidate> {
    const { relayUrl } = await read();
    const { serverId, hostEncPubJwk } = await getRelayIdentity();
    return { type: 'relay', relayUrl, serverId, hostEncPubJwk, priority: 30 };
  }
  async function enable(enabled: boolean, url: string, mode: 'try' | 'force') {
    if (!enabled) await save(true, url);
    if (!host) await start((await read()).relayUrl, mode);
  }
  const resetIdentity = () => run(async () => {
    const restart = Boolean(host);
    disconnect();
    await relayKeyStore.reset();
    if (restart) await start((await read()).relayUrl);
  });
  const route = (action: 'enable' | 'disable' | 'reset-identity' | 'status', fallback: string): RequestHandler => async (req, res) => {
    try {
      if (action === 'enable') {
        if (relayBlockedByEnterprise()) return res.status(403).json({ error: blocked, code: 'enterprise_mode' });
        const current = await read();
        const value = incoming.safeParse(req.body).data?.relayUrl;
        if (current.relayUrlLocked && value !== undefined && value.trim() !== current.relayUrl) {
          return res.status(403).json({ error: 'The relay URL is pinned by policy.', code: 'enterprise_mode' });
        }
        const url = value === undefined ? current.relayUrl : normalizeRelayUrl(value);
        await save(true, url);
        await run(async () => { if (host) stop(); await start(url, 'force'); });
      } else if (action === 'disable') {
        await save(false, (await read()).relayUrl);
        await run(async () => stop());
      } else if (action === 'reset-identity') await resetIdentity();
      res.json(await getStatus());
    } catch (error) { res.status(500).json({ error: failure.safeParse(error).data?.message ?? fallback }); }
  };
  return {
    registerRoutes(app, server) {
      server.prependListener('request', consumeRelayProof);
      server.prependListener('upgrade', consumeRelayProof);
      const base = '/api/openchamber/relay';
      app.get(`${base}/status`, route('status', 'Failed to read relay status'));
      app.post(`${base}/enable`, express.json({ limit: '16kb' }), route('enable', 'Failed to enable relay'));
      app.post(`${base}/reset-identity`, route('reset-identity', 'Failed to reset relay identity'));
      app.post(`${base}/disable`, route('disable', 'Failed to disable relay'));
    },
    startIfEnabled: () => run(async () => {
      try {
        const current = await read();
        if (current.enabled) await start(current.relayUrl);
      } catch (error) { logger.warn(`[Relay] startup failed: ${describeRelayError(error)}`); }
    }),
    reconcile: () => run(async () => {
      try {
        const demand = await hasRelayDemand();
        const { enabled, relayUrl } = await read();
        if (demand) await enable(enabled, relayUrl, 'try');
        else if (!await hasRelayDemand()) {
          if (enabled) await save(false, relayUrl);
          stop();
        }
      } catch (error) { logger.warn(`[Relay] reconcile failed: ${describeRelayError(error)}`); }
    }),
    stop() { stop(); return run(async () => stop()); },
    getStatus, getRelayIdentity, getServerId: async () => (await getRelayIdentity()).serverId, resetIdentity,
    getPairingCandidate: async () => (await read()).enabled && !relayBlockedByEnterprise() ? candidate() : null,
    getRouteCandidate: async () => relayBlockedByEnterprise() ? null : candidate(),
    subscribeState(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    ensureEnabledForPairing: () => run(async () => {
      if (relayBlockedByEnterprise()) throw Object.assign(new Error(blocked), { statusCode: 403 });
      const { enabled, relayUrl } = await read();
      await enable(enabled, relayUrl, 'force');
      return candidate();
    }),
  };
};
