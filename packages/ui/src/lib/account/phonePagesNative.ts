import { accountRelayOrigin } from '@openchamber/account-core';

import { getRuntimeApiBaseUrl, getRuntimeKey, subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';
import { readConfirmedEnterpriseMode, useEnterprisePolicyStore } from '@/stores/useEnterprisePolicyStore';
import { useRoutingStore } from '@/stores/useRoutingStore';

import { readPhoneAccountCredentials } from './phoneAccount';
import { phoneAccountsOn } from './phoneAccountSwitch';
import { nativeFetch, phoneKeysRuntime, phoneSecureState, refreshPhoneCredentials, subscribePhoneKeys } from './phoneKeys';
import { createPhonePages, type PhoneDocumentStore, type PhonePages } from './phonePages';

const DATABASE = 'openchamber-account-pages';
const STORE = 'documents';

const openDatabase = () => new Promise<IDBDatabase>((resolve, reject) => {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => { request.result.createObjectStore(STORE); };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error ?? new Error('The page store could not open'));
});

let database: Promise<IDBDatabase> | null = null;

const inStore = async <Result>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest): Promise<Result> => {
  database ??= openDatabase().catch((error) => {
    database = null;
    throw error;
  });
  const transaction = (await database).transaction(STORE, mode);
  const request = work(transaction.objectStore(STORE));
  return new Promise<Result>((resolve, reject) => {
    const failed = () => reject(transaction.error ?? request.error ?? new Error('The page store request failed'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = failed;
    transaction.onerror = failed;
  });
};

const documents: PhoneDocumentStore = {
  get: async (key) => {
    const value = await inStore<unknown>('readonly', (store) => store.get(key));
    return value instanceof Uint8Array ? value : null;
  },
  put: (key, bytes) => inStore('readwrite', (store) => store.put(bytes, key)),
  remove: (key) => inStore('readwrite', (store) => store.delete(key)),
};

const enterpriseNow = () => useEnterprisePolicyStore.getState().enterpriseMode || useRoutingStore.getState().enterpriseMode;

let runtimeGeneration = 0;
subscribeRuntimeEndpointWillChange(() => { runtimeGeneration += 1; });

const runtimeNow = () => `${runtimeGeneration}\n${getRuntimeKey()}`;

const approve = async (): Promise<(() => boolean) | null> => {
  const runtime = runtimeNow();
  const server = Boolean(getRuntimeApiBaseUrl());
  if (server && (await readConfirmedEnterpriseMode()) !== false) return null;
  if (runtimeNow() !== runtime) return null;
  return () => runtimeNow() === runtime && !(server && enterpriseNow());
};

const allowed = async () => (await approve()) !== null;

let instance: PhonePages | null = null;
let readyAccounts = new Set<string>();

const syncWithKeys = async (pages: PhonePages) => {
  await refreshPhoneCredentials(await allowed());
  await pages.sync();
};

const listen = (pages: PhonePages) => {
  void import('@capacitor/app').then(({ App }) => App.addListener('appStateChange', ({ isActive }) => {
    if (isActive) void syncWithKeys(pages);
  })).catch(() => undefined);
  void import('@capacitor/push-notifications').then(({ PushNotifications }) => PushNotifications.addListener('pushNotificationReceived', (notification) => {
    if (notification.data?.kind === 'page') void syncWithKeys(pages);
  })).catch(() => undefined);
  subscribePhoneKeys((event) => {
    const ready = new Set(event.properties.accounts.filter((entry) => entry.keys === 'ready' || entry.keys === 'rotating').map((entry) => entry.accountId));
    const newlyReady = [...ready].some((accountId) => !readyAccounts.has(accountId));
    readyAccounts = ready;
    if (newlyReady) void pages.sync();
  });
};

export const phonePages = (): PhonePages => {
  if (instance) return instance;
  const created = createPhonePages({
    gate: { approve },
    credentials: readPhoneAccountCredentials,
    identity: (accountId) => phoneKeysRuntime().pageIdentity(accountId),
    relayOf: (apiUrl) => accountRelayOrigin(apiUrl),
    fetch: nativeFetch,
    secrets: phoneSecureState,
    documents,
  });
  instance = created;
  listen(created);
  void syncWithKeys(created);
  return created;
};

export const syncPhonePages = async () => {
  if (phoneAccountsOn()) await syncWithKeys(phonePages());
};

export const forgetPhonePages = (accountId: string, deviceId: string) => phonePages().forget(accountId, deviceId);
