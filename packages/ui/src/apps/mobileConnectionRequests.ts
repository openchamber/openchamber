import { isCapacitorApp } from '@/lib/platform';
import { addRuntimeProxyHeaders, fetchBypassingRuntimeBridge } from '@/lib/runtime-fetch';
import { askSavedServerId, provideServerIdentityFetch } from '@/lib/runtime-server-identity';

import { recordMobileConnectDebug } from './mobileConnectionDebug';
import { logDetail } from './mobileSecureStorage';

export const MOBILE_CONNECT_TIMEOUT_MS = 8000;
const MOBILE_NATIVE_HTTP_TIMEOUT_MS = 2500;
export const RELAY_CONNECT_TIMEOUT_MS = 15_000;

type MobileFetchResponse = {
  ok: boolean;
  status: number;
  source: 'native-http' | 'browser-fetch';
  json: () => Promise<unknown>;
};

export const normalizeConnectionUrl = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  const url = new URL(withScheme);
  url.hash = '';
  url.search = '';
  url.pathname = url.pathname.replace(/\/+$/, '');
  return url.toString().replace(/\/+$/, '');
};

export const logMobileConnectEvent = (step: string, detail: Record<string, unknown> = {}): void => {
  const serialized = logDetail(detail);
  console.info('[mobile-connect]', step, serialized);
  recordMobileConnectDebug(step, serialized);
};

const parseMaybeJson = (value: unknown): unknown => {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
};

const getJsonRequestData = (body: BodyInit | null | undefined): unknown => {
  if (typeof body !== 'string') return body ?? undefined;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    return body;
  }
};

const nativeHttpRequest = async (url: string, init?: RequestInit, identity = false): Promise<MobileFetchResponse | null> => {
  if (!isCapacitorApp()) return null;
  try {
    const { CapacitorCookies, CapacitorHttp } = await import('@capacitor/core');
    // external: https://capacitorjs.com/docs/apis/http Native requests ignore `credentials` and send the host's stored cookies.
    if (init?.credentials === 'omit') {
      await CapacitorCookies.clearCookies({ url }).catch(() => logMobileConnectEvent('native-http:cookies-kept', { url }));
    }
    // The identity check decides itself when saved headers may go out.
    const headers = new Headers(init?.headers);
    const requestHeaders = identity ? headers : addRuntimeProxyHeaders(url, headers);
    const response = await CapacitorHttp.request({
      url,
      method: init?.method || 'GET',
      headers: Object.fromEntries(requestHeaders.entries()),
      data: getJsonRequestData(init?.body),
      disableRedirects: init?.redirect === 'error' || init?.redirect === 'manual',
    });
    return {
      ok: response.status >= 200 && response.status < 300,
      status: response.status,
      source: 'native-http',
      json: async () => parseMaybeJson(response.data),
    };
  } catch (error) {
    logMobileConnectEvent('native-http:failed', { url, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
};

const browserFetchRequest = async (url: string, init?: RequestInit): Promise<MobileFetchResponse | null> => {
  const response = await fetchBypassingRuntimeBridge(url, init).catch((error) => {
    logMobileConnectEvent('browser-fetch:failed', { url, error: error instanceof Error ? error.message : String(error) });
    return null;
  });
  if (!response) return null;
  return { ok: response.ok, status: response.status, source: 'browser-fetch', json: () => response.json() };
};

export const raceWithTimeout = async <T,>(timeoutMs: number, operation: Promise<T | null>, onTimeout?: () => void): Promise<T | null> => {
  let timeoutId: number | undefined;
  const timeout = new Promise<null>((resolve) => {
    timeoutId = window.setTimeout(() => {
      onTimeout?.();
      resolve(null);
    }, timeoutMs);
  });
  try {
    return await Promise.race([operation, timeout]);
  } catch {
    return null;
  } finally {
    if (timeoutId !== undefined) window.clearTimeout(timeoutId);
  }
};

export const requestWithTimeout = async (
  url: string,
  init?: RequestInit,
  options?: { totalTimeoutMs?: number },
): Promise<MobileFetchResponse | null> => {
  const total = options?.totalTimeoutMs ?? MOBILE_CONNECT_TIMEOUT_MS;
  const startedAt = Date.now();
  const native = await raceWithTimeout(
    Math.min(MOBILE_NATIVE_HTTP_TIMEOUT_MS, total),
    nativeHttpRequest(url, init),
  );
  if (native) return native;

  const controller = new AbortController();
  const remainingMs = Math.max(500, total - (Date.now() - startedAt));
  return raceWithTimeout(
    remainingMs,
    browserFetchRequest(url, { ...init, signal: controller.signal }),
    () => controller.abort(),
  );
};

const readHealthServerId = async (response: MobileFetchResponse): Promise<string | undefined> => {
  const payload = await response.json().catch(() => null);
  const reported = payload && typeof payload === 'object' ? (payload as Record<string, unknown>).serverId : null;
  return typeof reported === 'string' && reported ? reported : undefined;
};

const BODILESS_STATUSES = new Set([204, 205, 304]);

const fetchIdentityHealth = async (url: string, init: RequestInit): Promise<Response> => {
  const native = await raceWithTimeout(MOBILE_NATIVE_HTTP_TIMEOUT_MS, nativeHttpRequest(url, init, true));
  if (init.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  if (!native) return fetchBypassingRuntimeBridge(url, init);
  return new Response(BODILESS_STATUSES.has(native.status) ? null : JSON.stringify(await native.json()), { status: native.status });
};
provideServerIdentityFetch(fetchIdentityHealth);

type DirectHealth = { ok: boolean; status: number | null; serverId?: string };

export const askDirectHealth = async (
  url: string,
  gatewayHeaders: Record<string, string>,
  loginAtStake: boolean,
  options?: { totalTimeoutMs: number },
): Promise<DirectHealth> => {
  if (!loginAtStake) {
    const response = await requestWithTimeout(`${url}/health`, { method: 'GET', credentials: 'omit', cache: 'no-store' }, options);
    if (!response?.ok) return { ok: false, status: response?.status ?? null };
    return { ok: true, status: response.status, serverId: await readHealthServerId(response) };
  }
  const timeoutMs = options?.totalTimeoutMs ?? MOBILE_CONNECT_TIMEOUT_MS;
  const answer = await raceWithTimeout(timeoutMs, askSavedServerId(url, gatewayHeaders, timeoutMs));
  switch (answer?.kind) {
    case 'named': return { ok: true, status: 200, serverId: answer.serverId };
    case 'unnamed': return { ok: answer.status >= 200 && answer.status < 300, status: answer.status };
    case 'refused': return { ok: false, status: answer.status };
    default: return { ok: false, status: null };
  }
};
