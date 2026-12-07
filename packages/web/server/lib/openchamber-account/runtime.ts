import { createAccountApiClient, type AccountApiClient, type AccountProfile, type DeviceInfo } from './api-client.js';
import { AVATAR_MAX_BYTES, createAccountStore, EMPTY_MACHINE, isAvatarContentType, type AccountFile, type AccountStore, type SignedInAccount } from './store.js';
import { toMachineList } from './machine-list.js';
import { createMachineRuntime, ownerOf, type AccountReconcile, type HostEndpoints, type RelayIdentity } from './machine.js';

export const REVALIDATE_INTERVAL_MS = 5 * 60_000;
const FIRST_CHECK_DELAY_MS = 10_000;
const PENDING_REVOKE_MAX_AGE_MS = 30 * 24 * 60 * 60_000;
const SIGN_OUT_REVOKE_WAIT_MS = 5_000;

export type PublicAccount = {
  id: string;
  email: string;
  firstName: string | null;
  lastName: string | null;
  hasAvatar: boolean;
  managedBy: string | null;
  siteUrl: string;
  signedInAt: number;
  checkedAt: number;
  owner: boolean;
};

export type MachineStatus = { instanceId: string | null; relay: 'none' | 'claimed' | 'conflict' };

export type AccountAccessEvent = { type: 'reconcile'; reconcile: AccountReconcile } | { type: 'gone' | 'lapsed'; accountId: string };

export type SignInState = {
  userCode: string;
  verificationUri: string;
  verificationUriComplete: string | null;
  expiresAt: number;
  state: 'waiting' | 'denied' | 'expired' | 'failed';
};

export type AccountStatus =
  | { available: false; reason: 'not_launched' | 'enterprise_mode' }
  | {
    available: true;
    apiHost: string;
    production: boolean;
    accounts: PublicAccount[];
    signIn: SignInState | null;
    reachable: boolean;
    machine: MachineStatus | null;
  };

export type AccountChangedEvent = {
  type: 'openchamber:account.changed';
  properties: { status: AccountStatus; signedOutRemotely: string[] };
};

export class AccountUnavailableError extends Error {
  readonly reason: 'not_launched' | 'enterprise_mode' | 'not_enabled' | 'unreachable';

  constructor(reason: AccountUnavailableError['reason'], detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
    this.reason = reason;
  }
}

type Flow = {
  apiUrl: string;
  client: AccountApiClient;
  deviceCode: string;
  installId: string | null;
  intervalMs: number;
  timer: ReturnType<typeof setTimeout> | null;
  public: SignInState;
};

export const createOpenChamberAccountRuntime = ({
  dataDir,
  resolveApiUrl,
  productionApiUrl,
  isEnterpriseMode,
  watchPolicy,
  fetchImpl,
  device,
  serverInstallId,
  broadcast,
  getRelayIdentity = async () => null,
  onSignedOut,
  now = Date.now,
  store = createAccountStore({ dataDir, now }),
}: {
  dataDir: string;
  resolveApiUrl: () => string | null;
  productionApiUrl: string;
  isEnterpriseMode: () => boolean;
  watchPolicy: (onChange: () => void) => () => void;
  fetchImpl: typeof fetch;
  device: Omit<DeviceInfo, 'installId'>;
  serverInstallId: () => Promise<string | null>;
  broadcast: (event: AccountChangedEvent) => void;
  getRelayIdentity?: () => Promise<RelayIdentity | null>;
  onSignedOut?: ((accountId: string, deviceId: string) => void) | undefined;
  now?: () => number;
  store?: AccountStore;
}) => {
  let flow: Flow | null = null;
  let reachable = true;
  let interval: ReturnType<typeof setInterval> | null = null;
  let firstCheck: ReturnType<typeof setTimeout> | null = null;
  let validating: Promise<void> | null = null;
  let stopped = false;
  let startSeq = 0;
  let stopPolicyWatch: (() => void) | null = null;
  const accessListeners = new Set<(event: AccountAccessEvent) => void>();
  let leaseHolder: string | null = null;
  let leaseTimer: ReturnType<typeof setTimeout> | null = null;
  const emitAccess = (event: AccountAccessEvent) => {
    if (event.type === 'gone' && event.accountId === leaseHolder) leaseHolder = null;
    for (const listener of accessListeners) listener(event);
  };

  const activeApi = (): { apiUrl: string; client: AccountApiClient } | { unavailable: 'not_launched' | 'enterprise_mode' } => {
    if (isEnterpriseMode()) return { unavailable: 'enterprise_mode' };
    const apiUrl = resolveApiUrl();
    if (!apiUrl) return { unavailable: 'not_launched' };
    return { apiUrl, client: createAccountApiClient({ baseUrl: apiUrl, fetchImpl, userAgent: `OpenChamber/${device.appVersion}` }) };
  };

  const toPublic = (entry: SignedInAccount, ownerToken: string | null): PublicAccount => ({
    id: entry.accountId,
    email: entry.profile.email,
    firstName: entry.profile.firstName,
    lastName: entry.profile.lastName,
    hasAvatar: entry.avatar !== null,
    managedBy: entry.profile.managed?.orgName || null,
    siteUrl: entry.siteUrl,
    signedInAt: entry.signedInAt,
    checkedAt: entry.checkedAt,
    owner: entry.token === ownerToken,
  });

  const status = (): AccountStatus => {
    const api = activeApi();
    if ('unavailable' in api) return { available: false, reason: api.unavailable };
    const entries = store.read().accounts;
    const owner = ownerOf(entries, api.apiUrl);
    const accounts = entries.filter((entry) => entry.apiUrl === api.apiUrl).map((entry) => toPublic(entry, owner?.token ?? null));
    return {
      available: true,
      apiHost: new URL(api.apiUrl).host,
      production: api.apiUrl === productionApiUrl,
      accounts,
      signIn: flow?.public ?? null,
      reachable,
      machine: owner ? { instanceId: owner.machine.instanceId, relay: owner.machine.relayClaim } : null,
    };
  };

  const announce = (signedOutRemotely: string[] = []) => {
    if (stopped) return;
    broadcast({ type: 'openchamber:account.changed', properties: { status: status(), signedOutRemotely } });
  };

  const requireApi = () => {
    const api = activeApi();
    if ('unavailable' in api) throw new AccountUnavailableError(api.unavailable);
    return api;
  };

  const fetchAvatar = async (sourceUrl: string): Promise<{ bytes: Uint8Array; contentType: string } | null> => {
    const parsed = URL.parse(sourceUrl);
    if (!parsed || parsed.protocol !== 'https:') return null;
    try {
      const response = await fetchImpl(parsed, { signal: AbortSignal.timeout(15_000) });
      const contentType = (response.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
      if (!response.ok || !isAvatarContentType(contentType)) return null;
      const bytes = new Uint8Array(await response.arrayBuffer());
      if (bytes.byteLength === 0 || bytes.byteLength > AVATAR_MAX_BYTES) return null;
      return { bytes, contentType };
    } catch {
      return null;
    }
  };

  const refreshAvatar = async (entry: SignedInAccount, profile: AccountProfile): Promise<SignedInAccount['avatar']> => {
    const sourceUrl = profile.avatarUrl;
    if (!sourceUrl) {
      store.removeAvatar(entry);
      return null;
    }
    if (entry.avatar?.sourceUrl === sourceUrl && store.readAvatar(entry)) return entry.avatar;
    const fetched = await fetchAvatar(sourceUrl);
    if (!fetched) return entry.avatar;
    store.writeAvatar(entry, fetched.bytes);
    return { sourceUrl, contentType: fetched.contentType };
  };

  const removeEntry = (file: AccountFile, apiUrl: string, accountId: string): AccountFile => ({
    ...file,
    accounts: file.accounts.filter((entry) => !(entry.apiUrl === apiUrl && entry.accountId === accountId)),
  });

  const queueRevocation = (file: AccountFile, apiUrl: string, token: string): AccountFile => ({
    ...file,
    pendingRevocations: [...file.pendingRevocations.filter((pending) => pending.token !== token), { apiUrl, token, since: now() }],
  });

  const flushRevocations = async (api: { apiUrl: string; client: AccountApiClient }) => {
    const pending = store.read().pendingRevocations;
    const done = new Set<string>();
    for (const item of pending) {
      if (now() - item.since > PENDING_REVOKE_MAX_AGE_MS) {
        done.add(item.token);
        continue;
      }
      if (item.apiUrl !== api.apiUrl) continue;
      if (!stillActive(api.apiUrl)) break;
      const result = await api.client.revokeSelf(item.token);
      if (result.status === 'revoked') done.add(item.token);
    }
    if (done.size > 0) {
      store.update((file) => ({ ...file, pendingRevocations: file.pendingRevocations.filter((item) => !done.has(item.token)) }));
    }
  };

  const stillActive = (apiUrl: string) => {
    const api = activeApi();
    return 'unavailable' in api || api.apiUrl !== apiUrl ? null : api;
  };

  const machine = createMachineRuntime({
    store,
    now,
    device,
    activeApi: () => {
      const api = activeApi();
      return 'unavailable' in api ? null : api;
    },
    getRelayIdentity,
    onReconcile: (reconcile) => emitAccess({ type: 'reconcile', reconcile }),
    onOwnerRevoked: (entry) => {
      if (dropRevoked(entry)) announce([entry.profile.email]);
    },
    onChange: () => announce(),
    onSettled: () => checkLease(),
  });

  const currentLease = () => ('unavailable' in activeApi() ? null : machine.lease());

  const checkLease = () => {
    const lease = currentLease();
    if (leaseHolder !== null && leaseHolder !== lease?.accountId) emitAccess({ type: 'lapsed', accountId: leaseHolder });
    leaseHolder = lease?.accountId ?? null;
    if (leaseTimer) clearTimeout(leaseTimer);
    leaseTimer = null;
    if (!lease || stopped) return;
    leaseTimer = setTimeout(checkLease, Math.max(0, lease.expiresAt - now()) + 1);
    leaseTimer.unref?.();
  };

  const dropRevoked = (entry: SignedInAccount) => {
    let removed = false;
    store.update((file) => {
      const accounts = file.accounts.filter((item) => item.token !== entry.token);
      removed = accounts.length !== file.accounts.length;
      return { ...file, accounts };
    });
    if (!removed) return false;
    store.removeAvatar(entry);
    emitAccess({ type: 'gone', accountId: entry.accountId });
    return true;
  };

  const validateOnce = async (includeOwner: boolean) => {
    const api = activeApi();
    if ('unavailable' in api) return;
    await flushRevocations(api);
    const all = store.read().accounts;
    const ownerToken = ownerOf(all, api.apiUrl)?.token;
    const entries = all.filter((entry) => entry.apiUrl === api.apiUrl && (includeOwner || entry.token !== ownerToken));
    const signedOutRemotely: string[] = [];
    let anyUnreachable = false;
    let changed = false;
    for (const entry of entries) {
      if (!stillActive(api.apiUrl)) return;
      const result = await api.client.getAccount(entry.token);
      if (result.status === 'revoked') {
        if (dropRevoked(entry)) {
          signedOutRemotely.push(entry.profile.email);
          onSignedOut?.(entry.accountId, entry.deviceId);
          changed = true;
        }
        continue;
      }
      if (result.status !== 'ok') {
        anyUnreachable = true;
        continue;
      }
      const avatar = stillActive(api.apiUrl) ? await refreshAvatar(entry, result.account) : entry.avatar;
      store.update((file) => ({
        ...file,
        accounts: file.accounts.map((item) => (item.apiUrl === entry.apiUrl && item.accountId === entry.accountId && item.token === entry.token
          ? { ...item, profile: result.account, avatar, checkedAt: now() }
          : item)),
      }));
      changed = true;
    }
    if (reachable === anyUnreachable) {
      reachable = !anyUnreachable;
      changed = true;
    }
    if (changed) announce(signedOutRemotely);
    if (signedOutRemotely.length > 0) void machine.beat();
  };

  const validate = (includeOwner = false) => {
    validating ??= validateOnce(includeOwner)
      .catch((error) => console.warn('[openchamber-account] check failed:', error instanceof Error ? error.message : error))
      .finally(() => { validating = null; });
    return validating;
  };

  const clearFlowTimer = () => {
    if (flow?.timer) clearTimeout(flow.timer);
    if (flow) flow.timer = null;
  };

  const finishFlow = (state: SignInState['state']) => {
    clearFlowTimer();
    if (flow) flow.public = { ...flow.public, state };
    announce();
  };

  const updateIfWritable = (change: (file: AccountFile) => AccountFile) => {
    try {
      store.update(change);
      return true;
    } catch {
      return false;
    }
  };

  const abandonToken = (current: Flow, token: string) => {
    updateIfWritable((file) => queueRevocation(file, current.apiUrl, token));
    if (!stillActive(current.apiUrl)) return;
    void current.client.revokeSelf(token).then((result) => {
      if (result.status === 'revoked') updateIfWritable((file) => ({ ...file, pendingRevocations: file.pendingRevocations.filter((item) => item.token !== token) }));
    });
  };

  const completeSignIn = (current: Flow, approved: { token: string; deviceId: string; account: AccountProfile }) => {
    if (!stillActive(current.apiUrl)) {
      abandonToken(current, approved.token);
      flow = null;
      announce();
      return;
    }
    const entry: SignedInAccount = {
      apiUrl: current.apiUrl,
      accountId: approved.account.id,
      deviceId: approved.deviceId,
      siteUrl: new URL(current.public.verificationUri).origin,
      token: approved.token,
      profile: approved.account,
      avatar: null,
      installId: current.installId,
      signedInAt: now(),
      checkedAt: now(),
      machine: EMPTY_MACHINE,
    };
    try {
      store.update((file) => {
        const previous = file.accounts.find((item) => item.apiUrl === entry.apiUrl && item.accountId === entry.accountId);
        const withoutPrevious = removeEntry(file, entry.apiUrl, entry.accountId);
        const queued = previous ? queueRevocation(withoutPrevious, entry.apiUrl, previous.token) : withoutPrevious;
        if (previous) entry.signedInAt = previous.signedInAt;
        return { ...queued, accounts: [...queued.accounts, entry] };
      });
    } catch (error) {
      console.warn('[openchamber-account] could not save the credential:', error instanceof Error ? error.message : error);
      abandonToken(current, approved.token);
      finishFlow('failed');
      return;
    }
    flow = null;
    reachable = true;
    announce();
    void machine.beat();
    if (!stillActive(entry.apiUrl)) return;
    void refreshAvatar(entry, approved.account)
      .then((avatar) => {
        if (!avatar) return;
        store.update((file) => ({ ...file, accounts: file.accounts.map((item) => (item.token === entry.token ? { ...item, avatar } : item)) }));
        announce();
      })
      .catch(() => undefined);
  };

  const schedulePoll = (current: Flow) => {
    current.timer = setTimeout(() => {
      void pollOnce(current);
    }, current.intervalMs);
    current.timer.unref?.();
  };

  const pollOnce = async (current: Flow) => {
    if (flow !== current || stopped) return;
    current.timer = null;
    if (!stillActive(current.apiUrl)) {
      flow = null;
      announce();
      return;
    }
    if (now() >= current.public.expiresAt) {
      finishFlow('expired');
      return;
    }
    const result = await current.client.pollDevice(current.deviceCode);
    if (flow !== current || stopped) {
      if (result.status === 'approved') abandonToken(current, result.token);
      return;
    }
    switch (result.status) {
      case 'approved':
        completeSignIn(current, result);
        return;
      case 'denied':
        finishFlow('denied');
        return;
      case 'expired':
        finishFlow('expired');
        return;
      case 'invalid':
      case 'not_enabled':
        finishFlow('failed');
        return;
      case 'slow_down':
        current.intervalMs += 5_000;
        schedulePoll(current);
        return;
      case 'pending':
      case 'unreachable':
        schedulePoll(current);
        return;
    }
  };

  return {
    status,

    credentials(): { accountId: string; apiUrl: string; token: string; deviceId: string }[] {
      const api = activeApi();
      if ('unavailable' in api) return [];
      return store.read().accounts
        .filter((entry) => entry.apiUrl === api.apiUrl)
        .map((entry) => ({ accountId: entry.accountId, apiUrl: entry.apiUrl, token: entry.token, deviceId: entry.deviceId }));
    },

    async startSignIn({ installId }: { installId: string | null }): Promise<SignInState> {
      const api = requireApi();
      const seq = ++startSeq;
      const resolvedInstallId = installId ?? await serverInstallId().catch(() => null);
      if (!stillActive(api.apiUrl)) throw new AccountUnavailableError('enterprise_mode');
      const started = await api.client.startDevice({ ...device, installId: resolvedInstallId });
      if (seq !== startSeq || stopped) throw new AccountUnavailableError('unreachable', 'superseded');
      if (started.status === 'not_enabled') throw new AccountUnavailableError('not_enabled');
      if (started.status === 'unreachable') {
        reachable = false;
        announce();
        throw new AccountUnavailableError('unreachable', started.detail);
      }
      clearFlowTimer();
      const { start } = started;
      const next: Flow = {
        apiUrl: api.apiUrl,
        client: api.client,
        deviceCode: start.deviceCode,
        installId: resolvedInstallId,
        intervalMs: Math.max(5, start.interval) * 1000,
        timer: null,
        public: {
          userCode: start.userCode,
          verificationUri: start.verificationUri,
          verificationUriComplete: start.verificationUriComplete ?? null,
          expiresAt: now() + start.expiresIn * 1000,
          state: 'waiting',
        },
      };
      flow = next;
      reachable = true;
      schedulePoll(next);
      announce();
      return next.public;
    },

    cancelSignIn() {
      startSeq += 1;
      clearFlowTimer();
      flow = null;
      announce();
    },

    async signOut(accountId: string): Promise<{ revoked: boolean }> {
      const api = requireApi();
      const entry = store.read().accounts.find((item) => item.apiUrl === api.apiUrl && item.accountId === accountId);
      if (!entry) return { revoked: true };
      store.update((file) => queueRevocation(removeEntry(file, api.apiUrl, accountId), api.apiUrl, entry.token));
      store.removeAvatar(entry);
      emitAccess({ type: 'gone', accountId });
      onSignedOut?.(accountId, entry.deviceId);
      announce();
      void machine.beat();
      const timeout = new Promise<null>((resolve) => {
        const timer = setTimeout(() => resolve(null), SIGN_OUT_REVOKE_WAIT_MS);
        timer.unref?.();
      });
      const result = await Promise.race([api.client.revokeSelf(entry.token), timeout]);
      const revoked = result?.status === 'revoked';
      if (revoked) {
        store.update((file) => ({ ...file, pendingRevocations: file.pendingRevocations.filter((item) => item.token !== entry.token) }));
      }
      return { revoked };
    },

    async refresh() {
      await Promise.all([validate(true), machine.beat()]);
      return status();
    },

    lease: currentLease,

    ownerApi() {
      const api = activeApi();
      const entry = machine.owner();
      if ('unavailable' in api || !entry) return null;
      return { apiUrl: api.apiUrl, client: api.client, token: entry.token, accountId: entry.accountId, deviceId: entry.deviceId, instanceId: entry.machine.instanceId, pushDevicesVersion: entry.machine.pushDevicesVersion };
    },

    accountApi(accountId: string) {
      const api = activeApi();
      if ('unavailable' in api) return null;
      const entry = store.read().accounts.find((item) => item.apiUrl === api.apiUrl && item.accountId === accountId);
      return entry ? { client: api.client, token: entry.token, accountId: entry.accountId, deviceId: entry.deviceId } : null;
    },

    async machines(accountId: string) {
      const api = requireApi();
      const entry = store.read().accounts.find((item) => item.apiUrl === api.apiUrl && item.accountId === accountId);
      if (!entry) return null;
      const [instances, devices] = await Promise.all([api.client.listInstances(entry.token), api.client.listDevices(entry.token)]);
      if (instances.status === 'revoked' || devices.status === 'revoked') {
        if (dropRevoked(entry)) announce([entry.profile.email]);
        return null;
      }
      if (instances.status !== 'ok' || devices.status !== 'ok') throw new AccountUnavailableError('unreachable');
      return toMachineList(instances.instances, devices.devices, entry.deviceId);
    },

    async connectGrant(accountId: string, instanceId: string) {
      const api = requireApi();
      const entry = store.read().accounts.find((item) => item.apiUrl === api.apiUrl && item.accountId === accountId);
      if (!entry) return { status: 'not_signed_in' as const };
      const result = await api.client.createGrant(entry.token, instanceId);
      if (result.status === 'ok') return { status: 'ok' as const, grant: result.grant, expiresIn: result.expiresIn };
      if (result.status === 'rejected') return { status: 'rejected' as const, code: result.code, approvalUrl: result.approvalUrl ?? null };
      if (result.status === 'revoked') {
        if (dropRevoked(entry)) announce([entry.profile.email]);
        return { status: 'not_signed_in' as const };
      }
      throw new AccountUnavailableError(result.status === 'not_enabled' ? 'not_enabled' : 'unreachable');
    },

    async wake(instanceId: string): Promise<'woken' | 'unknown' | 'rate_limited' | 'not_signed_in'> {
      const api = requireApi();
      const entries = store.read().accounts.filter((item) => item.apiUrl === api.apiUrl);
      if (entries.length === 0) return 'not_signed_in';
      let answer: 'unknown' | 'rate_limited' = 'unknown';
      for (const entry of entries) {
        const result = await api.client.wakeInstance(entry.token, instanceId);
        if (result.status === 'ok') return 'woken';
        if (result.status === 'rate_limited') answer = 'rate_limited';
        if (result.status === 'revoked' && dropRevoked(entry)) announce([entry.profile.email]);
        if (result.status === 'not_enabled' || result.status === 'unreachable') throw new AccountUnavailableError(result.status);
      }
      return answer;
    },

    onAccess(listener: (event: AccountAccessEvent) => void) {
      accessListeners.add(listener);
      return () => accessListeners.delete(listener);
    },

    setHostEndpoints: (provider: () => Promise<HostEndpoints>) => machine.setHostEndpoints(provider),
    endpointsChanged: () => void machine.beat(),

    avatar(accountId: string) {
      const api = activeApi();
      if ('unavailable' in api) return null;
      const entry = store.read().accounts.find((item) => item.apiUrl === api.apiUrl && item.accountId === accountId);
      return entry ? store.readAvatar(entry) : null;
    },

    start() {
      stopped = false;
      firstCheck = setTimeout(() => { void validate(); }, FIRST_CHECK_DELAY_MS);
      firstCheck.unref?.();
      interval = setInterval(() => { void validate(); }, REVALIDATE_INTERVAL_MS);
      interval.unref?.();
      stopPolicyWatch = watchPolicy(() => {
        announce();
        checkLease();
        void machine.beat();
      });
      machine.start();
      checkLease();
    },

    stop() {
      stopped = true;
      machine.stop();
      if (leaseTimer) clearTimeout(leaseTimer);
      leaseTimer = null;
      stopPolicyWatch?.();
      stopPolicyWatch = null;
      startSeq += 1;
      clearFlowTimer();
      flow = null;
      if (firstCheck) clearTimeout(firstCheck);
      if (interval) clearInterval(interval);
      firstCheck = null;
      interval = null;
    },
  };
};

export type OpenChamberAccountRuntime = ReturnType<typeof createOpenChamberAccountRuntime>;
