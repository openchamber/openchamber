import { create } from 'zustand';

import { AccountActionError, type AccountBackend, type AccountRequestError } from '@/lib/account/backend';
import { createPhoneAccountBackend } from '@/lib/account/phoneAccount';
import { createServerAccountBackend } from '@/lib/account/serverAccount';
import type { AccountStatus } from '@/lib/account/status';
import { isVSCodeRuntime } from '@/lib/desktop';
import { isCapacitorApp } from '@/lib/platform';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { readEnterpriseModeNow, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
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
      enterprise: { known: () => useEnterprisePolicyStore.getState().enterpriseMode, confirm: readEnterpriseModeNow },
    });
  } else backend = createServerAccountBackend();
  return backend;
};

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
};

export const connectAccountStore = (onSignedOutRemotely: (emails: string[]) => void): (() => void) => {
  const target = getBackend();
  if (!target) return () => undefined;
  void accountActions.load();
  const unsubscribe = target.subscribe((status, signedOutRemotely) => {
    loadSeq += 1;
    setStatus(status);
    if (signedOutRemotely.length > 0) onSignedOutRemotely(signedOutRemotely);
  }, () => void accountActions.load());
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

export const useAccountsAvailable = () => useOpenChamberAccountStore((state) => state.status?.available === true);
