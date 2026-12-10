const PARSE_BASE = "http://route.invalid";
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);

const hostFetch = globalThis.fetch.bind(globalThis);

type FetchInput = Parameters<typeof fetch>[0];

type PageLocation = { location?: { origin?: string } };

function sameOriginPath(url: string): string | null {
  // SAFETY: NSH declares no DOM; the host's window seam sets globalThis.location, with the runtime endpoint's origin, or leaves it unset.
  const origin = (globalThis as PageLocation).location?.origin;
  if (!origin || origin === "null" || !URL.canParse(url)) return null;
  const target = new URL(url);
  return target.origin === origin ? `${target.pathname}${target.search}` : null;
}

export function serverPath(input: FetchInput): string | null {
  if (input instanceof Request) return sameOriginPath(input.url);
  const url = input instanceof URL ? input.href : input;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return sameOriginPath(url);
}

function aborted(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function bridged(path: string, input: FetchInput, init: RequestInit | undefined): Promise<Response> {
  const target = new URL(path, PARSE_BASE);
  const request = input instanceof Request ? new Request(input, init) : new Request(target, init);
  const initNamesSignal = init !== undefined && "signal" in init;
  const signal = initNamesSignal ? (init.signal ?? null) : input instanceof Request ? input.signal : null;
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

export function bridgeFetch(input: FetchInput, init?: RequestInit): Promise<Response> {
  const path = serverPath(input);
  return path === null ? hostFetch(input, init) : bridged(path, input, init);
}

globalThis.fetch = bridgeFetch;
