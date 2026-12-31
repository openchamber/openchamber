import { getActiveRelayTunnel } from '@/lib/relay/runtime-tunnel';
import { confirmRuntimeServer, expectedRuntimeServer, expectRuntimeServer, isOtherRuntimeServer, isRuntimeServerConfirmed } from '@/lib/runtime-server-identity';
import { afterDelay } from '@/lib/timing/afterDelay';
import { z } from 'zod';

type RuntimeAuthCredential =
  | { type: 'bearer'; token: string }
  | null;

type RuntimeAuthCredentialProvider = () => RuntimeAuthCredential | Promise<RuntimeAuthCredential>;

type RuntimeUrlAuthFlight = {
  abort: AbortController;
  waiting: number;
  abandoned: boolean;
  promise: Promise<string>;
};

let credentialProvider: RuntimeAuthCredentialProvider = () => null;
let switchedApiBaseUrl: string | undefined;
let runtimeRelayPending: boolean | null = null;
let runtimeBearerToken = '';
let runtimeExtraHeaders: Record<string, string> = {};
let runtimeUrlAuthToken = '';
let runtimeUrlAuthTokenExpiresAt = 0;
let activeRuntimeUrlAuthFlight: RuntimeUrlAuthFlight | null = null;
let runtimeUrlAuthFlightId = 0;
let localRuntimeUrlAuthToken = '';
let localRuntimeUrlAuthTokenExpiresAt = 0;
let localRuntimeUrlAuthOrigin = '';
let localRuntimeUrlAuthRefreshPromise: Promise<string> | null = null;
let localRuntimeUrlAuthRefreshOrigin = '';
let localRuntimeUrlAuthGeneration = 0;
let runtimeAuthRequests = new AbortController();
let guestUrlAuthRequests = new AbortController();

const URL_AUTH_REFRESH_SKEW_MS = 10_000;
const URL_AUTH_MINT_TIMEOUT_MS = 8_000;
const STALE_URL_AUTH_REQUEST = 'Runtime URL auth token request is stale';
const URL_AUTH_MINT_TIMEOUT_ERROR = 'Timed out minting runtime URL auth token';

const isReservedRuntimeExtraHeaderName = (name: string): boolean => name.toLowerCase() === 'authorization';

const sanitizeRuntimeExtraHeaders = (headers: Record<string, string> | null | undefined): Record<string, string> => {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers || {})) {
    const name = key.trim();
    const headerValue = value.trim();
    if (name && headerValue && !isReservedRuntimeExtraHeaderName(name)) next[name] = headerValue;
  }
  return next;
};

const runtimeExtraHeadersEqual = (left: Record<string, string>, right: Record<string, string>): boolean => {
  const leftEntries = Object.entries(left);
  if (leftEntries.length !== Object.keys(right).length) return false;
  return leftEntries.every(([key, value]) => right[key] === value);
};

const normalizeBearerToken = (token: string | null | undefined): string => {
  if (typeof token !== 'string') return '';
  return token.trim();
};

const runtimeWindowBootstrapSchema = z.object({
  apiBaseUrl: z.string().optional(),
  clientToken: z.string().optional(),
  requestHeaders: z.record(z.string(), z.string()).optional(),
  relayHostId: z.string().optional(),
  serverId: z.string().optional(),
});

type RuntimeWindowBootstrap = z.infer<typeof runtimeWindowBootstrapSchema>;

const runtimeWindowGlobalsSchema = z.object({
  __OPENCHAMBER_WINDOW_RUNTIME__: runtimeWindowBootstrapSchema.optional(),
  __OPENCHAMBER_READ_RUNTIME_CONFIG__: z.function({ input: [], output: runtimeWindowBootstrapSchema.nullable().optional() }).optional(),
  __OPENCHAMBER_RELAY_HOST_ID__: z.string().optional(),
  __OPENCHAMBER_API_BASE_URL__: z.string().optional(),
  __OPENCHAMBER_CLIENT_TOKEN__: z.string().optional(),
  __OPENCHAMBER_RUNTIME_HEADERS__: z.record(z.string(), z.string()).optional(),
});

const liveWindowRuntimeCache = new WeakMap<Window, RuntimeWindowBootstrap | null>();

const readLiveWindowRuntime = (
  win: Window,
  reader?: () => RuntimeWindowBootstrap | null | undefined,
): RuntimeWindowBootstrap | null => {
  if (!reader) return null;
  if (liveWindowRuntimeCache.has(win)) return liveWindowRuntimeCache.get(win) ?? null;
  let resolved: RuntimeWindowBootstrap | null = null;
  try {
    const parsed = runtimeWindowBootstrapSchema.safeParse(reader());
    if (parsed.success) resolved = parsed.data;
  } catch {
    resolved = null;
  }
  liveWindowRuntimeCache.set(win, resolved);
  return resolved;
};

const readInjectedRuntimeSnapshot = () => {
  if (!globalThis.window) return null;
  const parsed = runtimeWindowGlobalsSchema.safeParse(globalThis.window);
  if (!parsed.success) return null;
  const data = parsed.data;
  const bootstrap = data.__OPENCHAMBER_WINDOW_RUNTIME__
    ?? readLiveWindowRuntime(globalThis.window, data.__OPENCHAMBER_READ_RUNTIME_CONFIG__);
  if (bootstrap) {
    const relayHostId = bootstrap.relayHostId?.trim() || '';
    return {
      relayHostId,
      apiBaseUrl: relayHostId ? '' : (bootstrap.apiBaseUrl?.trim() || ''),
      clientToken: relayHostId ? '' : normalizeBearerToken(bootstrap.clientToken),
      requestHeaders: relayHostId ? {} : sanitizeRuntimeExtraHeaders(bootstrap.requestHeaders),
      serverId: relayHostId ? '' : (bootstrap.serverId?.trim() || ''),
    };
  }
  const relayHostId = data.__OPENCHAMBER_RELAY_HOST_ID__?.trim() || '';
  return {
    relayHostId,
    apiBaseUrl: relayHostId ? '' : (data.__OPENCHAMBER_API_BASE_URL__?.trim() || ''),
    clientToken: relayHostId ? '' : normalizeBearerToken(data.__OPENCHAMBER_CLIENT_TOKEN__),
    requestHeaders: relayHostId ? {} : sanitizeRuntimeExtraHeaders(data.__OPENCHAMBER_RUNTIME_HEADERS__),
    serverId: '',
  };
};

export const readInjectedRuntimeApiBaseUrl = (): string => readInjectedRuntimeSnapshot()?.apiBaseUrl ?? '';

const readInjectedBearerToken = (): string => readInjectedRuntimeSnapshot()?.clientToken ?? '';

const readInjectedExtraHeaders = (): Record<string, string> => readInjectedRuntimeSnapshot()?.requestHeaders ?? {};

const expectInjectedServer = (): void => {
  if (switchedApiBaseUrl !== undefined) return;
  const injected = readInjectedRuntimeSnapshot();
  const serverId = injected?.serverId ?? '';
  if ((expectedRuntimeServer()?.serverId ?? '') !== serverId) expectRuntimeServer(injected?.apiBaseUrl ?? '', serverId, injected?.requestHeaders);
};

const mayCarryLogin = (): true | Promise<boolean> => {
  if (getActiveRelayTunnel()) return true;
  expectInjectedServer();
  return expectedRuntimeServer() ? confirmRuntimeServer() : true;
};

const isLoginWithheld = (): boolean => isOtherRuntimeServer() && !getActiveRelayTunnel();

export const isRuntimeRelayPending = (): boolean => {
  if (getActiveRelayTunnel()) return false;
  if (runtimeRelayPending !== null) return runtimeRelayPending;
  return Boolean(readInjectedRuntimeSnapshot()?.relayHostId);
};

const buildAuthUrl = (base: string, path: string): string => {
  if (!base) return path;
  try {
    return new URL(`${base.replace(/\/+$/, '')}${path}`).toString();
  } catch {
    return path;
  }
};

const normalizeOrigin = (value: string): string => {
  try {
    return new URL(value).origin;
  } catch {
    return '';
  }
};

const clearLocalRuntimeUrlAuthToken = (): void => {
  localRuntimeUrlAuthToken = '';
  localRuntimeUrlAuthTokenExpiresAt = 0;
  localRuntimeUrlAuthOrigin = '';
  localRuntimeUrlAuthRefreshPromise = null;
  localRuntimeUrlAuthRefreshOrigin = '';
  localRuntimeUrlAuthGeneration += 1;
};

export const clearRuntimeUrlAuthToken = (): void => {
  runtimeUrlAuthToken = '';
  runtimeUrlAuthTokenExpiresAt = 0;
  clearLocalRuntimeUrlAuthToken();
};

const resetRuntimeAuth = (): void => {
  const previous = runtimeAuthRequests;
  runtimeAuthRequests = new AbortController();
  runtimeUrlAuthFlightId += 1;
  activeRuntimeUrlAuthFlight = null;
  clearRuntimeUrlAuthToken();
  previous.abort(new Error(STALE_URL_AUTH_REQUEST));
  scheduleUrlAuthRefresh();
};

export const setRuntimeAuthCredentialProvider = (provider: RuntimeAuthCredentialProvider): void => {
  runtimeBearerToken = '';
  credentialProvider = provider;
  resetRuntimeAuth();
};

export const clearRuntimeAuthCredentialProvider = (): void => {
  runtimeBearerToken = '';
  credentialProvider = () => null;
  resetRuntimeAuth();
};

export const setRuntimeBearerToken = (token: string | null | undefined): void => {
  const normalized = normalizeBearerToken(token);
  runtimeBearerToken = normalized;
  credentialProvider = () => normalized ? { type: 'bearer', token: normalized } : null;
  resetRuntimeAuth();
};

export const setRuntimeExtraHeaders = (headers: Record<string, string> | null | undefined): void => {
  const next = sanitizeRuntimeExtraHeaders(headers);
  if (runtimeExtraHeadersEqual(runtimeExtraHeaders, next)) return;
  runtimeExtraHeaders = next;
  resetRuntimeAuth();
};

export const setRuntimeAuthEndpoint = (options: {
  apiBaseUrl: string;
  clientToken?: string | null;
  requestHeaders?: Record<string, string> | null;
  runtimeChanged: boolean;
  relayPending?: boolean;
  serverId?: string | null;
}): void => {
  const previousGuestRequests = options.runtimeChanged ? guestUrlAuthRequests : null;
  if (previousGuestRequests) guestUrlAuthRequests = new AbortController();
  switchedApiBaseUrl = options.apiBaseUrl;
  expectRuntimeServer(options.apiBaseUrl, options.serverId, sanitizeRuntimeExtraHeaders(options.requestHeaders));
  if (options.relayPending !== undefined) {
    runtimeRelayPending = options.relayPending;
  } else if (options.apiBaseUrl.trim()) {
    runtimeRelayPending = false;
  }
  runtimeExtraHeaders = sanitizeRuntimeExtraHeaders(options.requestHeaders);
  setRuntimeBearerToken(options.clientToken);
  previousGuestRequests?.abort(new Error(STALE_URL_AUTH_REQUEST));
};

export const getRuntimeExtraHeadersSync = (): Record<string, string> => {
  if (isLoginWithheld()) return {};
  if (switchedApiBaseUrl !== undefined || Object.keys(runtimeExtraHeaders).length > 0) return runtimeExtraHeaders;
  return readInjectedExtraHeaders();
};

export const getRuntimeBearerTokenSync = (): string =>
  runtimeBearerToken || (switchedApiBaseUrl === undefined ? readInjectedBearerToken() : '');

export const setRuntimeUrlAuthToken = (token: string | null | undefined, expiresAt: number | null | undefined): void => {
  const normalized = normalizeBearerToken(token);
  if (!normalized || typeof expiresAt !== 'number' || !Number.isFinite(expiresAt)) {
    clearRuntimeUrlAuthToken();
    return;
  }
  runtimeUrlAuthToken = normalized;
  runtimeUrlAuthTokenExpiresAt = expiresAt;
};

export const setLocalRuntimeUrlAuthToken = (
  token: string | null | undefined,
  expiresAt: number | null | undefined,
  localOrigin?: string | null,
): void => {
  const normalized = normalizeBearerToken(token);
  const origin = typeof localOrigin === 'string' ? normalizeOrigin(localOrigin) : '';
  if (!normalized || typeof expiresAt !== 'number' || !Number.isFinite(expiresAt) || !origin) {
    clearLocalRuntimeUrlAuthToken();
    return;
  }
  localRuntimeUrlAuthToken = normalized;
  localRuntimeUrlAuthTokenExpiresAt = expiresAt;
  localRuntimeUrlAuthOrigin = origin;
};

const readValidRuntimeUrlAuthTokenSync = (): string => {
  if (!runtimeUrlAuthToken || runtimeUrlAuthTokenExpiresAt <= Date.now() + URL_AUTH_REFRESH_SKEW_MS) {
    clearRuntimeUrlAuthToken();
    return '';
  }
  return runtimeUrlAuthToken;
};

const readValidLocalRuntimeUrlAuthTokenSync = (localOrigin: string): string => {
  const origin = normalizeOrigin(localOrigin);
  if (!origin || localRuntimeUrlAuthOrigin !== origin) return '';
  if (!localRuntimeUrlAuthToken || localRuntimeUrlAuthTokenExpiresAt <= Date.now() + URL_AUTH_REFRESH_SKEW_MS) {
    localRuntimeUrlAuthToken = '';
    localRuntimeUrlAuthTokenExpiresAt = 0;
    localRuntimeUrlAuthOrigin = '';
    return '';
  }
  return localRuntimeUrlAuthToken;
};

export const getRuntimeUrlAuthTokenSync = (): string => {
  if (!getActiveRelayTunnel()) expectInjectedServer();
  const mayUse = getActiveRelayTunnel() || isRuntimeServerConfirmed();
  const token = mayUse ? readValidRuntimeUrlAuthTokenSync() : '';
  if (!token && (getRuntimeBearerTokenSync() || typeof window !== 'undefined')) {
    void refreshRuntimeUrlAuthToken().catch(() => {});
  }
  return token;
};

export const getLocalRuntimeUrlAuthTokenSync = (localOrigin?: string | null): string => {
  const token = localOrigin ? readValidLocalRuntimeUrlAuthTokenSync(localOrigin) : '';
  if (!token && localOrigin && typeof window !== 'undefined') {
    void refreshLocalRuntimeUrlAuthToken(localOrigin).catch(() => {});
  }
  return token;
};

const getRuntimeAuthCredential = async (): Promise<RuntimeAuthCredential> => {
  const credential = await credentialProvider();
  const token = credential?.type === 'bearer'
    ? normalizeBearerToken(credential.token)
    : getRuntimeBearerTokenSync();
  return token ? { type: 'bearer', token } : null;
};

type UrlAuthScope = `guest:${string}`;

type MintedUrlAuthToken = { token: string; expiresAt: number };

const mintedUrlAuthTokenSchema = z.object({ token: z.string(), expiresAt: z.number(), expiresIn: z.number().optional() });

const createCallerAbortError = (): DOMException => new DOMException('Aborted', 'AbortError');

const toSignalAbortError = (signal: AbortSignal, fallbackMessage: string): Error => (
  signal.reason instanceof Error ? signal.reason : new Error(fallbackMessage)
);

const awaitWithAbortSignal = <T>(
  promise: Promise<T>,
  signal: AbortSignal,
  onAbortError: () => Error,
): Promise<T> => {
  if (signal.aborted) {
    void promise.catch(() => {});
    return Promise.reject(onAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const cleanup = () => {
      signal.removeEventListener('abort', handleAbort);
    };
    const handleAbort = () => {
      cleanup();
      void promise.catch(() => {});
      reject(onAbortError());
    };
    signal.addEventListener('abort', handleAbort, { once: true });
    promise.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
};

const createMintDeadlineController = (parentSignals: readonly AbortSignal[], timeoutMs: number) => {
  const controller = new AbortController();
  let timedOut = false;
  let abortedParent: AbortSignal | null = null;
  let cancelTimer: (() => void) | null = null;
  const listeners: Array<{ signal: AbortSignal; handler: () => void }> = [];

  const abortFromParent = (sourceSignal: AbortSignal) => {
    if (controller.signal.aborted) return;
    abortedParent = sourceSignal;
    cancelTimer?.();
    cancelTimer = null;
    controller.abort(toSignalAbortError(sourceSignal, STALE_URL_AUTH_REQUEST));
  };

  for (const parentSignal of parentSignals) {
    if (parentSignal.aborted) {
      abortFromParent(parentSignal);
      break;
    }
    const handler = () => abortFromParent(parentSignal);
    parentSignal.addEventListener('abort', handler, { once: true });
    listeners.push({ signal: parentSignal, handler });
  }

  if (!controller.signal.aborted) {
    cancelTimer = afterDelay(timeoutMs, () => {
      if (controller.signal.aborted) return;
      cancelTimer = null;
      timedOut = true;
      controller.abort(new Error(URL_AUTH_MINT_TIMEOUT_ERROR));
    });
  }

  const dispose = () => {
    cancelTimer?.();
    cancelTimer = null;
    for (const { signal, handler } of listeners) {
      signal.removeEventListener('abort', handler);
    }
  };

  const toError = (): Error => {
    if (timedOut) return new Error(URL_AUTH_MINT_TIMEOUT_ERROR);
    if (abortedParent) return toSignalAbortError(abortedParent, STALE_URL_AUTH_REQUEST);
    return new Error(STALE_URL_AUTH_REQUEST);
  };

  return {
    signal: controller.signal,
    isTimedOut: () => timedOut,
    isParentAborted: () => abortedParent !== null,
    toError,
    dispose,
  };
};

const postUrlAuthTokenMint = async (
  apiBaseUrl: string | null | undefined,
  scope?: UrlAuthScope,
  existingDeadline?: ReturnType<typeof createMintDeadlineController>,
  flightSignal?: AbortSignal,
): Promise<MintedUrlAuthToken> => {
  const credentialSignal = runtimeAuthRequests.signal;
  const parentSignals = scope
    ? [guestUrlAuthRequests.signal]
    : flightSignal
      ? [credentialSignal, flightSignal]
      : [credentialSignal];
  const deadline = existingDeadline ?? createMintDeadlineController(parentSignals, URL_AUTH_MINT_TIMEOUT_MS);
  const ownsDeadline = !existingDeadline;
  try {
    if (deadline.signal.aborted) throw deadline.toError();
    if (!await awaitWithAbortSignal(Promise.resolve(mayCarryLogin()), deadline.signal, deadline.toError)) {
      throw new Error('Another machine answers at the saved address');
    }
    const credential = await awaitWithAbortSignal(
      getRuntimeAuthCredential(),
      deadline.signal,
      deadline.toError,
    );
    if (deadline.signal.aborted) throw deadline.toError();
    if (credentialSignal.aborted) {
      return await postUrlAuthTokenMint(apiBaseUrl, scope, deadline, flightSignal);
    }
    const headers = new Headers();
    for (const [key, value] of Object.entries(getRuntimeExtraHeadersSync())) {
      headers.set(key, value);
    }
    if (credential?.type === 'bearer') {
      headers.set('Authorization', `Bearer ${credential.token}`);
    }
    const route = scope ? `/auth/url-token?scope=${encodeURIComponent(scope)}` : '/auth/url-token';
    const relay = getActiveRelayTunnel();
    if (!relay && isRuntimeRelayPending()) {
      throw new Error('Relay runtime is not connected');
    }
    const suppliedBase = typeof apiBaseUrl === 'string' ? apiBaseUrl.trim() : '';
    const base = switchedApiBaseUrl ?? (suppliedBase || readInjectedRuntimeApiBaseUrl());
    const response = relay
      ? await awaitWithAbortSignal(
          relay.fetch(route, { method: 'POST', headers, signal: deadline.signal }),
          deadline.signal,
          deadline.toError,
        )
      : await awaitWithAbortSignal(
          fetch(buildAuthUrl(base, route), {
            method: 'POST',
            headers,
            credentials: 'include',
            ...(Object.keys(getRuntimeExtraHeadersSync()).length > 0 ? { redirect: 'error' as const } : {}),
            signal: deadline.signal,
          }),
          deadline.signal,
          deadline.toError,
        );
    if (deadline.signal.aborted) throw deadline.toError();
    if (!response.ok) {
      throw new Error(`Failed to mint runtime URL auth token (${response.status})`);
    }
    const rawPayload = await awaitWithAbortSignal(
      response.json().catch(() => null),
      deadline.signal,
      deadline.toError,
    );
    if (deadline.signal.aborted) throw deadline.toError();
    const parsed = mintedUrlAuthTokenSchema.safeParse(rawPayload);
    if (!parsed.success) return { token: '', expiresAt: 0 };
    const { token, expiresAt, expiresIn } = parsed.data;
    return { token: token.trim(), expiresAt: expiresIn === undefined ? expiresAt : Date.now() + expiresIn };
  } catch (error) {
    if (deadline.isTimedOut()) throw new Error(URL_AUTH_MINT_TIMEOUT_ERROR);
    if (deadline.isParentAborted()) throw deadline.toError();
    throw error;
  } finally {
    if (ownsDeadline) deadline.dispose();
  }
};

export const mintGuestFrameUrlAuthToken = async (guestId: string): Promise<MintedUrlAuthToken> => {
  const minted = await postUrlAuthTokenMint(null, `guest:${guestId}`);
  if (!minted.token) {
    throw new Error('Guest URL auth token response was invalid');
  }
  return minted;
};

const startRuntimeUrlAuthFlight = (apiBaseUrl?: string | null): RuntimeUrlAuthFlight => {
  const authSignal = runtimeAuthRequests.signal;
  const flightId = ++runtimeUrlAuthFlightId;
  const flightAbort = new AbortController();
  const flight: RuntimeUrlAuthFlight = {
    abort: flightAbort,
    waiting: 0,
    abandoned: false,
    promise: Promise.resolve(''),
  };
  const refreshPromise = (async () => {
    let minted: MintedUrlAuthToken;
    try {
      minted = await postUrlAuthTokenMint(apiBaseUrl, undefined, undefined, flightAbort.signal);
    } catch (error) {
      if (!authSignal.aborted && !flight.abandoned && flightId === runtimeUrlAuthFlightId) {
        clearRuntimeUrlAuthToken();
      }
      throw error;
    }
    if (authSignal.aborted || flight.abandoned || flightId !== runtimeUrlAuthFlightId) {
      throw toSignalAbortError(authSignal.aborted ? authSignal : flightAbort.signal, STALE_URL_AUTH_REQUEST);
    }
    setRuntimeUrlAuthToken(minted.token, minted.expiresAt);
    if (!runtimeUrlAuthToken) {
      throw new Error('Runtime URL auth token response was invalid');
    }
    return runtimeUrlAuthToken;
  })();
  flight.promise = refreshPromise.finally(() => {
    if (activeRuntimeUrlAuthFlight === flight) {
      activeRuntimeUrlAuthFlight = null;
    }
  });
  activeRuntimeUrlAuthFlight = flight;
  return flight;
};

const mintRuntimeUrlAuthToken = (apiBaseUrl?: string | null, callerSignal?: AbortSignal): Promise<string> => {
  const joined = activeRuntimeUrlAuthFlight ?? startRuntimeUrlAuthFlight(apiBaseUrl);
  joined.waiting += 1;
  if (!callerSignal) {
    return joined.promise.finally(() => {
      joined.waiting = Math.max(0, joined.waiting - 1);
    });
  }
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const releaseWaiter = (): boolean => {
      if (settled) return false;
      settled = true;
      callerSignal.removeEventListener('abort', onAbort);
      joined.waiting = Math.max(0, joined.waiting - 1);
      return true;
    };
    const onAbort = () => {
      if (!releaseWaiter()) return;
      if (joined.waiting === 0) {
        joined.abandoned = true;
        if (activeRuntimeUrlAuthFlight === joined) {
          activeRuntimeUrlAuthFlight = null;
          runtimeUrlAuthFlightId += 1;
        }
        void joined.promise.catch(() => {});
        joined.abort.abort(createCallerAbortError());
      }
      reject(createCallerAbortError());
    };
    callerSignal.addEventListener('abort', onAbort, { once: true });
    joined.promise.then(
      (token) => {
        if (!releaseWaiter()) return;
        resolve(token);
      },
      (error) => {
        if (!releaseWaiter()) return;
        reject(error);
      },
    );
  });
};

const mintLocalRuntimeUrlAuthToken = (localOrigin: string): Promise<string> => {
  const origin = normalizeOrigin(localOrigin);
  if (!origin) return Promise.reject(new Error('Local runtime URL auth origin was invalid'));
  if (localRuntimeUrlAuthRefreshPromise && localRuntimeUrlAuthRefreshOrigin === origin) {
    return localRuntimeUrlAuthRefreshPromise;
  }
  const generation = localRuntimeUrlAuthGeneration;
  const refreshPromise = (async () => {
    const response = await fetch(buildAuthUrl(origin, '/auth/url-token'), {
      method: 'POST',
      credentials: 'include',
    });
    if (!response.ok) {
      if (generation === localRuntimeUrlAuthGeneration && origin === localRuntimeUrlAuthRefreshOrigin) {
        localRuntimeUrlAuthToken = '';
        localRuntimeUrlAuthTokenExpiresAt = 0;
        localRuntimeUrlAuthOrigin = '';
      }
      throw new Error(`Failed to mint local runtime URL auth token (${response.status})`);
    }
    const payload = await response.json().catch(() => null) as { token?: unknown; expiresAt?: unknown } | null;
    const token = typeof payload?.token === 'string' ? payload.token.trim() : '';
    const expiresAt = typeof payload?.expiresAt === 'number' ? payload.expiresAt : 0;
    if (!token || !Number.isFinite(expiresAt)) {
      throw new Error('Local runtime URL auth token response was invalid');
    }
    if (generation !== localRuntimeUrlAuthGeneration || origin !== localRuntimeUrlAuthRefreshOrigin) {
      throw new Error('Local runtime URL auth token response is stale');
    }
    localRuntimeUrlAuthToken = token;
    localRuntimeUrlAuthTokenExpiresAt = expiresAt;
    localRuntimeUrlAuthOrigin = origin;
    return token;
  })();
  const trackedPromise = refreshPromise.finally(() => {
    if (localRuntimeUrlAuthRefreshPromise === trackedPromise) {
      localRuntimeUrlAuthRefreshPromise = null;
      localRuntimeUrlAuthRefreshOrigin = '';
    }
  });
  localRuntimeUrlAuthRefreshPromise = trackedPromise;
  localRuntimeUrlAuthRefreshOrigin = origin;
  return localRuntimeUrlAuthRefreshPromise;
};

export const refreshRuntimeUrlAuthToken = async (
  apiBaseUrl?: string | null,
  options?: { signal?: AbortSignal },
): Promise<string> => {
  const callerSignal = options?.signal;
  if (callerSignal?.aborted) {
    throw createCallerAbortError();
  }
  const existing = await mayCarryLogin() ? readValidRuntimeUrlAuthTokenSync() : '';
  if (existing) return existing;
  if (callerSignal?.aborted) throw createCallerAbortError();
  return mintRuntimeUrlAuthToken(apiBaseUrl, callerSignal);
};

export const hasSameOriginTunnelSession = async (sessionUrl: string): Promise<boolean> => {
  if (!globalThis.window || getActiveRelayTunnel() || Object.keys(getRuntimeExtraHeadersSync()).length > 0) return false;
  const { signal } = runtimeAuthRequests;
  try {
    if (await getRuntimeAuthCredential()) return false;
    if (new URL(sessionUrl, window.location.href).origin !== window.location.origin) return false;
    const response = await fetch(sessionUrl, {
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      signal: AbortSignal.timeout(1_500),
    });
    if (!response.ok) return false;
    const session = tunnelSessionStatus.safeParse(await response.json());
    return !signal.aborted && session.success;
  } catch {
    return false;
  }
};

const tunnelSessionStatus = z.object({ authenticated: z.literal(true), scope: z.literal('tunnel') });

export const refreshLocalRuntimeUrlAuthToken = async (localOrigin: string): Promise<string> => {
  const origin = normalizeOrigin(localOrigin);
  if (!origin) throw new Error('Local runtime URL auth origin was invalid');
  const existing = readValidLocalRuntimeUrlAuthTokenSync(origin);
  if (existing) return existing;
  if (
    (localRuntimeUrlAuthOrigin && localRuntimeUrlAuthOrigin !== origin)
    || (localRuntimeUrlAuthRefreshOrigin && localRuntimeUrlAuthRefreshOrigin !== origin)
  ) {
    clearLocalRuntimeUrlAuthToken();
  }
  return mintLocalRuntimeUrlAuthToken(origin);
};

let urlAuthConsumerCount = 0;
let urlAuthRefreshTimer: ReturnType<typeof setTimeout> | null = null;
const URL_AUTH_PROACTIVE_BUFFER_MS = 5_000;

const clearUrlAuthRefreshTimer = (): void => {
  if (urlAuthRefreshTimer !== null) {
    clearTimeout(urlAuthRefreshTimer);
    urlAuthRefreshTimer = null;
  }
};

const scheduleUrlAuthRefresh = (): void => {
  clearUrlAuthRefreshTimer();
  if (urlAuthConsumerCount <= 0 || typeof window === 'undefined') return;

  const refreshAt = runtimeUrlAuthTokenExpiresAt - URL_AUTH_REFRESH_SKEW_MS - URL_AUTH_PROACTIVE_BUFFER_MS;
  const delay = runtimeUrlAuthTokenExpiresAt > 0 ? Math.max(0, refreshAt - Date.now()) : 0;

  urlAuthRefreshTimer = setTimeout(() => {
    urlAuthRefreshTimer = null;
    if (urlAuthConsumerCount <= 0) return;
    void mintRuntimeUrlAuthToken()
      .catch(() => {
        // Transient — the reschedule below retries (token is cleared on
        // failure → expiry 0 → delay 0 → prompt retry).
      })
      .finally(() => {
        scheduleUrlAuthRefresh();
      });
  }, delay);
};

export const acquireRuntimeUrlAuthToken = (): (() => void) => {
  urlAuthConsumerCount += 1;
  scheduleUrlAuthRefresh();

  let released = false;
  return () => {
    if (released) return;
    released = true;
    urlAuthConsumerCount = Math.max(0, urlAuthConsumerCount - 1);
    if (urlAuthConsumerCount === 0) {
      clearUrlAuthRefreshTimer();
    }
  };
};

export const buildRuntimeAuthHeaders = async (headers?: HeadersInit): Promise<Headers> => {
  const next = new Headers(headers);
  const mayCarry = mayCarryLogin();
  if (mayCarry !== true && !await mayCarry) return next;
  for (const [key, value] of Object.entries(getRuntimeExtraHeadersSync())) {
    if (!next.has(key)) next.set(key, value);
  }
  if (next.has('Authorization')) {
    return next;
  }

  const credential = await getRuntimeAuthCredential();
  if (credential?.type === 'bearer') {
    next.set('Authorization', `Bearer ${credential.token}`);
  }
  return next;
};
