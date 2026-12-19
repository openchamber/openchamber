import {
  ecdhSharedSecret,
  ecdsaSign,
  exportRawPublicKey,
  generateEcdhPair,
  generateEcdsaPair,
  keyId,
  toBase64Url,
  type DeviceKeys,
} from '@openchamber/account-core';
import { z } from 'zod';

import { pageWindow } from '@/lib/pageWindow';

const DATABASE = 'openchamber-account-browser-keys';
const DATABASE_VERSION = 1;
const STORE = 'keys';

export const browserKeysSupported = () => typeof globalThis.CryptoKey === 'function' && globalThis.crypto?.subtle !== undefined;

export class BrowserKeyStorageError extends Error {
  constructor() {
    super('This browser cannot keep its sign-in keys');
    this.name = 'BrowserKeyStorageError';
  }
}

const cryptoKey = z.custom<CryptoKey>((value) => browserKeysSupported() && value instanceof CryptoKey);
const pairSchema = z.object({ privateKey: cryptoKey, publicKey: cryptoKey });
const recordSchema = z.object({ id: z.string(), origin: z.string(), accountId: z.string(), keyId: z.string(), encryption: pairSchema, signing: pairSchema });

type KeyPairs = { encryption: CryptoKeyPair; signing: CryptoKeyPair };
type BrowserKeyRecord = z.infer<typeof recordSchema>;

type BrowserKeys = DeviceKeys & { keyId: string; encPub: string; signPub: string };

export const generateBrowserKeyPairs = async (): Promise<KeyPairs> => ({ encryption: await generateEcdhPair(false), signing: await generateEcdsaPair(false) });

export const browserKeysOf = async (pairs: KeyPairs): Promise<BrowserKeys> => {
  const encPublicKey = await exportRawPublicKey(pairs.encryption.publicKey);
  const signPublicKey = await exportRawPublicKey(pairs.signing.publicKey);
  return {
    encPublicKey,
    signPublicKey,
    encPub: toBase64Url(encPublicKey),
    signPub: toBase64Url(signPublicKey),
    keyId: await keyId(signPublicKey),
    deriveSharedSecret: (peer) => ecdhSharedSecret(pairs.encryption.privateKey, peer),
    sign: (message) => ecdsaSign(pairs.signing.privateKey, message),
  };
};

let databasePromise: Promise<IDBDatabase | null> | null = null;

const openDatabase = (): Promise<IDBDatabase | null> => {
  databasePromise ??= new Promise<IDBDatabase | null>((resolve) => {
    const factory = globalThis.indexedDB;
    if (!factory) {
      resolve(null);
      return;
    }
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(DATABASE, DATABASE_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
  return databasePromise;
};

const run = async <T>(mode: IDBTransactionMode, work: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | null> => {
  const database = await openDatabase();
  if (!database) return null;
  return new Promise((resolve) => {
    try {
      const transaction = database.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => resolve(null);
      transaction.onabort = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
};

const currentOrigin = () => pageWindow().location.origin;

const recordId = (accountId: string) => `${currentOrigin()}\n${accountId}`;

const originRecords = async (): Promise<BrowserKeyRecord[]> => {
  const all = await run('readonly', (store) => store.getAll());
  return z.array(recordSchema).catch([]).parse(all ?? []).filter((record) => record.origin === currentOrigin());
};

export const browserKeyIds = async (): Promise<string[]> => (await originRecords()).map((record) => record.keyId);

const loaded = new Map<string, Promise<BrowserKeys>>();

const readOrCreate = async (accountId: string): Promise<BrowserKeys> => {
  const stored = recordSchema.safeParse(await run('readonly', (store) => store.get(recordId(accountId))));
  if (stored.success) return browserKeysOf(stored.data);
  const pairs = await generateBrowserKeyPairs();
  const keys = await browserKeysOf(pairs);
  const written = await run('readwrite', (store) => store.put({ id: recordId(accountId), origin: currentOrigin(), accountId, keyId: keys.keyId, ...pairs }));
  if (written === null) throw new BrowserKeyStorageError();
  return keys;
};

export const loadBrowserKeys = (accountId: string): Promise<BrowserKeys> => {
  const id = recordId(accountId);
  const existing = loaded.get(id);
  if (existing) return existing;
  const loading = readOrCreate(accountId);
  loaded.set(id, loading);
  loading.catch(() => loaded.delete(id));
  return loading;
};

export const forgetBrowserKeys = async (accountId: string | null) => {
  const ids = accountId ? [recordId(accountId)] : (await originRecords()).map((record) => record.id);
  if (!accountId) loaded.clear();
  for (const id of ids) {
    loaded.delete(id);
    await run('readwrite', (store) => store.delete(id));
  }
};
