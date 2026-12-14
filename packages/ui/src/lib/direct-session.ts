import { z } from 'zod';

import { invokeDesktop, getDesktopBridge } from '@/lib/desktop';
import { getRuntimeApiBaseUrl, getRuntimeKey } from '@/lib/runtime-switch';
import { reportDirectProxyExpiry } from '@/lib/direct-proxy-expiry';

const startResultSchema = z.object({
  active: z.boolean().optional(),
  requestId: z.string().optional(),
  status: z.number().optional(),
  statusText: z.string().optional(),
  headers: z.array(z.tuple([z.string(), z.string()])).optional(),
  hostId: z.string().optional(),
  proxySessionRequired: z.boolean().optional(),
  error: z.string().optional(),
  message: z.string().optional(),
});

const readResultSchema = z.object({
  done: z.boolean().optional(),
  chunk: z.union([z.instanceof(Uint8Array), z.instanceof(ArrayBuffer), z.array(z.number())]).optional(),
});

const statusResultSchema = z.object({ directSession: z.boolean().optional() });

type NormalizedBody = {
  body: string | ArrayBuffer | null;
  bodyKind: 'none' | 'text' | 'bytes';
  contentType?: string;
};

let cachedRuntimeKey = '';
const statusCache = new Map<string, Promise<boolean>>();

export const runtimeBaseUrl = (): string => {
  const parsed = z.string().safeParse(getRuntimeApiBaseUrl());
  if (!parsed.success || !/^https?:\/\//i.test(parsed.data)) return '';
  return parsed.data;
};

const asHttpUrl = (raw: string): URL | null => {
  try {
    const url = new URL(raw);
    if (url.protocol === 'wss:') url.protocol = 'https:';
    else if (url.protocol === 'ws:') url.protocol = 'http:';
    return url;
  } catch {
    return null;
  }
};

export const urlBelongsToRuntime = (raw: string, base: string): boolean => {
  const target = asHttpUrl(raw);
  const runtime = asHttpUrl(base);
  if (!target || !runtime) return false;
  if (target.origin !== runtime.origin) return false;
  const prefix = runtime.pathname.replace(/\/+$/, '');
  return prefix === '' || target.pathname === prefix || target.pathname.startsWith(`${prefix}/`);
};

const directSessionStatus = (url: string): Promise<boolean> => {
  const runtimeKey = getRuntimeKey();
  if (runtimeKey !== cachedRuntimeKey) {
    cachedRuntimeKey = runtimeKey;
    statusCache.clear();
  }
  const base = runtimeBaseUrl();
  const key = `${runtimeKey}\n${base}`;
  const cached = statusCache.get(key);
  if (cached) return cached;
  const pending = invokeDesktop('desktop_direct_session_status', { url })
    .then((result) => statusResultSchema.safeParse(result).data?.directSession === true)
    .catch(() => false);
  statusCache.set(key, pending);
  return pending;
};

const readRequestBody = async (input: string | URL | Request, init: RequestInit): Promise<NormalizedBody> => {
  if (init.body != null) return normalizeBody(init.body);
  if (!(input instanceof Request) || input.body == null) return { body: null, bodyKind: 'none' };
  if (input.bodyUsed) throw new Error('direct-session request body was already consumed');
  return { body: await input.clone().arrayBuffer(), bodyKind: 'bytes' };
};

const normalizeBody = async (body: BodyInit): Promise<NormalizedBody> => {
  const text = z.string().safeParse(body);
  if (text.success) return { body: text.data, bodyKind: 'text' };
  if (body instanceof URLSearchParams) return { body: body.toString(), bodyKind: 'text' };
  if (body instanceof ArrayBuffer) return { body, bodyKind: 'bytes' };
  if (ArrayBuffer.isView(body)) {
    const copied = new Uint8Array(body.buffer, body.byteOffset, body.byteLength).slice();
    // SAFETY: slice() returns a Uint8Array backed by its own ArrayBuffer.
    return { body: copied.buffer as ArrayBuffer, bodyKind: 'bytes' };
  }
  if (body instanceof FormData) {
    const encoded = new Response(body);
    return {
      body: await encoded.arrayBuffer(),
      bodyKind: 'bytes',
      contentType: encoded.headers.get('content-type') || undefined,
    };
  }
  if (body instanceof Blob) {
    return { body: await body.arrayBuffer(), bodyKind: 'bytes', contentType: body.type || undefined };
  }
  const encoded = new Response(body);
  return {
    body: await encoded.arrayBuffer(),
    bodyKind: 'bytes',
    contentType: encoded.headers.get('content-type') || undefined,
  };
};

const mergedHeaders = (input: string | URL | Request, init: RequestInit): Headers => {
  const headers = new Headers();
  if (input instanceof Request) {
    input.headers.forEach((value, key) => headers.set(key, value));
  }
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return headers;
};

const abortError = (): DOMException => new DOMException('Aborted', 'AbortError');

const nullBodyStatus = (status: number): boolean => status === 204 || status === 205 || status === 304;

export const tryDirectSessionFetch = async (
  url: string,
  { input, init }: { input: string | URL | Request; init: RequestInit },
): Promise<Response | null> => {
  if (!getDesktopBridge()?.invoke) return null;
  const base = runtimeBaseUrl();
  if (!base || !urlBelongsToRuntime(url, base)) return null;
  if (!await directSessionStatus(url)) return null;
  if (init.signal?.aborted) throw abortError();

  const method = String(init.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const headers = mergedHeaders(input, init);
  const normalized = await readRequestBody(input, init);
  if (normalized.contentType && !headers.has('content-type')) headers.set('content-type', normalized.contentType);

  const started = startResultSchema.parse(await invokeDesktop('desktop_direct_fetch_start', {
    url,
    method,
    headers: [...headers.entries()],
    body: normalized.body,
    bodyKind: normalized.bodyKind,
  }) ?? {});
  if (started.active !== true) return null;
  if (started.error) {
    if (started.proxySessionRequired === true) reportDirectProxyExpiry(started.hostId ?? '');
    const detail = started.message ? ` (${started.message})` : '';
    throw new Error(`direct-session:${started.error}${detail}`);
  }
  const requestId = started.requestId;
  if (!requestId) throw new Error('direct-session:missing-request-id');
  const status = started.status ?? 502;

  if (init.signal?.aborted) {
    void invokeDesktop('desktop_direct_fetch_cancel', { requestId });
    throw abortError();
  }
  init.signal?.addEventListener('abort', () => {
    void invokeDesktop('desktop_direct_fetch_cancel', { requestId });
  }, { once: true });

  const headersForResponse = new Headers();
  for (const [name, value] of started.headers ?? []) headersForResponse.append(name, value);

  if (nullBodyStatus(status)) {
    void invokeDesktop('desktop_direct_fetch_cancel', { requestId });
    return new Response(null, { status, statusText: started.statusText ?? '', headers: headersForResponse });
  }

  let finished = false;
  const stream = new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const result = readResultSchema.parse(
          await invokeDesktop('desktop_direct_fetch_read', { requestId }) ?? {},
        );
        if (finished) return;
        if (result.done) {
          finished = true;
          controller.close();
          return;
        }
        const chunk = result.chunk;
        if (chunk instanceof Uint8Array) controller.enqueue(chunk);
        else if (chunk instanceof ArrayBuffer) controller.enqueue(new Uint8Array(chunk));
        else if (Array.isArray(chunk)) controller.enqueue(new Uint8Array(chunk));
        else controller.enqueue(new Uint8Array());
      } catch (error) {
        finished = true;
        controller.error(error);
      }
    },
    cancel() {
      finished = true;
      void invokeDesktop('desktop_direct_fetch_cancel', { requestId });
    },
  });

  return new Response(stream, { status, statusText: started.statusText ?? '', headers: headersForResponse });
};
