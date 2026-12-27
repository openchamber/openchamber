import { z } from 'zod';
import { invokeDesktop, isDesktopShell } from '@/lib/desktop';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { getRuntimeApiBaseUrl } from '@/lib/runtime-switch';
import { normalizeHostUrl } from '@/lib/desktopHosts';
import type { RuntimeIdentity } from './sessionAuthGateState';

const STATUS_CHECK_ENDPOINT = '/auth/session';

export type IssuedClientToken = { token: string; serverId?: string };
export type LoginAnswer = { clientToken?: unknown; serverId?: unknown };

const tokenSchema = z.string().trim().min(1);
const serverIdSchema = z.string().trim().min(1).optional().catch(undefined);
const issuedSchema = z.object({ token: tokenSchema, serverId: serverIdSchema });
const loginAnswerSchema = z.object({ clientToken: tokenSchema, serverId: serverIdSchema })
  .transform(({ clientToken, serverId }) => ({ token: clientToken, serverId }));

export const readIssuedClientToken = (loginAnswer: LoginAnswer | null): IssuedClientToken | null => loginAnswerSchema.safeParse(loginAnswer).data ?? null;

export const TRUST_DEVICE_STORAGE_KEY = 'openchamber.uiAuth.trustDevice';
const LOCAL_DESKTOP_CLIENT_KIND = 'desktop-local';
const LOCAL_DESKTOP_CLIENT_DEDUPE_KEY = 'desktop-local';

const readLocalOrigin = (): string => {
  if (typeof window === 'undefined') return '';
  const injected = (window as typeof window & { __OPENCHAMBER_LOCAL_ORIGIN__?: string }).__OPENCHAMBER_LOCAL_ORIGIN__;
  return typeof injected === 'string' ? injected.trim() : '';
};

const sameOrigin = (left: string, right: string): boolean => {
  const normalizedLeft = normalizeHostUrl(left);
  const normalizedRight = normalizeHostUrl(right);
  if (!normalizedLeft || !normalizedRight) return false;
  try {
    return new URL(normalizedLeft).origin === new URL(normalizedRight).origin;
  } catch {
    return false;
  }
};

export const shouldIssueDesktopClientToken = (): boolean => {
  return isDesktopShell();
};

const isLoopbackHostname = (hostname: string): boolean => {
  const clean = hostname.replace(/^\[|\]$/g, '');
  return clean === 'localhost' || clean === '127.0.0.1' || clean === '::1';
};

const isLocalDesktopRuntime = (): boolean => {
  if (!isDesktopShell()) return false;
  const localOrigin = readLocalOrigin();
  if (!localOrigin) return false;
  const apiBaseUrl = getRuntimeApiBaseUrl();
  const effectiveTarget = apiBaseUrl || (typeof window !== 'undefined' ? window.location.origin : '');
  if (sameOrigin(localOrigin, effectiveTarget)) return true;
  try {
    const normalized = normalizeHostUrl(effectiveTarget);
    return Boolean(normalized && isLoopbackHostname(new URL(normalized).hostname));
  } catch {
    return false;
  }
};

type DesktopClientAuthMetadata = {
  clientKind?: string;
  dedupeKey?: string;
};

export const desktopClientAuthMetadata = (): DesktopClientAuthMetadata => {
  if (!isLocalDesktopRuntime()) return {};
  return {
    clientKind: LOCAL_DESKTOP_CLIENT_KIND,
    dedupeKey: LOCAL_DESKTOP_CLIENT_DEDUPE_KEY,
  };
};

export const fetchSessionStatus = async (): Promise<Response> => {
  const response = await runtimeFetch(STATUS_CHECK_ENDPOINT, {
    method: 'GET',
    credentials: 'include',
    headers: {
      Accept: 'application/json',
    },
  });
  return response;
};

export const readStoredTrustDevice = (): boolean => {
  if (typeof window === 'undefined') {
    return false;
  }
  return window.localStorage.getItem(TRUST_DEVICE_STORAGE_KEY) === 'true';
};

export const submitPassword = async (password: string, trustDevice: boolean): Promise<Response> => {
  const issueClientToken = shouldIssueDesktopClientToken();
  const response = await runtimeFetch(STATUS_CHECK_ENDPOINT, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      password,
      trustDevice,
      issueClientToken,
      clientLabel: 'OpenChamber Desktop',
      ...desktopClientAuthMetadata(),
    }),
  });
  return response;
};

export const issueDesktopClientToken = async (): Promise<IssuedClientToken | null> => {
  if (!isDesktopShell()) {
    return null;
  }

  const response = await runtimeFetch('/api/client-auth/clients', {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ label: 'OpenChamber Desktop', ...desktopClientAuthMetadata() }),
  }).catch(() => null);
  if (!response?.ok) {
    return null;
  }

  return issuedSchema.safeParse(await response.json().catch(() => null)).data ?? null;
};

export const shouldUseDesktopShellPasswordLogin = (): boolean => {
  return isDesktopShell() && !isLocalDesktopRuntime();
};

type DesktopPasswordLoginResult = {
  token: string;
  serverId?: string;
  status?: number;
};

export const issueDesktopClientTokenViaShell = async (
  password: string,
  trustDevice: boolean,
  runtime: RuntimeIdentity,
  requestHeaders: Record<string, string>,
): Promise<DesktopPasswordLoginResult | null> => {
  if (!isDesktopShell() || typeof window === 'undefined') {
    return null;
  }
  const response = await invokeDesktop('desktop_remote_password_login', {
    url: runtime.apiBaseUrl,
    password,
    trustDevice,
    requestHeaders,
  }).catch(() => null);
  if (!response || typeof response !== 'object') {
    return null;
  }
  const status = (response as { status?: unknown }).status;
  const result: DesktopPasswordLoginResult = issuedSchema.safeParse(response).data ?? { token: '' };
  if (typeof status === 'number') result.status = status;
  return result;
};
