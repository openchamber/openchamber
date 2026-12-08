import { KeysActionError } from '@openchamber/account-core';

import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { readEnterpriseModeNow } from '@/stores/useEnterprisePolicyStore';
import { useOpenChamberAccountStore } from '@/stores/useOpenChamberAccountStore';

import { phoneKeysRuntime, refreshPhoneCredentials, subscribePhoneKeys } from './phoneKeys';
import { accountKeysListSchema, StorageRequestError, type AccountStorageBackend, type SyncStatus } from './storage';

const PHONE_SYNC: SyncStatus = { configured: false, policy: { accountSync: false, accountSyncSecrets: false }, kinds: {}, status: null };

const asRequestError = (error: unknown): StorageRequestError => {
  if (error instanceof KeysActionError) return new StorageRequestError(error.code, error.message);
  return new StorageRequestError('failed', error instanceof Error ? error.message : '');
};

const guarded = async <T,>(task: () => Promise<T> | T): Promise<T> => {
  try {
    return await task();
  } catch (error) {
    throw asRequestError(error);
  }
};

const accounts = () => accountKeysListSchema.parse({ accounts: phoneKeysRuntime().status() });

const notOnPhone = (): Promise<never> => Promise.reject(new StorageRequestError('not-on-phone', 'Sync runs on computers; the phone holds keys only'));

export const createPhoneStorageBackend = (): AccountStorageBackend => {
  const refreshCredentials = async () => {
    const signedIn = useOpenChamberAccountStore.getState().status?.available === true;
    const allowed = signedIn && (!getRuntimeApiBaseUrl() || (await readEnterpriseModeNow()) === false);
    await refreshPhoneCredentials(allowed);
  };
  return {
    kind: 'phone',
    keys: () => guarded(async () => {
      await refreshCredentials();
      return accounts();
    }),
    refreshKeys: () => guarded(async () => {
      await refreshCredentials();
      await phoneKeysRuntime().refresh();
      return accounts();
    }),
    beginSetup: (accountId) => guarded(() => phoneKeysRuntime().beginSetup(accountId)),
    beginNewKit: notOnPhone,
    draft: (accountId) => guarded(() => {
      const draft = phoneKeysRuntime().draft(accountId);
      if (!draft) throw new StorageRequestError('no-draft', 'No recovery kit is waiting');
      return draft;
    }),
    discardDraft: (accountId) => guarded(() => {
      phoneKeysRuntime().discardDraft(accountId);
      return accounts();
    }),
    confirmDraft: (accountId, check) => guarded(async () => {
      await phoneKeysRuntime().confirmDraft(accountId, check);
      return accounts();
    }),
    startEnrolment: (accountId, code) => guarded(async () => (await phoneKeysRuntime().startEnrolment(accountId, code)) ?? accounts()),
    confirmMatchSeen: (accountId) => guarded(async () => {
      await phoneKeysRuntime().confirmMatchHere(accountId);
      return accounts();
    }),
    openInvitation: (accountId) => guarded(async () => {
      await phoneKeysRuntime().openInvitation(accountId);
      return accounts();
    }),
    closeInvitation: (accountId) => guarded(async () => {
      await phoneKeysRuntime().closeInvitation(accountId);
      return accounts();
    }),
    startMatch: (accountId, enrolmentId) => guarded(async () => {
      await phoneKeysRuntime().startMatch(accountId, enrolmentId);
      return accounts();
    }),
    confirmMatch: (accountId, enrolmentId, code) => guarded(() => phoneKeysRuntime().confirmMatch(accountId, enrolmentId, code)),
    cancelEnrolment: (accountId) => guarded(async () => {
      await phoneKeysRuntime().cancelEnrolment(accountId);
      return accounts();
    }),
    approve: (accountId, enrolmentId, code) => guarded(() => phoneKeysRuntime().approveEnrolment(accountId, enrolmentId, code)),
    checkCode: (accountId, enrolmentId, code) => guarded(() => phoneKeysRuntime().checkEnrolmentCode(accountId, enrolmentId, code)),
    deny: (accountId, enrolmentId) => guarded(async () => {
      await phoneKeysRuntime().denyEnrolment(accountId, enrolmentId);
      return accounts();
    }),
    restore: (accountId, kit) => guarded(async () => {
      await phoneKeysRuntime().restore(accountId, kit);
      return accounts();
    }),
    rejoin: (accountId) => guarded(async () => {
      await phoneKeysRuntime().rejoin(accountId);
      return accounts();
    }),
    syncStatus: async () => PHONE_SYNC,
    setKind: notOnPhone,
    chooseFirstSync: notOnPhone,
    confirmDeletes: notOnPhone,
    syncNow: notOnPhone,
    exportArchive: notOnPhone,
    setRetired: notOnPhone,
    planConflict: notOnPhone,
    resolvePlan: notOnPhone,
    subscribe: (handlers) => subscribePhoneKeys((event) => {
      const parsed = accountKeysListSchema.safeParse(event.properties);
      if (parsed.success) handlers.keys(parsed.data.accounts);
    }),
  };
};
