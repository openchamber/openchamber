let unbridgedFetch: typeof fetch | null = null;

export const keepUnbridgedFetch = (original: typeof fetch): void => {
  unbridgedFetch = original;
};

export const fetchBypassingRuntimeBridge = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => (
  (unbridgedFetch ?? globalThis.fetch.bind(globalThis))(input, init)
);
