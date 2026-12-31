import { z } from 'zod';
import { afterDelay } from './timing/afterDelay';
import { fetchBypassingRuntimeBridge } from './unbridged-fetch';

type ServerAnswer = { kind: 'named'; serverId: string } | { kind: 'refused'; status: number } | { kind: 'unnamed'; status: number } | { kind: 'unreachable' };

let fetchHealth: (url: string, init: RequestInit) => Promise<Response> = fetchBypassingRuntimeBridge;

export const provideServerIdentityFetch = (fetcher: typeof fetchHealth): void => {
  fetchHealth = fetcher;
};

const healthServerIdSchema = z.object({ serverId: z.string().trim().min(1) });

const healthUrlOf = (address: string): string => {
  const url = new URL(address);
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/health`;
  url.search = '';
  return url.toString();
};

const SERVER_IDENTITY_TIMEOUT_MS = 10_000;

const isRefusal = ({ status, type }: Response): boolean =>
  type === 'opaqueredirect' || status === 401 || status === 403 || (status >= 300 && status < 400);

const readServerId = async (address: string, requestHeaders: Record<string, string> | undefined, signal: AbortSignal): Promise<ServerAnswer> => {
  try {
    const response = await fetchHealth(healthUrlOf(address), {
      headers: requestHeaders, credentials: 'omit', cache: 'no-store', redirect: 'manual', signal,
    });
    if (response.status >= 500) return { kind: 'unreachable' };
    if (isRefusal(response)) return { kind: 'refused', status: response.status };
    if (!response.ok) return { kind: 'unnamed', status: response.status };
    const body = await response.text();
    const serverId = healthServerIdSchema.safeParse(parseJson(body)).data?.serverId;
    return serverId ? { kind: 'named', serverId } : { kind: 'unnamed', status: response.status };
  } catch {
    return { kind: 'unreachable' };
  }
};

// external: https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static iOS 15 lacks AbortSignal.timeout.
const withTimeLimit = async <T>(timeoutMs: number, run: (signal: AbortSignal) => Promise<T>): Promise<T> => {
  const controller = new AbortController();
  const cancel = afterDelay(timeoutMs, () => controller.abort());
  try {
    return await run(controller.signal);
  } finally {
    cancel();
  }
};

export const askServerId = (
  address: string,
  requestHeaders?: Record<string, string>,
  timeoutMs = SERVER_IDENTITY_TIMEOUT_MS,
): Promise<ServerAnswer> => withTimeLimit(timeoutMs, (signal) => readServerId(address, requestHeaders, signal));

/** A gateway may refuse a plain /health. Only then do its saved headers go out, never the token. */
export const askSavedServerId = (
  address: string,
  gatewayHeaders: Record<string, string> | null | undefined,
  timeoutMs = SERVER_IDENTITY_TIMEOUT_MS,
): Promise<ServerAnswer> => withTimeLimit(timeoutMs, async (signal) => {
  const answer = await readServerId(address, undefined, signal);
  const gateway = Object.entries(gatewayHeaders ?? {}).filter(([name]) => !['authorization', 'cookie'].includes(name.trim().toLowerCase()));
  if (answer.kind !== 'refused' || gateway.length === 0) return answer;
  return readServerId(address, Object.fromEntries(gateway), signal);
});

const parseJson = (body: string): unknown => {
  try {
    return JSON.parse(body);
  } catch {
    return null;
  }
};

type ExpectedServer = {
  address: string;
  serverId: string;
  gatewayHeaders: Record<string, string>;
  answer: 'same' | 'other' | null;
  checkedAt: number;
  asking: Promise<'same' | 'other' | null> | null;
};

const WAKE_TICK_MS = 15_000;
// Browsers slow a hidden page's timers to one a minute, so only a longer silence means the device slept.
const WAKE_GAP_MS = 90_000;
const REFUSAL_RECHECK_MS = 30_000;

let expected: ExpectedServer | null = null;
let tickedAt = 0;
let wakeTimer: ReturnType<typeof setInterval> | null = null;
const otherServerListeners = new Set<() => void>();

const forgetAfterSleep = (): void => {
  const now = Date.now();
  if (now - tickedAt > WAKE_GAP_MS) recheckRuntimeServer();
  tickedAt = now;
};

const recheckNow = (): void => {
  recheckRuntimeServer();
  void confirmRuntimeServer().catch(() => {});
};

const watchForWake = (): void => {
  tickedAt = Date.now();
  if (wakeTimer !== null) return;
  wakeTimer = setInterval(() => {
    const slept = Date.now() - tickedAt > WAKE_GAP_MS;
    forgetAfterSleep();
    if (slept) recheckNow();
  }, WAKE_TICK_MS);
  globalThis.window?.addEventListener?.('online', recheckNow);
};

const stopWatchingForWake = (): void => {
  if (wakeTimer === null) return;
  clearInterval(wakeTimer);
  wakeTimer = null;
  globalThis.window?.removeEventListener?.('online', recheckNow);
};

export const expectRuntimeServer = (address: string, serverId: string | null | undefined, gatewayHeaders: Record<string, string> = {}): void => {
  const id = serverId?.trim() ?? '';
  if (!id || !address) {
    expected = null;
    stopWatchingForWake();
    return;
  }
  expected = { address, serverId: id, gatewayHeaders, answer: null, checkedAt: 0, asking: null };
  watchForWake();
};

export const expectedRuntimeServer = (): { address: string; serverId: string } | null => expected;

export const recheckRuntimeServer = (): void => {
  if (expected) expected.checkedAt = 0;
};

export const recheckRuntimeServerAfterRefusal = (): void => {
  if (expected && Date.now() - expected.checkedAt > REFUSAL_RECHECK_MS) recheckRuntimeServer();
};

export const recheckRuntimeServerAfterFailure = (): void => {
  if (isOtherRuntimeServer()) recheckRuntimeServerAfterRefusal();
  else recheckRuntimeServer();
};

export const isOtherRuntimeServer = (): boolean => expected?.answer === 'other';

export const isRuntimeServerConfirmed = (): boolean => {
  if (!expected) return true;
  forgetAfterSleep();
  return expected.answer === 'same' && expected.checkedAt > 0;
};

export const subscribeOtherRuntimeServer = (listener: () => void): (() => void) => {
  otherServerListeners.add(listener);
  return () => { otherServerListeners.delete(listener); };
};

const ask = (server: ExpectedServer): Promise<'same' | 'other' | null> => {
  server.asking ??= askSavedServerId(server.address, server.gatewayHeaders).then((answer) => {
    server.asking = null;
    if (answer.kind === 'unreachable') return null;
    const wasOther = server.answer === 'other';
    server.answer = answer.kind === 'named' && answer.serverId === server.serverId ? 'same' : 'other';
    server.checkedAt = Date.now();
    if (server === expected && server.answer === 'other' && !wasOther) {
      for (const listener of otherServerListeners) listener();
    }
    return server.answer;
  });
  return server.asking;
};

/** Whether the saved login may go out. Rejects while nobody answers, or when the window moved to another address meanwhile. */
export const confirmRuntimeServer = async (): Promise<boolean> => {
  const server = expected;
  if (!server) return true;
  forgetAfterSleep();
  const answer = server.checkedAt > 0 ? server.answer : await ask(server);
  if (server !== expected) {
    if (expected?.address !== server.address) throw new Error('The server changed before the request was sent.');
    return confirmRuntimeServer();
  }
  if (answer === null) throw new TypeError('The saved machine did not answer.');
  return answer === 'same';
};
