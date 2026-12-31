import { signDirectRoute, signRelayRoute, verifyConnectProof } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { clientConnections, requestAccountOf } from '../client-auth/client-connections.js';
import { isDesktopLocalClientRequest } from '../client-auth/desktop-local-token.js';
import { isEnterpriseMode, watchEnterprisePolicy } from '../enterprise-mode.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import { deriveServerId, getOrCreateRelaySigningKeypair, signRelayMessage } from '../relay/signing-key.js';
import { getBearerTokenFromRequest } from '../ui-auth/bearer-token.js';
import { publicJwkSchema } from './api-client.js';
import { parseConnectNotice, parseHookNotice } from './channel.js';
import { accountDeviceInfo } from './device.js';
import { accountsEnabled, PRODUCTION_ACCOUNT_API_URL, resolveAccountApiUrl } from './endpoint.js';
import { createHostEndpoints } from './host-endpoints.js';
import { answerAccountsOff } from './off-switch.js';
import { createAccountPush } from './push.js';
import { registerOpenChamberAccountRoutes } from './routes.js';
import { createOpenChamberAccountRuntime } from './runtime.js';
import { createRelayWake } from './wake.js';
import type * as Server from '../../../contracts/lib/openchamber-account/server.js';

type Account = ReturnType<Parameters<typeof Server.accountGrantVerifier>[0]>;
type Owner = NonNullable<ReturnType<Account['ownerApi']>>;
const current = binding<(lease: ReturnType<Account['lease']>, id: string, epoch: number) => boolean>('core.current');
const holds = binding<(account: Account, owner: Owner) => boolean>('core.holdsOwner');
const seen = binding<(cache: Map<string, number>, time: number, key: string) => boolean>('core.nonce');
const grantResult = binding<(reply: Awaited<ReturnType<Owner['client']['verifyGrant']>>, accountId: string) =>
  { status: 'not_signed_in' | 'unreachable' } | { status: 'rejected'; reason: string } | null>('core.grantResult');

export const startServerAccountRuntime: typeof Server.startServerAccountRuntime = ({
  dataDir, appVersion, broadcast, crypto, relayKeyStore, onSignedOut,
}) => {
  const runtime = createOpenChamberAccountRuntime({
    dataDir, broadcast, onSignedOut,
    fetchImpl: fetchWithOutboundProxy, device: accountDeviceInfo({ appVersion }),
    resolveApiUrl: () => resolveAccountApiUrl(process.env), productionApiUrl: PRODUCTION_ACCOUNT_API_URL,
    isEnterpriseMode: () => isEnterpriseMode(), watchPolicy: onChange => watchEnterprisePolicy({ onChange }),
    serverInstallId: async () => (await import('../package-manager.js')).getOrCreateInstallId('web'),
    async getRelayIdentity() {
      const { publicJwk, privateKey } = await getOrCreateRelaySigningKeypair({ crypto, relayKeyStore });
      const key = publicJwkSchema.safeParse(publicJwk);
      if (!key.success) return null;
      return {
        serverId: deriveServerId({ crypto }, publicJwk), publicJwk: key.data,
        sign: text => signRelayMessage({ crypto }, privateKey, text),
      };
    },
  });
  if (accountsEnabled()) runtime.start();
  return runtime;
};

export const attachAccountWake: typeof Server.attachAccountWake = ({ account, relayService, channels, onHookEvent }) => {
  const wake = createRelayWake({ relay: relayService, onWake: () => account.endpointsChanged() });
  let subscription: { key: string; release(): void } | undefined;
  let disposed = false;
  function sync() {
    const owner = account.ownerApi();
    const target = !disposed && owner && account.lease() ? { apiUrl: owner.apiUrl, token: owner.token } : null;
    const key = target && `${target.apiUrl}\n${target.token}`;
    if (subscription?.key === key) return;
    subscription?.release();
    subscription = undefined;
    if (!key || !target) return;
    const release = channels.subscribe(target, {
      onMessage(message) {
        const id = account.lease()?.instanceId;
        if (!id || disposed) return;
        if (parseConnectNotice(message)?.instanceId === id) wake.open();
        else if (parseHookNotice(message)?.instanceId === id) onHookEvent?.();
      },
    });
    subscription = { key, release };
  }
  const stop = account.onAccess(event => {
    sync();
    if (event.type === 'gone' && !account.lease()) wake.end();
  });
  sync();
  return { wake, dispose() { disposed = true; stop(); sync(); wake.dispose(); } };
};

export const signedRelayRoute: typeof Server.signedRelayRoute = async (keys, owner, route) => {
  const members = await keys.members(owner.accountId);
  if (!members || !owner.instanceId) return null;
  const sig = await signRelayRoute(message => keys.sign(owner.accountId, message), {
    keyspace: members.keyspace, incarnation: members.incarnation,
    instanceId: owner.instanceId, machineDeviceId: owner.deviceId, ...route,
  });
  return sig ? { relayUrl: route.relayUrl, hostEncPubJwk: route.hostEncPubJwk, sig } : null;
};

export const signedDirectRoute: typeof Server.signedDirectRoute = async (keys, owner, url) => {
  const members = await keys.members(owner.accountId);
  if (!members || !owner.instanceId) return null;
  return signDirectRoute(message => keys.sign(owner.accountId, message), {
    keyspace: members.keyspace, incarnation: members.incarnation,
    instanceId: owner.instanceId, machineDeviceId: owner.deviceId, url,
  });
};

function warn(action: string) {
  return (error: unknown) => console.warn(`[openchamber-account] could not ${action}:`, error instanceof Error ? error.message : error);
}

export const endAccountAccess: typeof Server.endAccountAccess = ({ clientRevoker, connections }) => event => {
  if (event.type === 'lapsed') {
    connections.closeAccount(event.accountId);
    void clientRevoker.closeAccountClientStreams(event.accountId).catch(warn('close account client streams'));
    return;
  }
  const pending = event.type === 'reconcile'
    ? clientRevoker.revokeAccountClients({ accountId: event.reconcile.accountId, liveDeviceIds: event.reconcile.liveDeviceIds })
    : clientRevoker.revokeAllAccountClients(event.accountId);
  if (event.type === 'reconcile') connections.closeAccount(event.reconcile.accountId, event.reconcile.accessEpoch);
  else connections.closeAccount(event.accountId);
  void pending.catch(warn('revoke account clients'));
};

export const endRemovedMembers: typeof Server.endRemovedMembers = ({ clientRevoker, connections }) => (id, members) => {
  connections.closeBrowsersExcept(id, members);
  void clientRevoker.revokeRemovedMemberClients(id, members).catch(warn('revoke clients of removed devices'));
};

export const mayRequestConnectGrant: typeof Server.mayRequestConnectGrant = login => (request, id) => {
  const token = getBearerTokenFromRequest(request);
  if (token && isDesktopLocalClientRequest(token, request)) return true;
  const session = requestAccountOf(request);
  return session !== null && session.accountId === id && login.isCurrent(id, session.accessEpoch);
};

export const accountPushFor: typeof Server.accountPushFor = account =>
  createAccountPush(() => account().lease() ? account().ownerApi() : null);

export const createNonceCache: typeof Server.createNonceCache = (now = Date.now) => {
  const cache = new Map<string, number>();
  return (device, nonce) => seen(cache, now(), `${device}:${nonce}`);
};

export const accountGrantVerifier: typeof Server.accountGrantVerifier = (account, keys, seenNonce = createNonceCache()) =>
  async (grant, proof) => {
    const owner = account().ownerApi();
    if (!owner || !holds(account(), owner)) return { status: 'not_signed_in' };
    const result = await owner.client.verifyGrant(owner.token, grant);
    if (!holds(account(), owner)) return { status: 'not_signed_in' };
    const refused = grantResult(result, owner.accountId);
    if (refused) return refused;
    if (result.status !== 'ok') return { status: 'unreachable' };
    const members = await keys.members(owner.accountId, true);
    if (!members) return { status: 'refused', code: 'machine_not_enrolled' };
    if (!proof || !owner.instanceId || proof.deviceId !== result.verification.device.id) {
      return { status: 'refused', code: 'bad_proof' };
    }
    const check = await verifyConnectProof({
      members, proof, grant, instanceId: owner.instanceId, machineDeviceId: owner.deviceId, now: Date.now(), seenNonce,
    });
    if (check.ok) return { status: 'ok', ...result.verification };
    return { status: 'refused', code: check.reason === 'revoked' || check.reason === 'not_member' ? 'device_not_member' : 'bad_proof' };
  };

export const accountLoginFor: typeof Server.accountLoginFor = (account, browsers) => ({
  target() {
    const owner = account().ownerApi();
    const lease = account().lease();
    if (!owner || !lease?.instanceId) return null;
    return { apiUrl: owner.apiUrl, instanceId: lease.instanceId, accountId: lease.accountId, accessEpoch: lease.accessEpoch };
  },
  async redeem(code, verifier, browser) {
    const owner = account().ownerApi();
    if (!owner) return { status: 'unavailable' };
    const reply = await owner.client.redeemLogin(owner.token, code, verifier, browser);
    if (reply.status === 'rejected') return { status: 'rejected', reason: reply.code };
    if (reply.status !== 'ok') return { status: 'unavailable' };
    const { account: profile, access, browserDevice } = reply.redemption;
    return { status: 'ok', account: profile, access, browserDevice: browserDevice ?? null };
  },
  isCurrent: (id, epoch) => current(account().lease(), id, epoch),
  browserLive: (id, device) => browsers.isLive(id, device),
  browsers,
});

export const attachServerAccount: typeof Server.attachServerAccount = ({
  app, account, keys, members, channels, clientRevoker, relayService, lanUrls, tunnelUrl, readSettings, localPort, onHookEvent,
}) => {
  if (!accountsEnabled()) {
    answerAccountsOff(app, '/api/openchamber-account', process.env.OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG
      ? path => path.startsWith('/sync/') || path === '/sign-ins' : undefined);
    const wake = createRelayWake({ relay: relayService, onWake() {} });
    return { wake, dispose: () => wake.dispose() };
  }
  const allowed = mayRequestConnectGrant({ isCurrent: (id, epoch) => current(account.lease(), id, epoch) });
  registerOpenChamberAccountRoutes(app, account, keys, allowed);
  void clientRevoker.revokeUnprovenAccountClients().catch(warn('revoke account clients without a device proof'));
  const attached = attachAccountWake({ account, relayService, channels, onHookEvent });
  const receivers = { clientRevoker, connections: clientConnections };
  const access = account.onAccess(endAccountAccess(receivers));
  const relay = relayService.subscribeState(() => account.endpointsChanged());
  let listening = false;
  const keyChanges = keys.onKeys(() => { if (listening) account.endpointsChanged(); });
  listening = true;
  const devices = members.onChange(endRemovedMembers(receivers));
  account.setHostEndpoints(createHostEndpoints({
    lanUrls, tunnelUrl, localPort,
    async publicOrigin() {
      const settings = await readSettings();
      return settings && 'publicOrigin' in settings && typeof settings.publicOrigin === 'string' ? settings.publicOrigin : null;
    },
    async relay() {
      const [status, candidate] = await Promise.all([relayService.getStatus(), relayService.getRouteCandidate()]);
      const key = publicJwkSchema.safeParse(candidate?.hostEncPubJwk);
      const owner = account.ownerApi();
      const route = candidate && key.success && owner ? await signedRelayRoute(keys, owner, {
        relayUrl: candidate.relayUrl, serverId: candidate.serverId, hostEncPubJwk: key.data,
      }) : null;
      return { connected: status.state === 'connected', route };
    },
    async signLan(url) {
      const owner = account.ownerApi();
      return owner ? signedDirectRoute(keys, owner, url) : null;
    },
  }));
  return {
    wake: attached.wake,
    dispose() { attached.dispose(); access(); relay(); keyChanges(); devices(); },
  };
};
