import { ClientError, OpenCode } from '@opencode/client';
import { isSupportedOpenCodeVersion, readOpenCodeInfo } from '../../web/server/lib/opencode/compatibility.js';
import { z } from 'zod';
import type { ConnectionStatus, OpenCodeManager } from './opencode';

const API_URL_WAIT_TIMEOUT_MS = 30000;
const EXTERNAL_PROBE_TIMEOUT_MS = 3000;
const openCodeVersion = z.string().regex(/^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/);
const infoSchema = z.object({ version: openCodeVersion });
const legacyInfoSchema = z.object({ version: openCodeVersion.startsWith('1.'), healthy: z.boolean() });
const notFoundSchema = z.object({ status: z.literal(404) });

export async function probeExternalOpenCode(
  baseUrl: string,
  headers: Record<string, string>,
  signal: AbortSignal,
  refreshAuth?: (signal: AbortSignal) => Promise<Record<string, string> | null>,
): Promise<string | null> {
  if (signal.aborted) return null;
  const controller = new AbortController();
  let timer = setTimeout(() => controller.abort(), EXTERNAL_PROBE_TIMEOUT_MS);
  const abort = () => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  let currentHeaders = headers;
  let refresh = refreshAuth;
  const request: typeof fetch = async (input, init) => {
    const options: RequestInit = { ...init, headers: currentHeaders, signal: controller.signal, redirect: 'error' };
    const response = await fetch(input, options);
    if (!refresh || (response.status !== 401 && response.status !== 403)) return response;
    const getNewHeaders = refresh;
    refresh = undefined;
    clearTimeout(timer);
    const newHeaders = await getNewHeaders(controller.signal);
    timer = setTimeout(() => controller.abort(), EXTERNAL_PROBE_TIMEOUT_MS);
    if (!newHeaders) return response;
    currentHeaders = newHeaders;
    await response.body?.cancel();
    return fetch(input, { ...options, headers: currentHeaders });
  };
  const client = OpenCode.make({ baseUrl, fetch: request });
  try {
    const info = infoSchema.safeParse(await client.server.info({ signal: controller.signal }));
    return info.data?.version ?? null;
  } catch (error) {
    if (error instanceof ClientError && (
      error.reason === 'UnsupportedContentType'
      || (error.reason === 'UnexpectedStatus' && notFoundSchema.safeParse(error.cause).success)
    )) {
      try {
        const legacyUrl = new URL('global/health', `${baseUrl.replace(/\/+$/, '')}/`);
        const response = await request(legacyUrl);
        if (!response.ok) {
          await response.body?.cancel();
          return null;
        }
        const legacy = legacyInfoSchema.safeParse(await response.json());
        return legacy.data?.version ?? null;
      } catch {
        return null;
      }
    }
    return null;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  }
}

type ReadyResult =
  | { ok: true; baseUrl: string; elapsedMs: number; attempts: number; version: string | null }
  | { ok: false; elapsedMs: number; attempts: number; version: null };

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/+$/, '');
}

function getCandidateBaseUrls(serverUrl: string): string[] {
  const normalized = normalizeBaseUrl(serverUrl);
  try {
    const parsed = new URL(normalized);
    const origin = parsed.origin;

    const candidates: string[] = [];
    const add = (url: string) => {
      const v = normalizeBaseUrl(url);
      if (!candidates.includes(v)) candidates.push(v);
    };

    const normalizedPath = parsed.pathname.replace(/\/+$/, '');
    add(origin);
    if (normalizedPath === '' || normalizedPath === '/') {
      add(normalized);
    }

    return candidates;
  } catch {
    return [normalized];
  }
}

export async function waitForManagedOpenCodeReadiness(
  serverUrl: string,
  timeoutMs: number,
  authHeaders: Record<string, string>,
  signal: AbortSignal,
): Promise<ReadyResult> {
  const start = Date.now();
  const candidates = getCandidateBaseUrls(serverUrl);
  let attempts = 0;

  while (Date.now() - start < timeoutMs) {
    for (const baseUrl of candidates) {
      signal.throwIfAborted();
      attempts += 1;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 3000);
      const abort = () => controller.abort();
      signal.addEventListener('abort', abort, { once: true });
      try {
        const url = new URL(`${baseUrl}/api/info`);
        const res = await fetch(url.toString(), {
          method: 'GET',
          headers: { Accept: 'application/json', ...authHeaders },
          signal: controller.signal,
        });

        const body = await readOpenCodeInfo(res);
        if (body && isSupportedOpenCodeVersion(body.version)) {
          return { ok: true, baseUrl, elapsedMs: Date.now() - start, attempts, version: body.version };
        }
      } catch {
        // ignore
      } finally {
        clearTimeout(timeout);
        signal.removeEventListener('abort', abort);
      }
    }

    await new Promise(r => setTimeout(r, 100));
  }

  return { ok: false, elapsedMs: Date.now() - start, attempts, version: null };
}

export async function waitForApiUrl(
  manager: OpenCodeManager | undefined,
  timeoutMs = API_URL_WAIT_TIMEOUT_MS,
): Promise<string | null> {
  if (!manager) {
    return null;
  }

  const readyUrl = (): string | null => {
    if (manager.getStatus() !== 'connected') {
      return null;
    }
    return manager.getApiUrl();
  };

  const initialUrl = readyUrl();
  if (initialUrl) {
    return initialUrl;
  }

  return new Promise((resolve) => {
    let settled = false;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;
    let subscription: { dispose(): void } | null = null;
    let disposeAfterSubscribe = false;

    const finish = (value: string | null) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
      if (subscription) {
        subscription.dispose();
      } else {
        disposeAfterSubscribe = true;
      }
      resolve(value);
    };

    const handleStatusChange = (status: ConnectionStatus) => {
      if (status === 'error') {
        finish(null);
        return;
      }
      const nextUrl = readyUrl();
      if (nextUrl) {
        finish(nextUrl);
      }
    };

    subscription = manager.onStatusChange(handleStatusChange);
    if (disposeAfterSubscribe) {
      subscription.dispose();
      return;
    }
    if (settled) {
      return;
    }

    timeoutId = setTimeout(() => {
      finish(manager.getApiUrl());
    }, timeoutMs);
  });
}
