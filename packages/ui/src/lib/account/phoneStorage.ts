import { KeysActionError } from '@openchamber/account-core';

import { readEnterpriseModeNow } from '@/stores/useEnterprisePolicyStore';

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

/** Account storage on the phone itself: the phone is a key holder that approves devices and restores from the kit, and syncs no files. */
export const createPhoneStorageBackend = (): AccountStorageBackend => {
  const refreshCredentials = async () => refreshPhoneCredentials((await readEnterpriseModeNow()) === false);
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
    startEnrolment: (accountId) => guarded(async () => (await phoneKeysRuntime().startEnrolment(accountId)) ?? accounts()),
    cancelEnrolment: (accountId) => guarded(async () => {
      await phoneKeysRuntime().cancelEnrolment(accountId);
      return accounts();
    }),
    approve: (accountId, enrolmentId, code) => guarded(() => phoneKeysRuntime().approveEnrolment(accountId, enrolmentId, code)),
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
    subscribe: (handlers) => subscribePhoneKeys((event) => {
      const parsed = accountKeysListSchema.safeParse(event.properties);
      if (parsed.success) handlers.keys(parsed.data.accounts);
    }),
  };
};
