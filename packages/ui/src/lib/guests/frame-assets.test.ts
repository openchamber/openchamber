import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { answerGuestAsset, createGuestAssetHandler, GUEST_ASSET_CHANNEL, guestAssetBridgeScript, guestAssetCancelSchema, guestAssetPath, guestAssetRequestSchema, guestAssetRoute, type GuestAssetCancel, type GuestAssetRequest, type GuestAssetResponse } from './frame-assets';

const prefix = '/api/guests/demo/';
const request = (path: string, id = 1): GuestAssetRequest => ({ channel: GUEST_ASSET_CHANNEL, type: 'request', id, path });
const cancel = (id: number): GuestAssetCancel => ({ channel: GUEST_ASSET_CHANNEL, type: 'cancel', id });
const bytes = (text: string): ArrayBuffer => new TextEncoder().encode(text).buffer;
const nextTick = async () => { await Promise.resolve(); await Promise.resolve(); };

test('the asset bridge only accepts package-relative paths and encodes route segments', () => {
  expect(guestAssetRequestSchema.safeParse(request('editor/webview.js')).success).toBe(true);
  expect(guestAssetRequestSchema.safeParse({ ...request('editor/webview.js'), id: -1 }).success).toBe(false);
  expect(guestAssetRequestSchema.safeParse({ ...request('editor/webview.js'), channel: 'openchamber.sdk' }).success).toBe(false);
  expect(guestAssetCancelSchema.safeParse(cancel(1)).success).toBe(true);
  expect(guestAssetCancelSchema.safeParse({ ...cancel(1), id: -1 }).success).toBe(false);
  expect(guestAssetPath('editor/webview.js')).toBe('editor/webview.js');
  expect(guestAssetPath('l10n/fr%20CA.json')).toBe('l10n/fr CA.json');
  for (const value of ['', '/editor/webview.js', '../webview.js', 'editor/%2e%2e/webview.js', 'editor%2fwebview.js', 'editor\\webview.js', 'editor/file.js?query', 'editor/file.js#hash', 'https://example.com/a.js']) {
    expect(guestAssetPath(value)).toBeNull();
  }
  expect(guestAssetRoute('demo', 'editor/a b.js')).toBe('/api/guests/demo/editor/a%20b.js');
});

test('asset replies preserve HTTP failures and return a transport failure only for a failed read', async () => {
  const replies: GuestAssetResponse[] = [];
  const transfers: Transferable[][] = [];
  const post = (reply: GuestAssetResponse, transfer?: Transferable[]) => { replies.push(reply); if (transfer) transfers.push(transfer); };
  await answerGuestAsset(request('../outside.js'), () => { throw new Error('must not load'); }, post, new AbortController().signal);
  await answerGuestAsset(request('missing.js', 2), async () => new Response('missing', { status: 404, headers: { 'content-type': 'text/plain' } }), post, new AbortController().signal);
  await answerGuestAsset(request('network.js', 3), async () => { throw new Error('offline'); }, post, new AbortController().signal);
  expect(replies.map(({ id, status }) => [id, status])).toEqual([[1, 404], [2, 404], [3, 0]]);
  expect(new TextDecoder().decode(replies[1].bytes ?? undefined)).toBe('missing');
  expect(replies[1].contentType).toBe('text/plain');
  expect(transfers).toEqual([[replies[1].bytes]]);
});

test('an oversized asset is cancelled and an aborted frame gets no reply', async () => {
  let cancelled = false;
  const replies: GuestAssetResponse[] = [];
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) { controller.enqueue(new Uint8Array(8 * 1024 * 1024)); },
    cancel() { cancelled = true; },
  });
  await answerGuestAsset(request('big.js'), async () => new Response(stream), (reply) => replies.push(reply), new AbortController().signal);
  expect(cancelled).toBe(true);
  expect(replies.map(({ status }) => status)).toEqual([413]);
  const abort = new AbortController();
  abort.abort();
  await answerGuestAsset(request('big.js'), async () => new Response('unused'), (reply) => replies.push(reply), abort.signal);
  expect(replies).toHaveLength(1);
});

test('the host cancels only the named asset and aborts remaining reads when the frame leaves', async () => {
  const replies: GuestAssetResponse[] = [];
  const reads = new Map<string, AbortSignal>();
  const frame = new AbortController();
  const handle = createGuestAssetHandler((path, signal) => {
    reads.set(path, signal);
    return new Promise((resolve) => signal.addEventListener('abort', () => resolve(new Response('late')), { once: true }));
  }, (reply) => replies.push(reply), frame.signal);
  handle(request('first.js', 1));
  handle(request('second.js', 2));
  handle(cancel(1));
  expect(reads.get('first.js')?.aborted).toBe(true);
  expect(reads.get('second.js')?.aborted).toBe(false);
  frame.abort();
  expect(reads.get('second.js')?.aborted).toBe(true);
  await nextTick();
  expect(replies).toEqual([]);
});

let dom: Window;
let sent: Array<GuestAssetRequest | GuestAssetCancel>;
let native: string[];
let blobs: Blob[];
const parent = { postMessage: (message: GuestAssetRequest | GuestAssetCancel) => sent.push(message) };
beforeEach(() => {
  dom = new Window({ url: 'https://extension.invalid/api/guests/demo/editor/index.html', settings: { disableJavaScriptFileLoading: true } });
  sent = [];
  native = [];
  blobs = [];
  dom.fetch = async (input) => { native.push(String(input)); return new dom.Response('native'); };
  class FrameURL extends URL {
    static createObjectURL(blob: Blob): string { blobs.push(blob); return `blob:guest-${blobs.length}`; }
    static revokeObjectURL(): void {}
  }
  new Function('window', 'document', 'parent', 'HTMLScriptElement', 'Node', 'Element', 'DocumentFragment', 'Request', 'Response', 'Blob', 'URL', 'Event', 'setTimeout', 'clearTimeout', guestAssetBridgeScript(prefix))(
    dom, dom.document, parent, dom.HTMLScriptElement, dom.Node, dom.Element, dom.DocumentFragment, Request, Response, Blob, FrameURL, dom.Event, setTimeout, clearTimeout,
  );
});

afterEach(async () => { await dom.happyDOM.close(); });

const reply = (id: number, status: number, contentType = '', value: ArrayBuffer | null = null) => {
  const event = new dom.MessageEvent('message', { data: { channel: GUEST_ASSET_CHANNEL, type: 'response', id, status, contentType, bytes: value } satisfies GuestAssetResponse });
  Object.defineProperty(event, 'source', { value: parent });
  dom.dispatchEvent(event);
};

test('a runtime-created script gets its package asset without a native fetch', async () => {
  const script = dom.document.createElement('script');
  script.src = 'webview.js';
  dom.document.body.append(script);
  expect(sent).toEqual([request('editor/webview.js', 0)]);
  expect(script.isConnected).toBe(true);
  expect(script.getAttribute('src')).toBeNull();
  reply(0, 200, 'text/javascript', bytes('window.editorLoaded = true;'));
  await nextTick();
  expect(script.getAttribute('src')).toBe('blob:guest-1');
  expect(await blobs[0].text()).toBe('window.editorLoaded = true;');
  expect(native).toEqual([]);
});

test('a missing runtime script reports an error and external fetches stay native', async () => {
  const script = dom.document.createElement('script');
  let failed = false;
  script.onerror = () => { failed = true; };
  script.setAttribute('src', 'missing.js');
  dom.document.body.appendChild(script);
  reply(0, 404);
  await nextTick();
  expect(failed).toBe(true);
  expect(script.getAttribute('src')).toBeNull();
  expect(await (await dom.fetch('https://approved.example/data')).text()).toBe('native');
  expect(await (await dom.fetch('/api/other')).text()).toBe('native');
  expect(native).toEqual(['https://approved.example/data', '/api/other']);
});

test('module scripts stay native and a disconnected classic script releases no blob', async () => {
  const module = dom.document.createElement('script');
  module.type = 'module';
  module.src = 'module.js';
  dom.document.body.append(module);
  expect(module.getAttribute('src')).toBe('module.js');
  expect(sent).toEqual([]);

  const script = dom.document.createElement('script');
  script.src = 'removed.js';
  dom.document.body.append(script);
  script.remove();
  reply(0, 200, 'text/javascript', bytes('window.removed = true;'));
  await nextTick();
  expect(blobs).toEqual([]);
});

test('a package fetch returns the bridged response, including its MIME and failures', async () => {
  const result = dom.fetch('l10n/en.json');
  expect(sent).toEqual([request('editor/l10n/en.json', 0)]);
  reply(0, 200, 'application/json', bytes('{"ready":true}'));
  const response = await result;
  expect(response.headers.get('content-type')).toBe('application/json');
  expect(await response.json()).toEqual({ ready: true });
  const missing = dom.fetch('l10n/missing.json');
  reply(1, 404);
  expect((await missing).status).toBe(404);
  const offline = dom.fetch('l10n/offline.json');
  reply(2, 0);
  await expect(offline).rejects.toThrow('Guest asset request failed');
  expect(native).toEqual([]);
});

test('a guest fetch abort reaches the host and never delivers a late response', async () => {
  const controller = new dom.AbortController();
  const read = dom.fetch('l10n/en.json', { signal: controller.signal });
  expect(sent).toEqual([request('editor/l10n/en.json', 0)]);
  controller.abort();
  expect(await read.catch((error: Error) => error.name)).toBe('AbortError');
  expect(sent).toEqual([request('editor/l10n/en.json', 0), cancel(0)]);
  reply(0, 200, 'application/json', bytes('{"late":true}'));
  const alreadyAborted = dom.fetch('l10n/en.json', { signal: controller.signal });
  expect(await alreadyAborted.catch((error: Error) => error.name)).toBe('AbortError');
  expect(sent).toHaveLength(2);
});
