type DispatchOptions = { headersTimeout?: number; bodyTimeout?: number };
type DispatchHandler = { onRequestStart?: unknown; onConnect?: unknown };

interface FetchDispatcher {
  dispatch(options: DispatchOptions, handler: DispatchHandler): boolean;
}
const isDispatcher = (value: unknown): value is FetchDispatcher =>
  typeof value === 'object' && value !== null && 'dispatch' in value && typeof value.dispatch === 'function';

const dispatcherFor = (handler: DispatchHandler) => {
  const modern = 'onRequestStart' in handler;
  for (const version of modern ? [2, 1] : [1, 2]) {
    const dispatcher: unknown = Object.getOwnPropertyDescriptor(globalThis, Symbol.for(`undici.globalDispatcher.${version}`))?.value;
    if (isDispatcher(dispatcher)) return dispatcher;
  }
  throw new Error('Node fetch did not initialize a dispatcher');
};

export const fetchWithRequestTimeout = (
  fetchImpl: typeof fetch,
  input: Parameters<typeof fetch>[0],
  init: RequestInit,
  timeoutMs: number | undefined,
) => {
  if (timeoutMs === undefined) return fetchImpl(input, init);
  if (process.versions.bun) {
    return fetchImpl(input, Object.assign({}, init, { timeout: false }));
  }
  let upstream: FetchDispatcher | undefined;
  const dispatcher: FetchDispatcher = {
    dispatch: (options, handler) => {
      upstream ??= dispatcherFor(handler);
      return upstream.dispatch({ ...options, headersTimeout: timeoutMs, bodyTimeout: timeoutMs }, handler);
    },
  };
  return fetchImpl(input, Object.assign({}, init, { dispatcher }));
};
