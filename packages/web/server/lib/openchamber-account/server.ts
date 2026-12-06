import { signDirectRoute, signRelayRoute, verifyConnectProof, type AccountKeysRuntime, type ConnectProof } from '@openchamber/account-core';
import { z } from 'zod';

import { isEnterpriseMode, watchEnterprisePolicy } from '../enterprise-mode.js';
import { fetchWithOutboundProxy } from '../outbound-proxy.js';
import type { RelayKeyStore } from '../relay/key-store.js';
import { deriveServerId, getOrCreateRelaySigningKeypair, signRelayMessage } from '../relay/signing-key.js';
import { accountDeviceInfo } from './device.js';
import { accountsEnabled, PRODUCTION_ACCOUNT_API_URL, resolveAccountApiUrl } from './endpoint.js';
import { answerAccountsOff } from './off-switch.js';
import { createOpenChamberAccountRuntime, type AccountAccessEvent, type AccountChangedEvent, type OpenChamberAccountRuntime } from './runtime.js';
import { createHostEndpoints } from './host-endpoints.js';
import { createAccountPush, type AccountPush } from './push.js';
import { publicJwkSchema, type BrowserDeviceRequest, type PublicJwk, type SignedRelayRoute } from './api-client.js';
import type { BrowserDevices } from './browser-devices.js';
import type { LiveMembers, MembersChanged } from './live-members.js';
import type { RelayPairingCandidate, RelayStatus } from '../relay/service.js';
import { registerOpenChamberAccountRoutes } from './routes.js';
import { parseConnectNotice, parseHookNotice, type AccountChannels } from './channel.js';
import { createRelayWake } from './wake.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { ProofRefusal, VerifyAccountGrant } from '../client-auth/account-grant.js';
import type { ClientRevoker } from '../client-auth/client-revoker.js';
import { clientConnections, requestAccountOf } from '../client-auth/client-connections.js';
import { isDesktopLocalClientRequest } from '../client-auth/desktop-local-token.js';
import { getBearerTokenFromRequest } from '../ui-auth/ui-auth.js';

export const startServerAccountRuntime = ({ dataDir, appVersion, broadcast, crypto, relayKeyStore, onSignedOut }: {
  dataDir: string;
  appVersion: string;
  broadcast: (event: AccountChangedEvent) => void;
  crypto: typeof import('node:crypto');
  relayKeyStore: RelayKeyStore;
  onSignedOut?: (accountId: string, deviceId: string) => void;
}) => {
  const runtime = createOpenChamberAccountRuntime({
    dataDir,
    resolveApiUrl: () => resolveAccountApiUrl(process.env),
    productionApiUrl: PRODUCTION_ACCOUNT_API_URL,
    isEnterpriseMode: () => isEnterpriseMode(),
    watchPolicy: (onChange) => watchEnterprisePolicy({ onChange }),
    fetchImpl: fetchWithOutboundProxy,
    device: accountDeviceInfo({ appVersion }),
    serverInstallId: async () => (await import('../package-manager.js')).getOrCreateInstallId('web'),
    broadcast,
    getRelayIdentity: async () => {
      const signing = await getOrCreateRelaySigningKeypair({ crypto, relayKeyStore });
      const publicJwk = publicJwkSchema.safeParse(signing.publicJwk);
      if (!publicJwk.success) return null;
      return {
        serverId: deriveServerId({ crypto }, signing.publicJwk),
        publicJwk: publicJwk.data,
        sign: (message: string) => signRelayMessage({ crypto }, signing.privateKey, message),
      };
    },
    onSignedOut,
  });
  if (accountsEnabled()) runtime.start();
  return runtime;
};

type RelayServiceView = {
  getStatus: () => Promise<RelayStatus>;
  getRouteCandidate: () => Promise<RelayPairingCandidate | null>;
  subscribeState: (listener: () => void) => () => void;
  reconcile: () => Promise<void>;
};

type ChannelAccount = Pick<OpenChamberAccountRuntime, 'ownerApi' | 'lease' | 'onAccess' | 'endpointsChanged'>;

export const attachAccountWake = ({ account, relayService, channels, onHookEvent = () => {} }: {
  account: ChannelAccount;
  relayService: Pick<RelayServiceView, 'getStatus' | 'reconcile'>;
  channels: Pick<AccountChannels, 'subscribe'>;
  onHookEvent?: (() => void) | undefined;
}) => {
  const wake = createRelayWake({ relay: relayService, onWake: () => account.endpointsChanged() });
  let subscribed: { key: string; unsubscribe: () => void } | null = null;
  let disposed = false;
  const sync = () => {
    const owner = account.ownerApi();
    const target = !disposed && owner && account.lease() ? { apiUrl: owner.apiUrl, token: owner.token } : null;
    const key = target ? `${target.apiUrl}\n${target.token}` : null;
    if (subscribed?.key === key) return;
    subscribed?.unsubscribe();
    subscribed = null;
    if (!target || !key) return;
    subscribed = {
      key,
      unsubscribe: channels.subscribe(target, {
        onMessage: (message) => {
          const instanceId = account.lease()?.instanceId;
          if (disposed || !instanceId) return;
          if (parseConnectNotice(message)?.instanceId === instanceId) wake.open();
          else if (parseHookNotice(message)?.instanceId === instanceId) onHookEvent();
        },
      }),
    };
  };
  const unsubscribe = account.onAccess((event) => {
    sync();
    if (event.type === 'gone' && !account.lease()) wake.end();
  });
  sync();
  return {
    wake,
    dispose: () => {
      disposed = true;
      unsubscribe();
      sync();
      wake.dispose();
    },
  };
};

const settingsOriginSchema = z.object({ publicOrigin: z.string() });

export const attachServerAccount = ({ app, account, keys, members, channels, clientRevoker, relayService, lanUrls, tunnelUrl, readSettings, localPort, onHookEvent }: {
  app: Application;
  onHookEvent?: () => void;
  channels: Pick<AccountChannels, 'subscribe'>;
  account: OpenChamberAccountRuntime;
  keys: MachineKeys;
  members: Pick<LiveMembers, 'onChange'>;
  clientRevoker: ClientRevoker;
  relayService: RelayServiceView;
  lanUrls: () => string[];
  tunnelUrl: () => string | null;
  readSettings: () => Promise<object>;
  localPort: () => number;
}) => {
  if (!accountsEnabled()) {
    answerAccountsOff(app, '/api/openchamber-account', process.env.OPENCHAMBER_ACCOUNT_SYNC_DEV_CONFIG ? (path) => path.startsWith('/sync/') || path === '/sign-ins' : undefined);
    const idleWake = createRelayWake({ relay: relayService, onWake: () => undefined });
    return { wake: idleWake, dispose: () => idleWake.dispose() };
  }
  registerOpenChamberAccountRoutes(app, account, keys, mayRequestConnectGrant({ isCurrent: accountIsCurrent(() => account) }));
  void clientRevoker.revokeUnprovenAccountClients().catch((error) => console.warn('[openchamber-account] could not revoke account clients without a device proof:', error instanceof Error ? error.message : error));
  const accountWake = attachAccountWake({ account, relayService, channels, onHookEvent });
  const stopEndingAccess = account.onAccess(endAccountAccess({ clientRevoker, connections: clientConnections }));
  const stopRelayState = relayService.subscribeState(() => account.endpointsChanged());
  const stopKeys = onKeysChanged(keys, () => account.endpointsChanged());
  const stopMembers = members.onChange(endRemovedMembers({ clientRevoker, connections: clientConnections }));
  account.setHostEndpoints(createHostEndpoints({
    lanUrls,
    tunnelUrl,
    publicOrigin: async () => {
      const parsed = settingsOriginSchema.safeParse(await readSettings());
      return parsed.success ? parsed.data.publicOrigin : null;
    },
    localPort,
    relay: async () => {
      const [status, candidate] = await Promise.all([relayService.getStatus(), relayService.getRouteCandidate()]);
      const hostEncPubJwk = publicJwkSchema.safeParse(candidate?.hostEncPubJwk);
      const owner = account.ownerApi();
      return {
        connected: status.state === 'connected',
        route: candidate && hostEncPubJwk.success && owner
          ? await signedRelayRoute(keys, owner, { relayUrl: candidate.relayUrl, serverId: candidate.serverId, hostEncPubJwk: hostEncPubJwk.data })
          : null,
      };
    },
    signLan: async (url) => {
      const owner = account.ownerApi();
      return owner ? signedDirectRoute(keys, owner, url) : null;
    },
  }));
  return {
    wake: accountWake.wake,
    dispose: () => {
      accountWake.dispose();
      stopEndingAccess();
      stopRelayState();
      stopKeys();
      stopMembers();
    },
  };
};

export type MachineKeys = Pick<AccountKeysRuntime, 'members' | 'sign' | 'status' | 'onKeys'>;

const onKeysChanged = (keys: Pick<MachineKeys, 'onKeys'>, onChange: () => void) => {
  let subscribed = false;
  const unsubscribe = keys.onKeys(() => {
    if (subscribed) onChange();
  });
  subscribed = true;
  return () => { unsubscribe(); };
};

export const signedRelayRoute = async (
  keys: Pick<MachineKeys, 'members' | 'sign'>,
  owner: { accountId: string; deviceId: string; instanceId: string | null },
  route: { relayUrl: string; serverId: string; hostEncPubJwk: PublicJwk },
): Promise<SignedRelayRoute | null> => {
  const members = await keys.members(owner.accountId);
  if (!members || !owner.instanceId) return null;
  const sig = await signRelayRoute((message) => keys.sign(owner.accountId, message), {
    keyspace: members.keyspace, incarnation: members.incarnation, instanceId: owner.instanceId, machineDeviceId: owner.deviceId, ...route,
  });
  return sig ? { relayUrl: route.relayUrl, hostEncPubJwk: route.hostEncPubJwk, sig } : null;
};

export const signedDirectRoute = async (
  keys: Pick<MachineKeys, 'members' | 'sign'>,
  owner: { accountId: string; deviceId: string; instanceId: string | null },
  url: string,
): Promise<string | null> => {
  const members = await keys.members(owner.accountId);
  if (!members || !owner.instanceId) return null;
  return signDirectRoute((message) => keys.sign(owner.accountId, message), {
    keyspace: members.keyspace, incarnation: members.incarnation, instanceId: owner.instanceId, machineDeviceId: owner.deviceId, url,
  });
};

export const endAccountAccess = ({ clientRevoker, connections }: {
  clientRevoker: Pick<ClientRevoker, 'revokeAccountClients' | 'revokeAllAccountClients' | 'closeAccountClientStreams'>;
  connections: Pick<typeof clientConnections, 'closeAccount'>;
}) => (event: AccountAccessEvent) => {
  if (event.type === 'lapsed') {
    connections.closeAccount(event.accountId);
    void clientRevoker.closeAccountClientStreams(event.accountId).catch((error) => console.warn('[openchamber-account] could not close account client streams:', error instanceof Error ? error.message : error));
    return;
  }
  const revoked = event.type === 'reconcile'
    ? clientRevoker.revokeAccountClients({ accountId: event.reconcile.accountId, liveDeviceIds: event.reconcile.liveDeviceIds })
    : clientRevoker.revokeAllAccountClients(event.accountId);
  if (event.type === 'reconcile') connections.closeAccount(event.reconcile.accountId, event.reconcile.accessEpoch);
  else connections.closeAccount(event.accountId);
  void revoked.catch((error) => console.warn('[openchamber-account] could not revoke account clients:', error instanceof Error ? error.message : error));
};

export const endRemovedMembers = ({ clientRevoker, connections }: {
  clientRevoker: Pick<ClientRevoker, 'revokeRemovedMemberClients'>;
  connections: Pick<typeof clientConnections, 'closeBrowsersExcept'>;
}): MembersChanged => (accountId, liveDeviceIds) => {
  connections.closeBrowsersExcept(accountId, liveDeviceIds);
  void clientRevoker.revokeRemovedMemberClients(accountId, liveDeviceIds).catch((error) => console.warn('[openchamber-account] could not revoke clients of removed devices:', error instanceof Error ? error.message : error));
};

export const mayRequestConnectGrant = (login: Pick<AccountLogin, 'isCurrent'>) => (req: Request, accountId: string) => {
  const token = getBearerTokenFromRequest(req);
  if (token && isDesktopLocalClientRequest(token, req)) return true;
  const session = requestAccountOf(req);
  return session !== null && session.accountId === accountId && login.isCurrent(session.accountId, session.accessEpoch);
};

type LeasedAccount = Pick<OpenChamberAccountRuntime, 'ownerApi' | 'lease'>;

export const accountPushFor = (account: () => LeasedAccount): AccountPush => createAccountPush(() => (account().lease() ? account().ownerApi() : null));

const ownerStillHolds = (account: LeasedAccount, token: string, accountId: string) =>
  account.ownerApi()?.token === token && account.lease()?.accountId === accountId;

const NONCE_TTL_MS = 10 * 60_000;

export const createNonceCache = (now: () => number = Date.now) => {
  const seen = new Map<string, number>();
  return (deviceId: string, nonce: string) => {
    const at = now();
    for (const [key, expiresAt] of seen) if (expiresAt <= at) seen.delete(key);
    const key = `${deviceId}:${nonce}`;
    if (seen.has(key)) return true;
    seen.set(key, at + NONCE_TTL_MS);
    return false;
  };
};

const proofRefusal = async ({ keys, seenNonce, owner, grant, proof, requesterDeviceId }: {
  keys: Pick<MachineKeys, 'members'>;
  seenNonce: (deviceId: string, nonce: string) => boolean;
  owner: { accountId: string; deviceId: string; instanceId: string | null };
  grant: string;
  proof: ConnectProof | null;
  requesterDeviceId: string;
}): Promise<ProofRefusal | null> => {
  const members = await keys.members(owner.accountId, true);
  if (!members) return 'machine_not_enrolled';
  if (!proof || !owner.instanceId || proof.deviceId !== requesterDeviceId) return 'bad_proof';
  const checked = await verifyConnectProof({ members, proof, grant, instanceId: owner.instanceId, machineDeviceId: owner.deviceId, now: Date.now(), seenNonce });
  if (checked.ok) return null;
  return checked.reason === 'not_member' || checked.reason === 'revoked' ? 'device_not_member' : 'bad_proof';
};

export const accountGrantVerifier = (
  account: () => LeasedAccount, keys: Pick<MachineKeys, 'members'>, seenNonce = createNonceCache(),
): VerifyAccountGrant => async (grant, proof) => {
  const owner = account().ownerApi();
  if (!owner || !ownerStillHolds(account(), owner.token, owner.accountId)) return { status: 'not_signed_in' };
  const result = await owner.client.verifyGrant(owner.token, grant);
  if (!ownerStillHolds(account(), owner.token, owner.accountId)) return { status: 'not_signed_in' };
  if (result.status === 'ok' && result.verification.account.id !== owner.accountId) return { status: 'rejected', reason: 'account_mismatch' };
  if (result.status === 'ok') {
    const refusal = await proofRefusal({ keys, seenNonce, owner, grant, proof, requesterDeviceId: result.verification.device.id });
    return refusal ? { status: 'refused', code: refusal } : { status: 'ok', ...result.verification };
  }
  if (result.status === 'rejected') return { status: 'rejected', reason: result.code };
  if (result.status === 'revoked') return { status: 'not_signed_in' };
  return { status: 'unreachable' };
};

export type AccountLogin = {
  target: () => { apiUrl: string; instanceId: string; accountId: string; accessEpoch: number } | null;
  redeem: (code: string, codeVerifier: string, browserDevice: BrowserDeviceRequest | null) => Promise<
    | { status: 'ok'; account: { id: string; email: string; name: string; accessEpoch: number }; access: 'owner' | 'shared' | 'member' | 'viewer'; browserDevice: { id: string; token: string } | null }
    | { status: 'rejected'; reason: string }
    | { status: 'unavailable' }
  >;
  isCurrent: (accountId: string, accessEpoch: number) => boolean;
  browserLive: (accountId: string, browserDeviceId: string) => Promise<boolean>;
  browsers: BrowserDevices;
};

const accountIsCurrent = (account: () => Pick<OpenChamberAccountRuntime, 'lease'>): AccountLogin['isCurrent'] => (accountId, accessEpoch) => {
  const lease = account().lease();
  return lease !== null && lease.accountId === accountId && accessEpoch >= lease.accessEpoch;
};

export const accountLoginFor = (account: () => OpenChamberAccountRuntime, browsers: BrowserDevices): AccountLogin => ({
  target: () => {
    const owner = account().ownerApi();
    const lease = account().lease();
    if (!owner || !lease || !lease.instanceId) return null;
    return { apiUrl: owner.apiUrl, instanceId: lease.instanceId, accountId: lease.accountId, accessEpoch: lease.accessEpoch };
  },
  redeem: async (code, codeVerifier, browserDevice) => {
    const owner = account().ownerApi();
    if (!owner) return { status: 'unavailable' };
    const result = await owner.client.redeemLogin(owner.token, code, codeVerifier, browserDevice);
    if (result.status === 'ok') {
      const { account: profile, access, browserDevice: created } = result.redemption;
      return { status: 'ok', account: profile, access, browserDevice: created ?? null };
    }
    if (result.status === 'rejected') return { status: 'rejected', reason: result.code };
    return { status: 'unavailable' };
  },
  isCurrent: accountIsCurrent(account),
  browserLive: (accountId, browserDeviceId) => browsers.isLive(accountId, browserDeviceId),
  browsers,
});
