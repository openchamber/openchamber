type Timeouts = { bodyTimeout?: number; headersTimeout?: number };
type Handler = { onRequestStart?: unknown; onConnect?: unknown };
type Dispatcher = { dispatch(options: Timeouts, handler: Handler): boolean };

function isDispatcher(value: unknown): value is Dispatcher {
  return !!value && typeof value === 'object' && 'dispatch' in value && typeof value.dispatch === 'function';
}

function currentDispatcher(handler: Handler) {
  for (const version of 'onRequestStart' in handler ? [2, 1] : [1, 2]) {
    const key = Symbol.for(`undici.globalDispatcher.${version}`);
    const candidate: unknown = Object.getOwnPropertyDescriptor(globalThis, key)?.value;
    if (isDispatcher(candidate)) return candidate;
  }
  throw new Error('Node fetch did not initialize a dispatcher');
}

function withTimeouts<T extends RequestInit>(init: T, timers: Timeouts): T {
  let target: Dispatcher | undefined;
  const dispatcher: Dispatcher = {
    dispatch: (options, handler) => {
      target ??= currentDispatcher(handler);
      return target.dispatch({ ...options, ...timers }, handler);
    },
  };
  return { ...init, dispatcher };
}

export function withoutBodyTimeout<T extends RequestInit>(init: T): T {
  return process.versions.bun ? init : withTimeouts(init, { bodyTimeout: 0 });
}

export function fetchWithRequestTimeout(
  fetchImpl: typeof fetch, input: Parameters<typeof fetch>[0], init: RequestInit, timeoutMs?: number,
) {
  if (timeoutMs === undefined) return fetchImpl(input, init);
  const options = process.versions.bun
    ? { ...init, timeout: false }
    : withTimeouts(init, { headersTimeout: timeoutMs, bodyTimeout: timeoutMs });
  return fetchImpl(input, options);
}
