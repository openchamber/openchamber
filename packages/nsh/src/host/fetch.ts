const PARSE_BASE = "http://route.invalid";
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);

const hostFetch = globalThis.fetch.bind(globalThis);

export function isServerPath(input: Parameters<typeof fetch>[0]): input is string {
  return typeof input === "string" && input.startsWith("/") && !input.startsWith("//");
}

function aborted(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function bridged(path: string, init: RequestInit | undefined): Promise<Response> {
  const target = new URL(path, PARSE_BASE);
  const request = new Request(target, init);
  const signal = init?.signal ?? null;
  if (signal?.aborted) throw aborted(signal);
  const method = request.method.toUpperCase();
  const bytes = method === "GET" || method === "HEAD" ? null : new Uint8Array(await request.arrayBuffer());
  const headers: Array<{ name: string; value: string }> = [];
  request.headers.forEach((value, name) => headers.push({ name, value }));
  const { Routes } = await import("openchamber-native");
  const sent = Routes.request(method, `${target.pathname}${target.search}`, headers, bytes && bytes.byteLength > 0 ? bytes : null);
  const answer = await (signal
    ? Promise.race([sent, new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(aborted(signal)), { once: true }))])
    : sent);
  const responseHeaders = new Headers();
  for (const header of answer.headers) responseHeaders.append(header.name, header.value);
  const empty = method === "HEAD" || NO_BODY_STATUS.has(answer.status);
  const body = Array.isArray(answer.body) ? Uint8Array.from(answer.body) : answer.body;
  return new Response(empty ? null : body, { status: answer.status, headers: responseHeaders });
}

export function bridgeFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
  return isServerPath(input) ? bridged(input, init) : hostFetch(input, init);
}

globalThis.fetch = bridgeFetch;
