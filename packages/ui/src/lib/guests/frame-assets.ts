import { z } from 'zod';

export const GUEST_ASSET_CHANNEL = 'openchamber.guest-assets';

const MAX_GUEST_ASSET_BYTES = 16 * 1024 * 1024;
const GUEST_ASSET_TIMEOUT_MS = 60_000;

export const guestAssetRequestSchema = z.object({
  channel: z.literal(GUEST_ASSET_CHANNEL),
  type: z.literal('request'),
  id: z.number().int().nonnegative().safe(),
  path: z.string(),
});
export const guestAssetCancelSchema = z.object({
  channel: z.literal(GUEST_ASSET_CHANNEL),
  type: z.literal('cancel'),
  id: z.number().int().nonnegative().safe(),
});
export const guestAssetControlSchema = z.union([guestAssetRequestSchema, guestAssetCancelSchema]);

export type GuestAssetRequest = z.infer<typeof guestAssetRequestSchema>;
export type GuestAssetCancel = z.infer<typeof guestAssetCancelSchema>;
export type GuestAssetResponse = { channel: typeof GUEST_ASSET_CHANNEL; type: 'response'; id: number; status: number; contentType: string; bytes: ArrayBuffer | null };

export const guestAssetPath = (value: string): string | null => {
  if (!value || value.length > 500) return null;
  const segments: string[] = [];
  for (const part of value.split('/')) {
    let segment: string;
    try { segment = decodeURIComponent(part); } catch { return null; }
    if (!segment || segment === '.' || segment === '..' || /[/\\:?#]/.test(segment)
      || [...segment].some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return null;
    segments.push(segment);
  }
  return segments.join('/');
};

export const guestAssetRoute = (guestId: string, path: string): string => (
  `/api/guests/${encodeURIComponent(guestId)}/${path.split('/').map((segment) => encodeURIComponent(segment)).join('/')}`
);

export const answerGuestAsset = async (
  request: GuestAssetRequest,
  load: (path: string, signal: AbortSignal) => Promise<Response>,
  post: (response: GuestAssetResponse, transfer?: Transferable[]) => void,
  signal: AbortSignal,
): Promise<void> => {
  const send = (status: number, contentType = '', bytes: ArrayBuffer | null = null) => {
    if (signal.aborted) return;
    post({ channel: GUEST_ASSET_CHANNEL, type: 'response', id: request.id, status, contentType, bytes }, bytes ? [bytes] : undefined);
  };
  const path = guestAssetPath(request.path);
  if (!path) { send(404); return; }
  try {
    const response = await load(path, signal);
    if (signal.aborted) return;
    const contentType = response.headers.get('content-type') ?? '';
    const reader = response.body?.getReader();
    if (!reader) { send(response.status, contentType); return; }
    let size = 0;
    const chunks: Uint8Array[] = [];
    try {
      while (true) {
        if (signal.aborted) { await reader.cancel(); return; }
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_GUEST_ASSET_BYTES) {
          await reader.cancel();
          send(413);
          return;
        }
        chunks.push(value);
      }
      const bytes = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
      send(response.status, contentType, size ? bytes.buffer : null);
    } finally {
      reader.releaseLock();
    }
  } catch {
    send(0);
  }
};

export const createGuestAssetHandler = (
  load: (path: string, signal: AbortSignal) => Promise<Response>,
  post: (response: GuestAssetResponse, transfer?: Transferable[]) => void,
  signal: AbortSignal,
): (message: GuestAssetRequest | GuestAssetCancel) => void => {
  const active = new Map<number, AbortController>();
  return (message) => {
    if (message.type === 'cancel') {
      active.get(message.id)?.abort();
      active.delete(message.id);
      return;
    }
    if (signal.aborted || active.has(message.id)) return;
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener('abort', abort, { once: true });
    active.set(message.id, controller);
    void answerGuestAsset(message, load, post, controller.signal).finally(() => {
      if (active.get(message.id) === controller) active.delete(message.id);
      signal.removeEventListener('abort', abort);
    });
  };
};

export const guestAssetBridgeScript = (prefix: string): string => `(() => {
  const channel = ${JSON.stringify(GUEST_ASSET_CHANNEL)};
  const prefix = ${JSON.stringify(prefix)};
  const origin = 'https://extension.invalid';
  const pending = new Map();
  let sequence = 0;
  const pathOf = (value) => {
    if (typeof value !== 'string' || !value) return null;
    try {
      const url = new URL(value, document.baseURI);
      return url.origin === origin && url.pathname.startsWith(prefix) ? url.pathname.slice(prefix.length) || null : null;
    } catch { return null; }
  };
  const request = (path, signal) => new Promise((resolve, reject) => {
    const aborted = () => signal?.reason ?? new DOMException('The operation was aborted.', 'AbortError');
    if (signal?.aborted) { reject(aborted()); return; }
    const id = sequence++;
    const cancel = () => parent.postMessage({ channel, type: 'cancel', id }, '*');
    const clear = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      if (!pending.delete(id)) return;
      clear();
      cancel();
      reject(aborted());
    };
    const timer = setTimeout(() => {
      if (!pending.delete(id)) return;
      clear();
      cancel();
      reject(new Error('Guest asset request timed out'));
    }, ${GUEST_ASSET_TIMEOUT_MS});
    pending.set(id, { resolve, reject, clear });
    signal?.addEventListener('abort', abort, { once: true });
    parent.postMessage({ channel, type: 'request', id, path }, '*');
  });
  window.addEventListener('message', (event) => {
    const value = event.data;
    if (event.source !== parent || value?.channel !== channel || value.type !== 'response') return;
    const waiter = pending.get(value.id);
    if (!waiter) return;
    pending.delete(value.id);
    waiter.clear();
    if (value.status === 0) waiter.reject(new Error('Guest asset request failed'));
    else waiter.resolve(value);
  });
  const nativeFetch = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (method.toUpperCase() !== 'GET' || init?.body != null || (input instanceof Request && input.body !== null)) return nativeFetch(input, init);
    const path = pathOf(input instanceof Request ? input.url : String(input));
    if (!path) return nativeFetch(input, init);
    return request(path, init?.signal ?? (input instanceof Request ? input.signal : undefined)).then((answer) => new Response(answer.bytes, {
      status: answer.status,
      headers: answer.contentType ? { 'content-type': answer.contentType } : undefined,
    }));
  };
  const src = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, 'src');
  const setSrc = (script, value) => src?.set?.call(script, value);
  const classic = (script) => {
    const type = script.type.split(';')[0].trim().toLowerCase();
    return !type || /^(?:text|application)[/](?:x-)?(?:java|ecma)script(?:1[.][0-5])?$/.test(type) || type === 'text/jscript' || type === 'text/livescript';
  };
  const handled = new WeakSet();
  const asset = (script, path) => {
    if (handled.has(script)) return;
    handled.add(script);
    script.removeAttribute('src');
    request(path).then((answer) => {
      if (!script.isConnected) return;
      if (answer.status < 200 || answer.status >= 300) {
        script.dispatchEvent(new Event('error'));
        return;
      }
      const url = URL.createObjectURL(new Blob([answer.bytes ?? new ArrayBuffer(0)], { type: answer.contentType || 'text/javascript' }));
      script.addEventListener('load', () => URL.revokeObjectURL(url), { once: true });
      script.addEventListener('error', () => URL.revokeObjectURL(url), { once: true });
      setSrc(script, url);
    }, () => script.dispatchEvent(new Event('error')));
  };
  const capture = (node) => {
    if (!(node instanceof HTMLScriptElement) || !classic(node)) return null;
    const path = pathOf(node.getAttribute('src'));
    if (!path) return null;
    node.removeAttribute('src');
    return { node, path };
  };
  const finish = (captured) => { if (captured) asset(captured.node, captured.path); };
  const append = Node.prototype.appendChild;
  Node.prototype.appendChild = function (node) {
    const captured = capture(node);
    const result = append.call(this, node);
    finish(captured);
    return result;
  };
  const insert = Node.prototype.insertBefore;
  Node.prototype.insertBefore = function (node, before) {
    const captured = capture(node);
    const result = insert.call(this, node, before);
    finish(captured);
    return result;
  };
  const replace = Node.prototype.replaceChild;
  Node.prototype.replaceChild = function (node, old) {
    const captured = capture(node);
    const result = replace.call(this, node, old);
    finish(captured);
    return result;
  };
  for (const prototype of [Element.prototype, DocumentFragment.prototype]) {
    for (const method of ['append', 'prepend']) {
      const original = prototype[method];
      prototype[method] = function (...nodes) {
        const captured = nodes.map(capture);
        const result = original.apply(this, nodes);
        captured.forEach(finish);
        return result;
      };
    }
  }
  if (src?.set) Object.defineProperty(HTMLScriptElement.prototype, 'src', {
    configurable: true, enumerable: src.enumerable,
    get: src.get,
    set(value) {
      if (this.isConnected && classic(this)) {
        const path = pathOf(String(value));
        if (path) { handled.delete(this); asset(this, path); return; }
      }
      src.set.call(this, value);
    },
  });
  const setAttribute = Element.prototype.setAttribute;
  Element.prototype.setAttribute = function (name, value) {
    if (this instanceof HTMLScriptElement && name.toLowerCase() === 'src' && this.isConnected && classic(this)) {
      const path = pathOf(String(value));
      if (path) { handled.delete(this); asset(this, path); return; }
    }
    setAttribute.call(this, name, value);
  };
})();`;
