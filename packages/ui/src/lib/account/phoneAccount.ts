import { phoneAccountApiUrl } from './phoneAccountSwitch';
import { checkRoutes, connectReadiness, type DeviceKeyAccess } from '@openchamber/account-core';
import { z } from 'zod';

import { KEYCHAIN_ACCESS_WHEN_UNLOCKED, MOBILE_SECURE_STORAGE_PREFIX, nativeSecure } from '@/apps/mobileSecureStorage';
import { getClientPlatform } from '@/lib/platform';
import { afterDelay } from '@/lib/timing/afterDelay';
import { everyDelay } from '@/lib/timing/everyDelay';
import { withDeadline } from '@/lib/timing/withDeadline';

import { AccountActionError, type AccountBackend } from './backend';
import type { AccountStatus, AccountSummary, SignInState } from './status';
import { apiDevicesSchema, apiInstancesSchema, toAccountMachines } from './machines';
import { readPushSealPublicJwk, writePushSealDeviceIds } from '@/apps/mobilePushSealKey';
import { markPhoneAccountLeaving } from './phonePageGenerations';
import { createPhonePush } from './phonePush';
import { loadStoredPushToken } from '@/apps/mobilePushTokens';
import { MOBILE_CONNECTIONS_CHANGED_EVENT } from '@/apps/mobileConnections';
import { buildEnv } from '@/lib/buildEnv';

const builtProductionUrl = z.string().url().safeParse(buildEnv.OPENCHAMBER_ACCOUNT_PRODUCTION_API_URL);
const buildConfig = {
  get url() { return phoneAccountApiUrl(); },
  productionUrl: builtProductionUrl.success ? builtProductionUrl.data : '',
};

const STORAGE_KEY = `${MOBILE_SECURE_STORAGE_PREFIX}openchamber-account`;
const STORAGE_TIMEOUT_MS = 3000;
const REQUEST_TIMEOUT_MS = 15_000;
const REVALIDATE_INTERVAL_MS = 5 * 60_000;
const RESUME_CHECK_MIN_GAP_MS = 60_000;
const PENDING_REVOKE_MAX_AGE_MS = 30 * 24 * 60 * 60_000;

const profileSchema = z.object({
  id: z.string().min(1).max(80),
  email: z.string().min(1).max(320),
  firstName: z.string().nullable().catch(null),
  lastName: z.string().nullable().catch(null),
  avatarUrl: z.string().nullable().catch(null),
  managed: z.object({ orgId: z.string(), orgName: z.string() }).nullable().catch(null),
});

type Profile = z.infer<typeof profileSchema>;

const storedAccountSchema = z.object({
  apiUrl: z.string(),
  accountId: z.string(),
  deviceId: z.string(),
  siteUrl: z.string().url(),
  token: z.string().startsWith('oc_app_'),
  profile: profileSchema,
  installId: z.string().nullable(),
  signedInAt: z.number(),
  checkedAt: z.number(),
});

const fileSchema = z.object({
  version: z.literal(1),
  accounts: z.array(storedAccountSchema),
  pendingRevocations: z.array(z.object({ apiUrl: z.string(), token: z.string(), since: z.number() })),
});

type StoredAccount = z.infer<typeof storedAccountSchema>;
type PhoneFile = z.infer<typeof fileSchema>;

const EMPTY: PhoneFile = { version: 1, accounts: [], pendingRevocations: [] };

const INSTALL_MARKER_KEY = 'openchamber.account.installed';

const installMarker = {
  present: (): boolean => {
    try {
      return window.localStorage.getItem(INSTALL_MARKER_KEY) === '1';
    } catch {
      return true;
    }
  },
  set: (): void => {
    try {
      window.localStorage.setItem(INSTALL_MARKER_KEY, '1');
    } catch {
      return;
    }
  },
};

const parseStored = (data: string): PhoneFile | null => {
  try {
    const parsed = fileSchema.safeParse(JSON.parse(data));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

const readFile = async (): Promise<PhoneFile> => {
  const { data } = await withDeadline(STORAGE_TIMEOUT_MS, nativeSecure.internalGetItem({ prefixedKey: STORAGE_KEY, sync: false }), 'account read');
  return data ? parseStored(data) ?? EMPTY : EMPTY;
};

const writeItem = (prefixedKey: string, data: string) => withDeadline(STORAGE_TIMEOUT_MS, nativeSecure.internalSetItem({
  prefixedKey,
  data,
  sync: false,
  access: KEYCHAIN_ACCESS_WHEN_UNLOCKED,
}), 'account write');

let fileQueue: Promise<unknown> = Promise.resolve();

const updateFile = <T = void>(change: (file: PhoneFile) => { file: PhoneFile; result?: T }): Promise<T | undefined> => {
  const next = fileQueue.then(async () => {
    const { data } = await withDeadline(STORAGE_TIMEOUT_MS, nativeSecure.internalGetItem({ prefixedKey: STORAGE_KEY, sync: false }), 'account read');
    const current = data ? parseStored(data) : EMPTY;
    if (data && !current) await writeItem(`${STORAGE_KEY}.unreadable`, data);
    const { file, result } = change(current ?? EMPTY);
    const serialized = JSON.stringify(file);
    if (serialized !== (data || JSON.stringify(EMPTY))) await writeItem(STORAGE_KEY, serialized);
    return result;
  });
  fileQueue = next.catch(() => undefined);
  return next;
};

type ApiAnswer = { status: number; payload: unknown } | null;

const textBody = z.string();

const callApi = async (apiUrl: string, path: string, init: { method: string; token?: string; body?: object }): Promise<ApiAnswer> => {
  try {
    const { CapacitorHttp } = await import('@capacitor/core');
    const headers = Object.fromEntries([
      ['Accept', 'application/json'],
      ['Content-Type', 'application/json'],
      ['Authorization', init.token ? `Bearer ${init.token}` : ''],
    ].filter(([, value]) => value));
    const response = await CapacitorHttp.request({
      url: `${apiUrl}${path}`,
      method: init.method,
      headers,
      data: init.body,
      disableRedirects: true,
      connectTimeout: REQUEST_TIMEOUT_MS,
      readTimeout: REQUEST_TIMEOUT_MS,
    });
    const text = textBody.safeParse(response.data);
    return { status: response.status, payload: text.success ? JSON.parse(text.data || 'null') : response.data };
  } catch {
    return null;
  }
};

const notEnabled = (answer: ApiAnswer) => answer?.status === 404
  && z.object({ error: z.literal('auth_not_enabled') }).safeParse(answer.payload).success;

const deviceName = () => {
  const platform = getClientPlatform();
  if (platform === 'ios') return /iPad/i.test(navigator.userAgent) ? 'iPad' : 'iPhone';
  return 'Android';
};

type Flow = { apiUrl: string; deviceCode: string; installId: string | null; intervalMs: number; cancelTimer: (() => void) | null; public: SignInState };

const appVersion = async () => {
  try {
    const { App } = await import('@capacitor/app');
    return (await App.getInfo()).version;
  } catch {
    return 'unknown';
  }
};

const announceSignedOut = async (entries: StoredAccount[]) => {
  if (entries.length === 0) return;
  const left = entries.map((entry) => markPhoneAccountLeaving(entry.accountId));
  try {
    await import('./phoneKeys')
      .then(async ({ forgetPhoneAccount }) => {
        for (const entry of entries) await forgetPhoneAccount(entry.accountId, entry.deviceId);
      })
      .catch(() => undefined);
  } finally {
    for (const done of left) done();
  }
};

const PUSH_REMOVAL_KEY = 'openchamber.accountPushRemoval';

export const removeAccountPushFor = (apiUrl: string): Promise<boolean> => createPhonePush({
  notificationsEnabled: () => false,
  apiUrl: async () => apiUrl,
  devices: async (url) => (await readFile()).accounts.filter((entry) => entry.apiUrl === url),
  sealPublicJwk: async () => null,
  writeSealDeviceIds: writePushSealDeviceIds,
  call: async (url, method, token, body) => (await callApi(url, '/v1/push/device', body ? { method, token, body } : { method, token }))?.status ?? null,
}).unregister();

export const notePendingAccountPushRemoval = (apiUrl: string | null) => {
  try {
    if (apiUrl) window.localStorage.setItem(PUSH_REMOVAL_KEY, apiUrl);
    else window.localStorage.removeItem(PUSH_REMOVAL_KEY);
  } catch {
    return;
  }
};

export const settlePendingAccountPushRemoval = async () => {
  let pending: string | null = null;
  try {
    pending = window.localStorage.getItem(PUSH_REMOVAL_KEY);
  } catch {
    return;
  }
  if (!pending || phoneAccountApiUrl()) return;
  if (await removeAccountPushFor(pending).catch(() => false)) notePendingAccountPushRemoval(null);
};

export const readPhoneAccountCredentials = async (): Promise<{ accountId: string; apiUrl: string; token: string; deviceId: string }[]> => {
  const apiUrl = buildConfig.url;
  if (!apiUrl) return [];
  return (await readFile()).accounts
    .filter((entry) => entry.apiUrl === apiUrl)
    .map((entry) => ({ accountId: entry.accountId, apiUrl: entry.apiUrl, token: entry.token, deviceId: entry.deviceId }));
};

export const createPhoneAccountBackend = ({ keys, enterprise, notificationsEnabled }: {
  keys: () => Promise<DeviceKeyAccess>;
  enterprise: { known: () => boolean; confirm: () => Promise<boolean | null> };
  notificationsEnabled: () => boolean;
}): AccountBackend => {
  const listeners = new Set<(status: AccountStatus, signedOutRemotely: string[]) => void>();
  let flow: Flow | null = null;
  let reachable = true;
  let lastCheckAt = 0;
  let checking: Promise<void> | null = null;
  let stopInterval: (() => void) | null = null;
  let startSeq = 0;

  const allowedApiUrl = async () => {
    if (!buildConfig.url) return null;
    return (await enterprise.confirm()) === false ? buildConfig.url : null;
  };

  const toSummary = (entry: StoredAccount): AccountSummary => ({
    id: entry.accountId,
    email: entry.profile.email,
    firstName: entry.profile.firstName,
    lastName: entry.profile.lastName,
    hasAvatar: Boolean(entry.profile.avatarUrl),
    managedBy: entry.profile.managed?.orgName || null,
    siteUrl: entry.siteUrl,
    signedInAt: entry.signedInAt,
    checkedAt: entry.checkedAt,
    owner: false,
  });

  const statusOf = (file: PhoneFile): AccountStatus => {
    const apiUrl = buildConfig.url;
    if (!apiUrl) return { available: false, reason: 'not_launched' };
    if (enterprise.known()) return { available: false, reason: 'enterprise_mode' };
    return {
      available: true,
      apiHost: new URL(apiUrl).host,
      production: apiUrl === buildConfig.productionUrl,
      accounts: file.accounts.filter((entry) => entry.apiUrl === apiUrl).map(toSummary),
      signIn: flow?.public ?? null,
      reachable,
      machine: null,
    };
  };

  const emit = async (signedOutRemotely: string[] = []) => {
    const status = statusOf(await readAccounts());
    for (const listener of listeners) listener(status, signedOutRemotely);
  };

  const removeAccount = (file: PhoneFile, apiUrl: string, accountId: string): PhoneFile => ({
    ...file,
    accounts: file.accounts.filter((entry) => !(entry.apiUrl === apiUrl && entry.accountId === accountId)),
  });

  const queueRevocation = (file: PhoneFile, apiUrl: string, token: string): PhoneFile => ({
    ...file,
    pendingRevocations: [...file.pendingRevocations.filter((item) => item.token !== token), { apiUrl, token, since: Date.now() }],
  });

  const dropRevocation = (token: string) => updateFile((file) => ({
    file: { ...file, pendingRevocations: file.pendingRevocations.filter((item) => item.token !== token) },
  }));

  const revoke = async (apiUrl: string, token: string) => {
    const answer = await callApi(apiUrl, '/v1/devices/self', { method: 'DELETE', token });
    return answer !== null && (answer.status === 200 || answer.status === 401);
  };

  const abandonToken = async (apiUrl: string, token: string) => {
    await updateFile((file) => ({ file: queueRevocation(file, apiUrl, token) })).catch(() => undefined);
    if ((await allowedApiUrl()) === apiUrl && await revoke(apiUrl, token)) await dropRevocation(token).catch(() => undefined);
  };

  let earlierInstallChecked: Promise<void> | null = null;
  const forgetEarlierInstall = () => {
    earlierInstallChecked ??= (async () => {
      if (installMarker.present()) return;
      await updateFile((file) => {
        let next: PhoneFile = { ...file, accounts: [] };
        for (const entry of file.accounts) next = queueRevocation(next, entry.apiUrl, entry.token);
        return { file: next };
      });
      installMarker.set();
    })().catch((error: Error) => {
      earlierInstallChecked = null;
      throw error;
    });
    return earlierInstallChecked;
  };

  const readAccounts = async (): Promise<PhoneFile> => {
    if (!buildConfig.url) return EMPTY;
    await forgetEarlierInstall();
    return readFile();
  };

  const checkOnce = async () => {
    const apiUrl = await allowedApiUrl();
    if (!apiUrl) return;
    lastCheckAt = Date.now();
    const file = await readAccounts();
    const revokedTokens = new Set<string>();
    for (const item of file.pendingRevocations) {
      if (Date.now() - item.since > PENDING_REVOKE_MAX_AGE_MS || (item.apiUrl === apiUrl && await revoke(apiUrl, item.token))) {
        revokedTokens.add(item.token);
      }
    }
    const gone = new Set<string>();
    const leaving: (() => void)[] = [];
    try {
      const profiles = new Map<string, Profile>();
      let anyUnreachable = false;
      for (const entry of file.accounts.filter((item) => item.apiUrl === apiUrl)) {
        const answer = await callApi(apiUrl, '/v1/account', { method: 'GET', token: entry.token });
        if (answer?.status === 401) {
          leaving.push(markPhoneAccountLeaving(entry.accountId));
          gone.add(entry.token);
          continue;
        }
        const parsed = z.object({ account: profileSchema }).safeParse(answer?.payload);
        if (answer?.status !== 200 || !parsed.success) {
          anyUnreachable = !notEnabled(answer) || anyUnreachable;
          continue;
        }
        profiles.set(entry.token, parsed.data.account);
      }
      const nothingChanged = revokedTokens.size === 0 && gone.size === 0
        && file.accounts.every((entry) => !profiles.has(entry.token) || JSON.stringify(profiles.get(entry.token)) === JSON.stringify(entry.profile));
      const signedOutRemotely = nothingChanged ? [] : await updateFile<string[]>((current) => ({
        file: {
          ...current,
          pendingRevocations: current.pendingRevocations.filter((item) => !revokedTokens.has(item.token)),
          accounts: current.accounts
            .filter((entry) => !gone.has(entry.token))
            .map((entry) => {
              const profile = profiles.get(entry.token);
              return profile ? { ...entry, profile, checkedAt: Date.now() } : entry;
            }),
        },
        result: current.accounts.filter((entry) => gone.has(entry.token)).map((entry) => entry.profile.email),
      }));
      await announceSignedOut(file.accounts.filter((entry) => gone.has(entry.token)));
      reachable = !anyUnreachable;
      await emit(signedOutRemotely ?? []);
    } finally {
      for (const done of leaving) done();
    }
  };

  const check = () => {
    checking ??= checkOnce()
      .catch((error) => console.warn('[account] check failed', error))
      .finally(() => { checking = null; });
    return checking;
  };

  const clearFlowTimer = () => {
    flow?.cancelTimer?.();
    if (flow) flow.cancelTimer = null;
  };

  const schedulePoll = (current: Flow) => {
    current.cancelTimer = afterDelay(current.intervalMs, () => { void poll(current); });
  };

  const finishFlow = async (state: SignInState['state']) => {
    clearFlowTimer();
    if (flow) flow.public = { ...flow.public, state };
    await emit();
  };

  const phonePush = createPhonePush({
    notificationsEnabled,
    apiUrl: allowedApiUrl,
    devices: async (apiUrl) => (await readAccounts()).accounts.filter((entry) => entry.apiUrl === apiUrl),
    sealPublicJwk: readPushSealPublicJwk,
    writeSealDeviceIds: writePushSealDeviceIds,
    call: async (apiUrl, method, token, body) => (await callApi(apiUrl, '/v1/push/device', body ? { method, token, body } : { method, token }))?.status ?? null,
  });
  const registerPush = phonePush.register;
  const unregisterPush = async () => { await phonePush.unregister(); };

  const registerStoredPush = async () => {
    const stored = await loadStoredPushToken().catch(() => null);
    const platform = stored?.platform === 'ios' || stored?.platform === 'android' ? stored.platform : null;
    if (!stored || !platform) return;
    await registerPush({ token: stored.token, platform, apnsEnv: stored.environment });
  };

  const commit = async (current: Flow, approved: { token: string; deviceId: string; account: Profile }) => {
    const { token, deviceId, account } = approved;
    let committed: boolean | undefined;
    try {
      committed = await updateFile<boolean>((file) => {
        if (flow !== current) return { file, result: false };
        const previous = file.accounts.find((item) => item.apiUrl === current.apiUrl && item.accountId === account.id);
        const without = removeAccount(file, current.apiUrl, account.id);
        const queued = previous ? queueRevocation(without, current.apiUrl, previous.token) : without;
        return {
          file: {
            ...queued,
            accounts: [...queued.accounts, {
              apiUrl: current.apiUrl, accountId: account.id, deviceId, siteUrl: new URL(current.public.verificationUri).origin,
              token, profile: account, installId: current.installId, signedInAt: Date.now(), checkedAt: Date.now(),
            }],
          },
          result: true,
        };
      });
    } catch (error) {
      console.warn('[account] could not save the credential', error);
      void abandonToken(current.apiUrl, token);
      if (flow === current) await finishFlow('failed');
      return;
    }
    if (!committed) {
      void abandonToken(current.apiUrl, token);
      return;
    }
    if (flow === current) flow = null;
    reachable = true;
    await emit();
    void registerStoredPush().then(() => window.dispatchEvent(new Event(MOBILE_CONNECTIONS_CHANGED_EVENT)));
  };

  const poll = async (current: Flow) => {
    if (flow !== current) return;
    current.cancelTimer = null;
    if ((await allowedApiUrl()) !== current.apiUrl) {
      if (flow !== current) return;
      flow = null;
      await emit();
      return;
    }
    if (flow !== current) return;
    if (Date.now() >= current.public.expiresAt) {
      await finishFlow('expired');
      return;
    }
    const answer = await callApi(current.apiUrl, '/v1/auth/device/token', { method: 'POST', body: { deviceCode: current.deviceCode } });
    const approved = z.object({
      status: z.literal('approved'),
      token: z.string().startsWith('oc_app_'),
      device: z.object({ id: z.string().min(1) }),
      account: profileSchema,
    }).safeParse(answer?.payload);
    if (flow !== current) {
      if (answer?.status === 200 && approved.success) void abandonToken(current.apiUrl, approved.data.token);
      return;
    }
    if (answer?.status === 200 && approved.success) {
      await commit(current, { token: approved.data.token, deviceId: approved.data.device.id, account: approved.data.account });
      return;
    }
    if (answer?.status === 202 || answer === null) {
      schedulePoll(current);
      return;
    }
    if (answer.status === 429) {
      current.intervalMs += 5_000;
      schedulePoll(current);
      return;
    }
    const ended = z.object({ status: z.enum(['denied', 'expired']) }).safeParse(answer.payload);
    await finishFlow(ended.success ? ended.data.status : 'failed');
  };

  const onVisible = () => {
    if (document.visibilityState !== 'visible') return;
    if (flow?.public.state === 'waiting' && flow.cancelTimer !== null) {
      clearFlowTimer();
      void poll(flow);
    }
    if (Date.now() - lastCheckAt >= RESUME_CHECK_MIN_GAP_MS) void check();
  };

  return {
    kind: 'phone',

    load: async () => statusOf(await readAccounts()),

    async refresh() {
      await check();
      return statusOf(await readAccounts());
    },

    async startSignIn({ installId }) {
      const seq = ++startSeq;
      const apiUrl = await allowedApiUrl();
      if (!apiUrl) throw new AccountActionError({ kind: 'unavailable' });
      const body = { deviceName: deviceName(), kind: 'mobile', platform: getClientPlatform(), appVersion: await appVersion() };
      const answer = await callApi(apiUrl, '/v1/auth/device/start', { method: 'POST', body: installId ? { ...body, installId } : body });
      if (seq !== startSeq) throw new AccountActionError({ kind: 'failed', message: null });
      if (notEnabled(answer)) throw new AccountActionError({ kind: 'not_enabled' });
      const started = z.object({
        deviceCode: z.string().startsWith('oc_device_'),
        userCode: z.string().min(4),
        verificationUri: z.string().url(),
        verificationUriComplete: z.string().url().optional(),
        expiresIn: z.number().int().positive(),
        interval: z.number().int().positive().catch(5),
      }).safeParse(answer?.payload);
      if (answer?.status !== 200 || !started.success) {
        reachable = false;
        await emit();
        throw new AccountActionError({ kind: 'unreachable' });
      }
      clearFlowTimer();
      const next: Flow = {
        apiUrl,
        deviceCode: started.data.deviceCode,
        installId,
        intervalMs: Math.max(5, started.data.interval) * 1000,
        cancelTimer: null,
        public: {
          userCode: started.data.userCode,
          verificationUri: started.data.verificationUri,
          verificationUriComplete: started.data.verificationUriComplete ?? null,
          expiresAt: Date.now() + started.data.expiresIn * 1000,
          state: 'waiting',
        },
      };
      flow = next;
      reachable = true;
      schedulePoll(next);
      await emit();
      return next.public;
    },

    async cancelSignIn() {
      startSeq += 1;
      clearFlowTimer();
      flow = null;
      await emit();
    },

    async signOut(accountId) {
      const apiUrl = buildConfig.url;
      if (!apiUrl || enterprise.known()) throw new AccountActionError({ kind: 'unavailable' });
      const left = markPhoneAccountLeaving(accountId);
      let removed: StoredAccount | null | undefined;
      try {
        removed = await updateFile<StoredAccount | null>((file) => {
          const entry = file.accounts.find((item) => item.apiUrl === apiUrl && item.accountId === accountId);
          if (!entry) return { file, result: null };
          return { file: queueRevocation(removeAccount(file, apiUrl, accountId), apiUrl, entry.token), result: entry };
        });
        if (removed) await announceSignedOut([removed]);
      } finally {
        left();
      }
      const token = removed?.token ?? null;
      await emit();
      if (!token) return { revoked: true };
      const allowed = await allowedApiUrl();
      const revoked = allowed === apiUrl && await revoke(apiUrl, token);
      if (revoked) await dropRevocation(token).catch(() => undefined);
      return { revoked };
    },

    async avatar(accountId) {
      const entry = (await readAccounts()).accounts.find((item) => item.accountId === accountId && item.apiUrl === buildConfig.url);
      const url = entry?.profile.avatarUrl;
      return url && url.startsWith('https://') ? { url, revoke: false } : null;
    },

    async machines(accountId) {
      const apiUrl = await allowedApiUrl();
      const entry = (await readAccounts()).accounts.find((item) => item.accountId === accountId && item.apiUrl === apiUrl);
      if (!apiUrl || !entry) throw new AccountActionError({ kind: 'unavailable' });
      const [instances, devices] = await Promise.all([
        callApi(apiUrl, '/v1/instances', { method: 'GET', token: entry.token }),
        callApi(apiUrl, '/v1/devices', { method: 'GET', token: entry.token }),
      ]);
      if (instances?.status === 401 || devices?.status === 401) {
        void check();
        throw new AccountActionError({ kind: 'unavailable' });
      }
      const parsedInstances = apiInstancesSchema.safeParse(instances?.payload);
      const parsedDevices = apiDevicesSchema.safeParse(devices?.payload);
      if (!parsedInstances.success || !parsedDevices.success) throw new AccountActionError({ kind: 'unreachable' });
      const machines = toAccountMachines(parsedInstances.data.instances, parsedDevices.data.devices, entry.deviceId);
      return checkRoutes(await (await keys()).members(accountId), machines);
    },

    async connectGrant(accountId, target) {
      const apiUrl = await allowedApiUrl();
      const entry = (await readAccounts()).accounts.find((item) => item.accountId === accountId && item.apiUrl === apiUrl);
      if (!apiUrl || !entry) return { status: 'not_signed_in' };
      const readiness = await connectReadiness(await keys(), accountId, target, Date.now);
      if (readiness.status !== 'ready') return { status: readiness.status };
      const answer = await callApi(apiUrl, '/v1/connect-grants', { method: 'POST', token: entry.token, body: { instanceId: target.instanceId } });
      if (answer === null) throw new AccountActionError({ kind: 'unreachable' });
      if (answer.status === 401) {
        void check();
        return { status: 'not_signed_in' };
      }
      const granted = z.object({ grant: z.string().startsWith('oc_grant_'), expiresIn: z.number().catch(120) }).safeParse(answer.payload);
      if (answer.status === 200 && granted.success) {
        const proof = await readiness.prove(granted.data.grant);
        return proof ? { status: 'ok', ...granted.data, proof } : { status: 'needs_enrolment' };
      }
      const refused = z.object({ error: z.string(), approvalUrl: z.string().url().optional() }).safeParse(answer.payload);
      return { status: 'rejected', code: refused.success ? refused.data.error : `http_${answer.status}`, approvalUrl: refused.success ? refused.data.approvalUrl ?? null : null };
    },

    async wake(instanceId) {
      const apiUrl = buildConfig.url && !enterprise.known() ? buildConfig.url : null;
      if (!apiUrl) return false;
      const path = `/v1/instances/${encodeURIComponent(instanceId)}/wake`;
      for (const entry of (await readAccounts()).accounts.filter((item) => item.apiUrl === apiUrl)) {
        if ((await callApi(apiUrl, path, { method: 'POST', token: entry.token }))?.status === 202) return true;
      }
      return false;
    },

    registerPush,

    unregisterPush,

    async deviceIds() {
      if (!buildConfig.url) return [];
      return (await readAccounts()).accounts.filter((entry) => entry.apiUrl === buildConfig.url).map((entry) => entry.deviceId);
    },

    subscribe(onChange) {
      if (!buildConfig.url) return () => undefined;
      listeners.add(onChange);
      if (listeners.size === 1) {
        document.addEventListener('visibilitychange', onVisible);
        stopInterval = everyDelay(REVALIDATE_INTERVAL_MS, () => { void check(); });
        void check();
      }
      return () => {
        listeners.delete(onChange);
        if (listeners.size > 0) return;
        document.removeEventListener('visibilitychange', onVisible);
        stopInterval?.();
        stopInterval = null;
      };
    },
  };
};
