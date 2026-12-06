import { create } from 'zustand';

import { AccountActionError, type AccountBackend, type AccountRequestError } from '@/lib/account/backend';
import { createPhoneAccountBackend } from '@/lib/account/phoneAccount';
import { confirmPhoneEnterpriseMode } from '@/lib/account/phoneEnterprise';
import { createServerAccountBackend } from '@/lib/account/serverAccount';
import type { AccountStatus } from '@/lib/account/status';
import type { AccountMachine, ConnectGrantResult, MachineTarget } from '@/lib/account/machines';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { readEnterpriseModeNow, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useUIStore } from '@/stores/useUIStore';
import { getUpdateCheckInstallId } from '@/stores/useUpdateStore';

type AccountStore = {
  status: AccountStatus | null;
  loadFailed: boolean;
};

export const useOpenChamberAccountStore = create<AccountStore>(() => ({ status: null, loadFailed: false }));

export type AccountActionResult<T = undefined> = { ok: true; value: T } | { ok: false; reason: AccountRequestError };

let backend: AccountBackend | null | undefined;
let loadSeq = 0;

const getBackend = (): AccountBackend | null => {
  if (backend !== undefined) return backend;
  if (isVSCodeRuntime()) backend = null;
  else if (isCapacitorApp()) {
    backend = createPhoneAccountBackend({
      keys: async () => (await import('@/lib/account/phoneKeys')).phoneKeysRuntime(),
      enterprise: { known: () => useEnterprisePolicyStore.getState().enterpriseMode, confirm: () => confirmPhoneEnterpriseMode(readEnterpriseModeNow) },
      notificationsEnabled: () => useUIStore.getState().nativeNotificationsEnabled,
    });
  } else backend = createServerAccountBackend();
  return backend;
};

const accountsNotLaunched = (status: AccountStatus | null) => status?.available === false && status.reason === 'not_launched';

const setStatus = (status: AccountStatus) => useOpenChamberAccountStore.setState({ status, loadFailed: false });

const run = async (work: () => Promise<AccountStatus>) => {
  const seq = ++loadSeq;
  try {
    const status = await work();
    if (seq === loadSeq) setStatus(status);
  } catch {
    if (seq === loadSeq) useOpenChamberAccountStore.setState({ loadFailed: true });
  }
};

const act = async <T,>(work: (target: AccountBackend) => Promise<T>): Promise<AccountActionResult<T>> => {
  const target = getBackend();
  if (!target) return { ok: false, reason: { kind: 'unavailable' } };
  let value: T;
  try {
    value = await work(target);
  } catch (error) {
    return { ok: false, reason: error instanceof AccountActionError ? error.reason : { kind: 'failed', message: null } };
  }
  await run(() => target.load());
  return { ok: true, value };
};

export const accountActions = {
  load: () => {
    const target = getBackend();
    return target ? run(() => target.load()) : Promise.resolve();
  },
  refresh: () => {
    const target = getBackend();
    return target ? run(() => target.refresh()) : Promise.resolve();
  },
  startSignIn: () => act((target) => target.startSignIn({ installId: getUpdateCheckInstallId() })),
  cancelSignIn: () => act((target) => target.cancelSignIn()),
  signOut: (accountId: string) => act((target) => target.signOut(accountId)),
  avatar: (accountId: string) => getBackend()?.avatar(accountId) ?? Promise.resolve(null),
  machines: async (accountId: string): Promise<AccountActionResult<AccountMachine[]>> => {
    const target = getBackend();
    if (!target) return { ok: false, reason: { kind: 'unavailable' } };
    try {
      return { ok: true, value: await target.machines(accountId) };
    } catch (error) {
      return { ok: false, reason: error instanceof AccountActionError ? error.reason : { kind: 'failed', message: null } };
    }
  },
  deviceIds: (): Promise<string[]> => getBackend()?.deviceIds?.().catch(() => []) ?? Promise.resolve([]),
  registerPush: (device: { token: string; platform: 'ios' | 'android'; apnsEnv?: 'sandbox' | 'production' }) =>
    getBackend()?.registerPush?.(device).catch(() => undefined) ?? Promise.resolve(undefined),
  unregisterPush: (): Promise<void> => getBackend()?.unregisterPush?.().catch(() => undefined) ?? Promise.resolve(),
  wake: (instanceId: string): Promise<boolean> => getBackend()?.wake(instanceId).catch(() => false) ?? Promise.resolve(false),
  connectGrant: async (accountId: string, machine: MachineTarget): Promise<AccountActionResult<ConnectGrantResult>> => {
    const target = getBackend();
    if (!target) return { ok: false, reason: { kind: 'unavailable' } };
    try {
      return { ok: true, value: await target.connectGrant(accountId, machine) };
    } catch (error) {
      return { ok: false, reason: error instanceof AccountActionError ? error.reason : { kind: 'failed', message: null } };
    }
  },
};

let connection: { count: number; release: () => void } | null = null;
const signedOutListeners = new Set<(emails: string[]) => void>();

export const connectAccountStore = (onSignedOutRemotely?: (emails: string[]) => void): (() => void) => {
  if (onSignedOutRemotely) signedOutListeners.add(onSignedOutRemotely);
  if (connection) connection.count += 1;
  else connection = { count: 1, release: openAccountStoreConnection() };
  let released = false;
  return () => {
    if (released) return;
    released = true;
    if (onSignedOutRemotely) signedOutListeners.delete(onSignedOutRemotely);
    if (!connection) return;
    connection.count -= 1;
    if (connection.count > 0) return;
    connection.release();
    connection = null;
  };
};

const openAccountStoreConnection = (): (() => void) => {
  const target = getBackend();
  if (!target) return () => undefined;
  void accountActions.load();
  const unsubscribe = target.subscribe((status, signedOutRemotely) => {
    loadSeq += 1;
    setStatus(status);
    if (signedOutRemotely.length > 0) signedOutListeners.forEach((listener) => listener(signedOutRemotely));
  }, () => {
    if (!accountsNotLaunched(useOpenChamberAccountStore.getState().status)) void accountActions.load();
  });
  const unsubscribeRuntime = subscribeRuntimeEndpointChanged(() => {
    useOpenChamberAccountStore.setState({ status: null, loadFailed: false });
    void accountActions.load();
  });
  const unsubscribePolicy = useEnterprisePolicyStore.subscribe((state, previous) => {
    if (state.enterpriseMode !== previous.enterpriseMode) void accountActions.load();
  });
  return () => {
    unsubscribe();
    unsubscribeRuntime();
    unsubscribePolicy();
  };
};

export const accountsAvailableIn = (status: AccountStatus | null): boolean => status?.available === true || (status?.available === false && status.reason === 'enterprise_mode');

export const useAccountsAvailable = () => useOpenChamberAccountStore((state) => accountsAvailableIn(state.status));
