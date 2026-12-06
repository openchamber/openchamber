import { afterAll, describe, expect, test } from 'bun:test';
import { ecdsaVerify, utf8 } from '@openchamber/account-core';

const cryptoKeyGlobal = Object.getOwnPropertyDescriptor(globalThis, 'CryptoKey');
Reflect.deleteProperty(globalThis, 'CryptoKey');
const loadedWithoutWebCrypto = await import('./browserKeys').then(() => true, () => false);
const supportedWithoutWebCrypto = loadedWithoutWebCrypto && (await import('./browserKeys')).browserKeysSupported();
if (cryptoKeyGlobal) Object.defineProperty(globalThis, 'CryptoKey', cryptoKeyGlobal);

type Handler = (() => void) | null;
type FakeOpenRequest = { result: unknown; onsuccess: Handler; onupgradeneeded: Handler; onerror: Handler; onblocked: Handler };
type FakeTransaction = { oncomplete: Handler; onerror: Handler; onabort: Handler };

const blockedStorage = {
  open: () => {
    const request: FakeOpenRequest = {
      result: null, onsuccess: null, onupgradeneeded: null, onerror: null, onblocked: null,
    };
    const transaction = (mode: IDBTransactionMode) => {
      const pending: FakeTransaction = { oncomplete: null, onerror: null, onabort: null };
      const answer = { result: undefined };
      queueMicrotask(() => (mode === 'readwrite' ? pending.onabort?.() : pending.oncomplete?.()));
      return Object.assign(pending, { objectStore: () => ({ get: () => answer, getAll: () => ({ result: [] }), put: () => answer, delete: () => answer }) });
    };
    request.result = { transaction: (_store: string, mode: IDBTransactionMode) => transaction(mode) };
    queueMicrotask(() => request.onsuccess?.());
    return request;
  },
};
const installed = ['indexedDB', 'window'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'indexedDB', { configurable: true, writable: true, value: blockedStorage });
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: { location: { origin: 'http://192.168.1.5:3000' } } });

afterAll(() => {
  for (const [name, descriptor] of installed) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const { BrowserKeyStorageError, browserKeysOf, generateBrowserKeyPairs, loadBrowserKeys } = await import('./browserKeys');

describe('browser keys', () => {
  test('load on a page without WebCrypto, such as plain HTTP on the LAN, and say they cannot work there', () => {
    expect(loadedWithoutWebCrypto).toBe(true);
    expect(supportedWithoutWebCrypto).toBe(false);
  });

  test('are not handed out when the browser cannot store them', async () => {
    await expect(loadBrowserKeys('acc-1')).rejects.toBeInstanceOf(BrowserKeyStorageError);
  });

  test('keep their private halves inside the browser', async () => {
    const pairs = await generateBrowserKeyPairs();
    for (const pair of [pairs.encryption, pairs.signing]) {
      expect(pair.privateKey.extractable).toBe(false);
      await expect(crypto.subtle.exportKey('jwk', pair.privateKey)).rejects.toThrow();
    }
  });

  test('sign so that the exported public key verifies it', async () => {
    const keys = await browserKeysOf(await generateBrowserKeyPairs());
    const message = utf8('openchamber-account-v1 browser login');
    const signature = await keys.sign(message);
    expect(signature).toHaveLength(64);
    expect(keys.signPublicKey).toHaveLength(65);
    expect(await ecdsaVerify(keys.signPublicKey, signature, message)).toBe(true);
    expect(await ecdsaVerify(keys.signPublicKey, signature, utf8('another message'))).toBe(false);
  });
});
