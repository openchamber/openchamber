import { IN_APP_ORIGIN } from "../state/runtime-switch";

const PARSE_BASE = "http://route.invalid";
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);

const hostFetch = globalThis.fetch.bind(globalThis);

type FetchInput = Parameters<typeof fetch>[0];

type PageLocation = { location?: { origin?: string } };

function pageOrigin(): string | undefined {
  // SAFETY: NSH declares no DOM; the host's window seam sets globalThis.location, with the runtime endpoint's origin, or leaves it unset.
  return (globalThis as PageLocation).location?.origin;
}

function sameOriginPath(url: string, origin: string | undefined): string | null {
  if (!origin || origin === "null" || !URL.canParse(url)) return null;
  const target = new URL(url);
  return target.origin === origin ? `${target.pathname}${target.search}` : null;
}

export function serverPath(input: FetchInput, origin = pageOrigin()): string | null {
  if (input instanceof Request) return sameOriginPath(input.url, origin);
  const url = input instanceof URL ? input.href : input;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return sameOriginPath(url, origin);
}

function aborted(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function bridged(path: string, input: FetchInput, init: RequestInit | undefined, origin: string | undefined): Promise<Response> {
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
  const expectedBase = origin && origin !== IN_APP_ORIGIN ? await Routes.connectedBase() : null;
  if (signal?.aborted) throw aborted(signal);
  if (origin !== pageOrigin() || (origin && origin !== IN_APP_ORIGIN
    && (!expectedBase || !URL.canParse(expectedBase) || new URL(expectedBase).origin !== origin))) {
    throw new Error("The current runtime does not match the native connection");
  }
  const send = () => Routes.request(method, `${target.pathname}${target.search}`, headers, bytes && bytes.byteLength > 0 ? bytes : null, expectedBase);
  const answer = await sendUnlessAborted(send, signal);
  const responseHeaders = new Headers();
  for (const header of answer.headers) responseHeaders.append(header.name, header.value);
  const empty = method === "HEAD" || NO_BODY_STATUS.has(answer.status);
  const body = Array.isArray(answer.body) ? Uint8Array.from(answer.body) : answer.body;
  return new Response(empty ? null : body, { status: answer.status, headers: responseHeaders });
}

async function sendUnlessAborted<Answer>(send: () => Promise<Answer>, signal: AbortSignal | null): Promise<Answer> {
  if (!signal) return send();
  let onAbort: (() => void) | undefined;
  try {
    const cancellation = new Promise<never>((_, reject) => {
      onAbort = () => reject(aborted(signal));
      signal.addEventListener("abort", onAbort, { once: true });
    });
    return await Promise.race([cancellation, send()]);
  } finally {
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

export function bridgeFetch(input: FetchInput, init?: RequestInit): Promise<Response> {
  const origin = pageOrigin();
  const path = serverPath(input, origin);
  return path === null ? hostFetch(input, init) : bridged(path, input, init, origin);
}

globalThis.fetch = bridgeFetch;
