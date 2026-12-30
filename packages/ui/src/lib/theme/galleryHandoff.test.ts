import { afterEach, beforeEach, expect, test } from 'bun:test';
import { fromBase64Url } from '@openchamber/account-core';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { createGalleryHandoff } from './galleryHandoff';

const ID = '3f2b8a52-6f0e-4c1b-9d57-0a4c2f7e9b11';
const PACKAGE = new Uint8Array([80, 75, 3, 4, 0, 255, 128, 7]);
const HANDOFF_URL = 'https://api.openchamber.dev/v1/gallery/handoff';

interface Upload {
  url: string;
  init: RequestInit;
}

const realFetch = globalThis.fetch;
const realCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
let uploads: Upload[] = [];
let policy: () => Response;
let exported: () => Response;
let answer: (init: RequestInit) => Response | Promise<Response>;

const start = (signal = new AbortController().signal) => createGalleryHandoff('my-theme', signal);

beforeEach(() => {
  switchRuntimeEndpoint({ apiBaseUrl: 'http://one.test', runtimeKey: 'one' });
  uploads = [];
  policy = () => Response.json({}, { status: 404 });
  exported = () => new Response(PACKAGE);
  answer = () => Response.json({ id: ID });
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url.startsWith('https://api.openchamber.dev')) {
      uploads.push({ url, init });
      return answer(init);
    }
    if (url.endsWith('/enterprise-policy')) return policy();
    if (url.endsWith('/api/config/themes/my-theme/package')) return exported();
    return Response.json({}, { status: 404 });
  }, realFetch);
});

afterEach(() => {
  globalThis.fetch = realFetch;
  if (realCrypto) Object.defineProperty(globalThis, 'crypto', realCrypto);
});

test('uploads only ciphertext and the link fragment decrypts it to the exported bytes', async () => {
  const handoff = await start();
  const [upload] = uploads;
  expect(uploads).toHaveLength(1);
  expect(upload?.url).toBe(HANDOFF_URL);
  expect(upload?.init.method).toBe('POST');
  expect(upload?.init.credentials).toBe('omit');
  expect([...new Headers(upload?.init.headers)]).toEqual([['content-type', 'application/octet-stream']]);

  const link = new URL(handoff.secretUrl);
  expect(link.origin + link.pathname + link.search).toBe('https://openchamber.dev/themes/');
  const [id, key = '', iv = ''] = link.hash.replace('#draft=', '').split('.');
  expect(id).toBe(ID);
  expect(fromBase64Url(key)).toHaveLength(32);
  expect(fromBase64Url(iv)).toHaveLength(12);

  const ciphertext = await new Response(upload?.init.body).arrayBuffer();
  expect(ciphertext.byteLength).toBe(PACKAGE.length + 16);
  const cryptoKey = await crypto.subtle.importKey('raw', Uint8Array.from(fromBase64Url(key)), 'AES-GCM', false, ['decrypt']);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Uint8Array.from(fromBase64Url(iv)) }, cryptoKey, ciphertext);
  expect(new Uint8Array(plain)).toEqual(PACKAGE);

  expect((await start()).secretUrl.split('.').slice(-2)).not.toEqual([key, iv]);
});

test('sends nothing in enterprise mode or while the policy cannot be read', async () => {
  policy = () => Response.json({ enterpriseMode: true, source: 'policy-file', organization: null, policyError: null });
  await expect(start()).rejects.toThrow('policy');
  policy = () => Response.json({}, { status: 500 });
  await expect(start()).rejects.toThrow('read');
  expect(uploads).toEqual([]);
});

test('sends nothing when the export fails, the server changes or encryption is missing', async () => {
  exported = () => Response.json({}, { status: 500 });
  await expect(start()).rejects.toThrow('read');
  exported = () => {
    switchRuntimeEndpoint({ apiBaseUrl: 'http://two.test', runtimeKey: 'two' });
    return new Response(PACKAGE);
  };
  await expect(start()).rejects.toThrow('connection');
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: {} });
  await expect(start()).rejects.toThrow('insecure');
  expect(uploads).toEqual([]);
});

test('names upload failures and refuses a malformed ID', async () => {
  answer = () => new Response(null, { status: 413 });
  await expect(start()).rejects.toThrow('size');
  answer = () => new Response(null, { status: 429 });
  await expect(start()).rejects.toThrow('busy');
  answer = () => Promise.reject(new TypeError('offline'));
  await expect(start()).rejects.toThrow('upload');
  answer = () => Response.json({ id: 'x#y' });
  await expect(start()).rejects.toThrow('upload');
});

test('cancelling the upload produces no link', async () => {
  const controller = new AbortController();
  answer = () => {
    controller.abort();
    return Response.json({ id: ID });
  };
  await expect(start(controller.signal)).rejects.toBeInstanceOf(DOMException);
});
