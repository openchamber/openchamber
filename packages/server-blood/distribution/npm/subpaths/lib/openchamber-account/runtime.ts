import { binding } from '../../native.js';
import { createAccountApiClient } from './api-client.js';
import { createMachineRuntime, ownerOf } from './machine.js';
import { toMachineList } from './machine-list.js';
import { AVATAR_MAX_BYTES, EMPTY_MACHINE, createAccountStore, isAvatarContentType } from './store.js';
import type { AccountApiClient, AccountProfile, DeviceStart } from '../../../contracts/lib/openchamber-account/api-client.js';
import type { AccountFile, SignedInAccount } from '../../../contracts/lib/openchamber-account/store.js';
import type {
  AccountAccessEvent, AccountStatus, OpenChamberAccountRuntime, PublicAccount, SignInState,
  createOpenChamberAccountRuntime as Create,
} from '../../../contracts/lib/openchamber-account/runtime.js';

export const REVALIDATE_INTERVAL_MS = 300000;

export class AccountUnavailableError extends Error {
  constructor(readonly reason: 'not_launched' | 'enterprise_mode' | 'not_enabled' | 'unreachable', detail?: string) {
    super(detail ? `${reason}: ${detail}` : reason);
  }
}

type Account = SignedInAccount;
type Api = { apiUrl: string; client: AccountApiClient };
type Flow = Api & { interval: number; public: SignInState; deviceCode: string; installId: string | null; timer?: NodeJS.Timeout };
type Approved = { token: string; account: AccountProfile; deviceId: string };
const refreshProfile = binding<(file: AccountFile, entry: Account, image: Account['avatar'], profile?: AccountProfile,
  now?: () => number) => AccountFile>('core.refreshProfile');
const retireProfiles = binding<(file: AccountFile, done: Set<string>) => AccountFile>('core.retireProfiles');
const revocation = binding<(pending: AccountFile['pendingRevocations'][number], at: number, url: string,
  active: (url: string) => boolean) => 'expire' | 'skip' | 'revoke' | 'stop'>('core.pendingRevocation');
const profileEntry = binding<(flow: Flow, result: Approved, origin: string, now: () => number,
  initial: Account['machine']) => Account>('core.profileEntry');
const profileOwner = binding<(api: Api | { unavailable: 'not_launched' | 'enterprise_mode' }, entry: Account | null) => ReturnType<OpenChamberAccountRuntime['ownerApi']>>('core.profileOwner');
const updateLease = binding<(previous: string | null, lease: ReturnType<OpenChamberAccountRuntime['lease']>, emit: (event: AccountAccessEvent) => void) =>
  string | null>('core.profileLease');
const activeApi = binding<(enterprise: () => boolean, endpoint: () => string | null) =>
  { status: 'active'; apiUrl: string } | { status: 'not_launched' | 'enterprise_mode' }>('core.activeApi');
const project = binding<{
  (rows: Account[], url: string, mode: 'public', owner?: string): PublicAccount[];
  (rows: Account[], url: string, mode: 'credentials'): ReturnType<OpenChamberAccountRuntime['credentials']>;
  (rows: Account[], url: string, mode: 'all' | 'secondary', owner?: string): Account[];
  (rows: Account[], url: string, mode: 'one', id: string): Account | null;
}>('core.profiles');
const change = binding<(file: AccountFile, operation: 'in' | 'out' | 'revoke' | 'gone',
  entry: Pick<Account, 'token' | 'apiUrl'>, now: () => number) => AccountFile>('core.changeProfile');
const begin = binding<(start: DeviceStart, at: number) => Pick<Flow, 'interval' | 'public'>>('core.signIn');
const transition = binding<(status: string, current: boolean) =>
  'ignore' | 'abandon' | 'accept' | 'denied' | 'expired' | 'failed' | 'retry' | 'backoff'>('core.pollState');

export const createOpenChamberAccountRuntime: typeof Create = ({
  dataDir, resolveApiUrl, productionApiUrl, isEnterpriseMode, watchPolicy, fetchImpl, device, serverInstallId, broadcast,
  getRelayIdentity = async () => null, onSignedOut, now = Date.now, store = createAccountStore({ dataDir, now }),
}) => {
  const listeners = new Set<(event: AccountAccessEvent) => void>();
  let reachable = true;
  let stopped = false;
  let generation = 0;
  let flow: Flow | null = null;
  let ownerId: string | null = null;
  let expiry: NodeJS.Timeout | undefined;
  let initial: NodeJS.Timeout | undefined;
  let periodic: NodeJS.Timeout | undefined;
  let unwatch: (() => void) | undefined;
  let validation: Promise<void> | undefined;

  function api() {
    const config = activeApi(isEnterpriseMode, resolveApiUrl);
    if (config.status !== 'active') return { unavailable: config.status };
    const client = createAccountApiClient({ baseUrl: config.apiUrl, userAgent: `OpenChamber/${device.appVersion}`, fetchImpl });
    return { apiUrl: config.apiUrl, client };
  }
  function required(): Api {
    const current = api();
    if (current.unavailable) throw new AccountUnavailableError(current.unavailable);
    return current;
  }
  const active = (url: string) => api().apiUrl === url;
  const lookup = (url: string, id: string) => project(store.read().accounts, url, 'one', id);
  function status(): AccountStatus {
    const current = api();
    if (current.unavailable) return { available: false, reason: current.unavailable };
    const rows = store.read().accounts;
    const owner = ownerOf(rows, current.apiUrl);
    return {
      available: true, apiHost: new URL(current.apiUrl).host, production: current.apiUrl === productionApiUrl,
      accounts: project(rows, current.apiUrl, 'public', owner?.token), signIn: flow?.public ?? null, reachable,
      machine: owner ? { instanceId: owner.machine.instanceId, relay: owner.machine.relayClaim } : null,
    };
  }
  function announce(signedOutRemotely: string[] = []) {
    if (!stopped) broadcast({ type: 'openchamber:account.changed', properties: { status: status(), signedOutRemotely } });
  }
  function notify(event: AccountAccessEvent) {
    if (event.type === 'gone' && ownerId === event.accountId) ownerId = null;
    for (const listener of listeners) listener(event);
  }
  function remove(entry: Account, announceRemoval = true) {
    let removed = false;
    store.update(file => {
      const next = change(file, 'gone', entry, now);
      removed = next.accounts.length !== file.accounts.length;
      return next;
    });
    if (removed) {
      store.removeAvatar(entry);
      notify({ type: 'gone', accountId: entry.accountId });
      if (announceRemoval) announce([entry.profile.email]);
    }
    return removed;
  }
  const machine = createMachineRuntime({
    store, now, device, getRelayIdentity,
    activeApi() {
      const current = api();
      return current.unavailable ? null : current;
    },
    onReconcile: reconcile => notify({ type: 'reconcile', reconcile }),
    onOwnerRevoked: entry => { remove(entry); },
    onChange: () => announce(),
    onSettled: checkLease,
  });
  const lease = () => api().unavailable ? null : machine.lease();
  function checkLease() {
    const current = lease();
    ownerId = updateLease(ownerId, current, notify);
    clearTimeout(expiry);
    if (!current || stopped) return;
    expiry = setTimeout(checkLease, Math.max(0, current.expiresAt - now()) + 1);
    expiry.unref?.();
  }

  async function avatar(entry: Account, profile: AccountProfile) {
    const sourceUrl = profile.avatarUrl;
    if (!sourceUrl) {
      store.removeAvatar(entry);
      return null;
    }
    if (entry.avatar?.sourceUrl === sourceUrl && store.readAvatar(entry)) return entry.avatar;
    const url = URL.parse(sourceUrl);
    if (url?.protocol !== 'https:') return entry.avatar;
    let bytes: Uint8Array;
    let contentType: string;
    try {
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(15000) });
      contentType = response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '';
      if (!response.ok || !isAvatarContentType(contentType)) return entry.avatar;
      bytes = new Uint8Array(await response.arrayBuffer());
      if (!bytes.length || bytes.length > AVATAR_MAX_BYTES) return entry.avatar;
    } catch { return entry.avatar; }
    store.writeAvatar(entry, bytes);
    return { sourceUrl, contentType };
  }
  function clearRevocations(done: Set<string>) {
    store.update(file => retireProfiles(file, done));
  }
  async function flush(current: Api) {
    const done = new Set<string>();
    for (const pending of store.read().pendingRevocations) {
      const action = revocation(pending, now(), current.apiUrl, active);
      if (action === 'stop') break;
      if (action === 'expire') done.add(pending.token);
      if (action === 'revoke') {
        if ((await current.client.revokeSelf(pending.token)).status === 'revoked') done.add(pending.token);
      }
    }
    if (done.size) clearRevocations(done);
  }
  async function validate(includeOwner: boolean) {
    const current = api();
    if (current.unavailable) return;
    await flush(current);
    const rows = store.read().accounts;
    const owner = ownerOf(rows, current.apiUrl);
    const accounts = project(rows, current.apiUrl, includeOwner ? 'all' : 'secondary', owner?.token);
    const gone: string[] = [];
    let online = true;
    let dirty = false;
    for (const entry of accounts) {
      if (!active(current.apiUrl)) return;
      const result = await current.client.getAccount(entry.token);
      if (result.status === 'revoked') {
        if (remove(entry, false)) {
          gone.push(entry.profile.email);
          onSignedOut?.(entry.accountId, entry.deviceId);
        }
      } else if (result.status === 'ok') {
        const image = active(current.apiUrl) ? await avatar(entry, result.account) : entry.avatar;
        store.update(file => refreshProfile(file, entry, image, result.account, now));
        dirty = true;
      } else online = false;
    }
    const changed = reachable !== online;
    reachable = online;
    if (dirty || gone.length || changed) announce(gone);
    if (gone.length) void machine.beat();
  }
  function check(includeOwner = false) {
    validation ??= validate(includeOwner).catch(error => {
      console.warn('[openchamber-account] check failed:', error instanceof Error ? error.message : error);
    }).finally(() => { validation = undefined; });
    return validation;
  }
  function abandon(current: Flow, token: string) {
    try { store.update(file => change(file, 'revoke', { apiUrl: current.apiUrl, token }, now)); }
    catch {}
    if (!active(current.apiUrl)) return;
    void current.client.revokeSelf(token).then(result => {
      if (result.status === 'revoked') {
        try { clearRevocations(new Set([token])); } catch { return; }
      }
    });
  }
  function finish(state: SignInState['state']) {
    clearTimeout(flow?.timer);
    if (flow) flow.public = { ...flow.public, state };
    announce();
  }
  function accept(current: Flow, approval: Approved) {
    if (!active(current.apiUrl)) {
      abandon(current, approval.token);
      flow = null;
      announce();
      return;
    }
    const entry = profileEntry(current, approval, new URL(current.public.verificationUri).origin, now, EMPTY_MACHINE);
    try { store.update(file => change(file, 'in', entry, now)); }
    catch (error) {
      console.warn('[openchamber-account] could not save the credential:', error instanceof Error ? error.message : error);
      abandon(current, approval.token);
      finish('failed');
      return;
    }
    flow = null;
    reachable = true;
    announce();
    void machine.beat();
    if (active(entry.apiUrl)) void avatar(entry, approval.account).then(image => {
      if (!image) return;
      store.update(file => refreshProfile(file, entry, image));
      announce();
    }).catch(() => undefined);
  }
  function schedule(current: Flow) {
    current.timer = setTimeout(async () => {
      if (flow !== current || stopped) return;
      current.timer = undefined;
      if (!active(current.apiUrl)) {
        flow = null;
        return announce();
      }
      if (now() >= current.public.expiresAt) return finish('expired');
      const result = await current.client.pollDevice(current.deviceCode);
      const action = transition(result.status, flow === current && !stopped);
      if (action === 'ignore') return;
      if (result.status === 'approved') return action === 'abandon' ? abandon(current, result.token) : accept(current, result);
      if (action === 'denied' || action === 'expired' || action === 'failed') return finish(action);
      if (action === 'backoff') current.interval += 5000;
      schedule(current);
    }, current.interval);
    current.timer.unref?.();
  }
  function cancel() {
    generation++;
    clearTimeout(flow?.timer);
    flow = null;
  }
  return {
    status, lease,
    credentials() {
      const current = api();
      return current.unavailable ? [] : project(store.read().accounts, current.apiUrl, 'credentials');
    },
    async startSignIn({ installId }) {
      const current = required();
      const ticket = ++generation;
      const id = installId ?? await serverInstallId().catch(() => null);
      if (!active(current.apiUrl)) throw new AccountUnavailableError('enterprise_mode');
      const result = await current.client.startDevice({ ...device, installId: id });
      if (generation !== ticket || stopped) throw new AccountUnavailableError('unreachable', 'superseded');
      if (result.status === 'not_enabled') throw new AccountUnavailableError(result.status);
      if (result.status === 'unreachable') {
        reachable = false;
        announce();
        throw new AccountUnavailableError(result.status, result.detail);
      }
      clearTimeout(flow?.timer);
      const next = { ...current, installId: id, deviceCode: result.start.deviceCode, ...begin(result.start, now()) };
      flow = next;
      reachable = true;
      schedule(next);
      announce();
      return next.public;
    },
    cancelSignIn() { cancel(); announce(); },
    async signOut(accountId) {
      const current = required();
      const entry = lookup(current.apiUrl, accountId);
      if (!entry) return { revoked: true };
      store.update(file => change(file, 'out', entry, now));
      store.removeAvatar(entry);
      notify({ type: 'gone', accountId });
      onSignedOut?.(accountId, entry.deviceId);
      announce();
      void machine.beat();
      const timeout = new Promise<null>(resolve => { setTimeout(() => resolve(null), 5000).unref?.(); });
      const result = await Promise.race([current.client.revokeSelf(entry.token), timeout]);
      const revoked = result?.status === 'revoked';
      if (revoked) clearRevocations(new Set([entry.token]));
      return { revoked };
    },
    async refresh() {
      await Promise.all([check(true), machine.beat()]);
      return status();
    },
    ownerApi: () => profileOwner(api(), machine.owner()),
    async machines(id) {
      const current = required();
      const entry = lookup(current.apiUrl, id);
      if (!entry) return null;
      const [instances, devices] = await Promise.all([current.client.listInstances(entry.token), current.client.listDevices(entry.token)]);
      if (instances.status === 'revoked' || devices.status === 'revoked') {
        remove(entry);
        return null;
      }
      if (instances.status !== 'ok' || devices.status !== 'ok') throw new AccountUnavailableError('unreachable');
      return toMachineList(instances.instances, devices.devices, entry.deviceId);
    },
    async connectGrant(id, instanceId) {
      const current = required();
      const entry = lookup(current.apiUrl, id);
      if (!entry) return { status: 'not_signed_in' };
      const result = await current.client.createGrant(entry.token, instanceId);
      if (result.status === 'ok') return { status: 'ok', grant: result.grant, expiresIn: result.expiresIn };
      if (result.status === 'rejected') return { status: 'rejected', code: result.code, approvalUrl: result.approvalUrl ?? null };
      if (result.status !== 'revoked') throw new AccountUnavailableError(result.status);
      remove(entry);
      return { status: 'not_signed_in' };
    },
    async wake(instanceId) {
      const current = required();
      const rows = project(store.read().accounts, current.apiUrl, 'all');
      if (!rows.length) return 'not_signed_in';
      let limited = false;
      for (const row of rows) {
        const result = await current.client.wakeInstance(row.token, instanceId);
        if (result.status === 'ok') return 'woken';
        if (result.status === 'revoked') remove(row);
        if (result.status === 'rate_limited') limited = true;
        if (result.status === 'not_enabled' || result.status === 'unreachable') throw new AccountUnavailableError(result.status);
      }
      return limited ? 'rate_limited' : 'unknown';
    },
    onAccess(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    setHostEndpoints: provider => machine.setHostEndpoints(provider),
    endpointsChanged: () => void machine.beat(),
    avatar(id) {
      const current = api();
      const entry = current.unavailable ? null : lookup(current.apiUrl, id);
      return entry ? store.readAvatar(entry) : null;
    },
    start() {
      stopped = false;
      initial = setTimeout(() => { void check(); }, 10000);
      initial.unref?.();
      periodic = setInterval(() => { void check(); }, REVALIDATE_INTERVAL_MS);
      periodic.unref?.();
      unwatch = watchPolicy(() => { announce(); checkLease(); void machine.beat(); });
      machine.start();
      checkLease();
    },
    stop() {
      stopped = true;
      machine.stop();
      clearTimeout(expiry);
      unwatch?.();
      unwatch = undefined;
      cancel();
      clearTimeout(initial);
      clearInterval(periodic);
    },
  };
};
