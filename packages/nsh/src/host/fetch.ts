import { getRuntimeApiBaseUrl, IN_APP_ORIGIN } from "../state/runtime-switch";
import { acceptsEventStream, streamedRoute } from "./route-stream";

const PARSE_BASE = "http://route.invalid";
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);

const hostFetch = globalThis.fetch.bind(globalThis);

type FetchInput = Parameters<typeof fetch>[0];
type ServerRoute = { path: string; relative: boolean };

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

function canonicalBase(base: string): string | null {
  if (!URL.canParse(base)) return null;
  const normalized = new URL(base);
  normalized.pathname = normalized.pathname.replace(/\/+$/, "") || "/";
  return normalized.href;
}

function serverRoute(input: FetchInput, origin: string | undefined): ServerRoute | null {
  const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
  if (url.startsWith("/") && !url.startsWith("//")) return { path: url, relative: true };
  const path = sameOriginPath(url, origin);
  return path ? { path, relative: false } : null;
}

function aborted(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

async function bridged(route: ServerRoute, input: FetchInput, init: RequestInit | undefined, origin: string | undefined, runtimeBase: string): Promise<Response> {
  const target = new URL(route.path, PARSE_BASE);
  const request = input instanceof Request ? new Request(input, init) : new Request(target, init);
  const initNamesSignal = init !== undefined && "signal" in init;
  const signal = initNamesSignal ? (init.signal ?? null) : input instanceof Request ? input.signal : null;
  if (signal?.aborted) throw aborted(signal);
  const method = request.method.toUpperCase();
  const bytes = method === "GET" || method === "HEAD" ? null : new Uint8Array(await request.arrayBuffer());
  const headers: Array<{ name: string; value: string }> = [];
  request.headers.forEach((value, name) => headers.push({ name, value }));
  const { Routes } = await import("openchamber-native");
  const explicitBase = runtimeBase || (origin && origin !== IN_APP_ORIGIN ? origin : "");
  const expectedBase = explicitBase ? await Routes.connectedBase() : null;
  if (signal?.aborted) throw aborted(signal);
  const requestedBase = canonicalBase(explicitBase);
  if (runtimeBase !== getRuntimeApiBaseUrl() || origin !== pageOrigin()
    || (explicitBase && (!expectedBase || !requestedBase || canonicalBase(expectedBase) !== requestedBase))) {
    throw new Error("The current runtime does not match the native connection");
  }
  let pathname = target.pathname;
  if (requestedBase && !route.relative) {
    const prefix = new URL(requestedBase).pathname.replace(/\/$/, "");
    if (prefix && pathname !== prefix && !pathname.startsWith(`${prefix}/`)) {
      throw new Error("The request is outside the native connection's base path");
    }
    pathname = pathname.slice(prefix.length) || "/";
  }
  if (method === "GET" && acceptsEventStream(request.headers)) return streamedRoute(`${pathname}${target.search}`, headers, expectedBase, signal);
  const send = () => Routes.request(method, `${pathname}${target.search}`, headers, bytes && bytes.byteLength > 0 ? bytes : null, expectedBase);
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
  const route = serverRoute(input, origin);
  return route === null ? hostFetch(input, init) : bridged(route, input, init, origin, getRuntimeApiBaseUrl());
}

globalThis.fetch = bridgeFetch;
