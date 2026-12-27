import { platform, untracked } from "nsh";
import { Routes } from "openchamber-native";

import { serverConnection } from "../app/connection/server-connection";
import { getRuntimeApiBaseUrl, getRuntimeFilesBaseUrl, getRuntimeKey, IN_APP_ORIGIN } from "../state/runtime-switch";
import { terminalTrace, terminalTraceRuntime, terminalTraceUrl } from "../testbuild/terminal-trace";
import { readModelList } from "./model-list";
import { sharedModelList } from "./shared-models";
import { trackRead } from "./open-reads";
import { browserPreviewAvailable } from "../lib/browser/preview-availability";
import { acceptsEventStream, streamedRoute } from "./route-stream";

const PARSE_BASE = "http://route.invalid";
const CONTROL_STREAM = /^\/api\/openchamber\/(events|sessions\/[^/]+\/tool-events)$/;
const MACHINE_STREAM = /^\/api\/openchamber\/sessions\/[^/]+\/tool-events$/;
const NO_BODY_STATUS = new Set([101, 204, 205, 304]);
const FORWARDED = /^(accept|content-type|if-none-match|if-match|if-modified-since|last-event-id|x-opencode-.*|x-openchamber-.*)$/;
const PAGE_ANSWER_MS = 60_000;

const hostFetch = globalThis.fetch.bind(globalThis);

type FetchInput = Parameters<typeof fetch>[0];
type ServerRoute = { path: string; relative: boolean };

type PageLocation = { location?: { origin?: string }; origin?: string };

function pageOrigin(): string | undefined {
  // SAFETY: NSH declares no DOM; the host's window seam sets globalThis.location, with the runtime endpoint's origin, or leaves it unset.
  return (globalThis as PageLocation).location?.origin;
}

function routeOrigin(): string | undefined {
  const origin = pageOrigin();
  if (origin && origin !== "null") return origin;
  const base = getRuntimeApiBaseUrl();
  return URL.canParse(base) ? new URL(base).origin : origin;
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
  const filesPath = sameOriginPath(url, getRuntimeFilesBaseUrl());
  if (filesPath) return { path: filesPath, relative: true };
  const path = sameOriginPath(url, origin);
  return path ? { path, relative: false } : null;
}

function aborted(signal: AbortSignal) {
  return signal.reason ?? new DOMException("The operation was aborted.", "AbortError");
}

let pageServer: string | null = null;
let chatDrawn = false;

export const askDirectlyFromNow = (): void => { chatDrawn = true; };

export function askPageServerDirectly(server: string): void {
  const base = canonicalBase(server);
  // SAFETY: NSH declares no DOM; a browser sets globalThis.origin to its page's origin, also in the app's own frame, and the other hosts leave it unset.
  const page = (globalThis as PageLocation).origin;
  pageServer = base !== null && new URL(base).origin === page ? base : null;
}

const servedByPage = (base: string | null): base is string => chatDrawn && base !== null && pageServer !== null && canonicalBase(base) === pageServer;

async function sendFromPage(url: string, method: string, headers: ReadonlyArray<{ name: string; value: string }>, body: Uint8Array<ArrayBuffer> | null, signal: AbortSignal | null): Promise<Response> {
  const deadline = AbortSignal.timeout(PAGE_ANSWER_MS);
  const response = await hostFetch(url, {
    method,
    headers: headers.filter(({ name }) => FORWARDED.test(name)).map(({ name, value }) => [name, value]),
    body: body && body.byteLength > 0 ? body : undefined,
    redirect: "manual",
    signal: !signal ? deadline : "any" in AbortSignal ? AbortSignal.any([signal, deadline]) : signal,
  });
  if (String(response.type) === "opaqueredirect") throw new Error(`${method} ${new URL(url).pathname}: the server answered with a redirect`);
  return response;
}

async function asBrowser<Answer>(method: string, answer: Promise<Answer>): Promise<Answer> {
  try {
    return await answer;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith(`${method} /`)) throw new TypeError("Failed to fetch", { cause: error });
    throw error;
  }
}

async function bridged(route: ServerRoute, input: FetchInput, init: RequestInit | undefined, origin: string | undefined, runtimeBase: string): Promise<Response> {
  const target = new URL(route.path, PARSE_BASE);
  const connection = untracked(serverConnection).number;
  const refuseLeftServer = () => {
    if (untracked(serverConnection).number !== connection) throw new DOMException("The app moved to another server.", "AbortError");
  };
  const request = input instanceof Request ? new Request(input, init) : new Request(target, init);
  const initNamesSignal = init !== undefined && "signal" in init;
  const signal = initNamesSignal ? (init.signal ?? null) : input instanceof Request ? input.signal : null;
  if (signal?.aborted) throw aborted(signal);
  if (init?.keepalive && platform.os === "web" && (!runtimeBase || sameOriginPath(runtimeBase, origin) !== null)) {
    return hostFetch(input, init);
  }
  const method = request.method.toUpperCase();
  const headers: Array<{ name: string; value: string }> = [];
  const explicitBase = runtimeBase || (origin && origin !== IN_APP_ORIGIN ? origin : "");
  const expectedBase = explicitBase ? await Routes.connectedBase() : null;
  if (signal?.aborted) throw aborted(signal);
  const requestedBase = canonicalBase(explicitBase);
  if (runtimeBase !== getRuntimeApiBaseUrl() || origin !== routeOrigin()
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
  request.headers.forEach((value, name) => {
    headers.push({ name, value });
  });
  let bytes: Uint8Array<ArrayBuffer> | null = null;
  if (method !== "GET" && method !== "HEAD") {
    bytes = new Uint8Array(await request.arrayBuffer());
  }
  if (signal?.aborted) throw aborted(signal);
  refuseLeftServer();
  const fileDownload = pathname === "/api/fs/raw" && target.searchParams.get("download") === "true";
  // The generated SDK subscribes without an Accept header. Buffering this never-ending response blocks the event reader.
  const eventStream = pathname === "/api/event";
  if (method === "GET" && (eventStream || MACHINE_STREAM.test(pathname)) && platform.os === "web") return hostFetch(input, init);
  if (method === "GET" && (fileDownload || eventStream || acceptsEventStream(request.headers))) {
    if (CONTROL_STREAM.test(pathname) && !browserPreviewAvailable) target.searchParams.delete("browser");
    return streamedRoute(`${pathname}${target.search}`, headers, expectedBase, connection, signal);
  }
  if (method === "GET" && pathname === "/api/openchamber/models-metadata") {
    const shared = await sendUnlessAborted(() => sharedModelList(expectedBase), signal);
    refuseLeftServer();
    if (shared) return Response.json(shared);
  }
  if (servedByPage(expectedBase)) {
    const response = await sendFromPage(`${expectedBase.replace(/\/+$/, "")}${pathname}${target.search}`, method, headers, bytes, signal);
    refuseLeftServer();
    return withModelList(response, pathname);
  }
  const send = () => asBrowser(method, Routes.request(method, `${pathname}${target.search}`, headers, bytes && bytes.byteLength > 0 ? bytes : null, expectedBase, connection));
  const answer = await sendUnlessAborted(send, signal);
  refuseLeftServer();
  const responseHeaders = new Headers();
  for (const header of answer.headers) responseHeaders.append(header.name, header.value);
  const empty = method === "HEAD" || NO_BODY_STATUS.has(answer.status);
  const body = Array.isArray(answer.body) ? Uint8Array.from(answer.body) : answer.body;
  const response = new Response(empty ? null : body, { status: answer.status, headers: responseHeaders });
  return withModelList(response, pathname);
}

function withModelList(response: Response, pathname: string): Response {
  if (pathname === "/api/openchamber/models-metadata" && response.ok) response.json = async () => readModelList(await response.text());
  return response;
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
  const origin = routeOrigin();
  const route = serverRoute(input, origin);
  const runtimeBase = route === null ? "" : getRuntimeApiBaseUrl();
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const send = () => {
    if (route === null) return hostFetch(input, init);
    const answer = bridged(route, input, init, origin, runtimeBase);
    return method.toUpperCase() === "GET" ? trackRead(route.path, answer) : answer;
  };
  const trace = terminalTrace();
  if (!trace) return send();
  if (method.toUpperCase() !== "POST") return send();
  const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input;
  if (!URL.canParse(url, PARSE_BASE)) return send();
  const requested = new URL(url, PARSE_BASE);
  const step = requested.pathname.endsWith("/api/terminal/create") ? "create"
    : /\/api\/terminal\/[^/]+\/resize$/.test(requested.pathname) ? "resize"
    : requested.pathname.endsWith("/auth/url-token") ? "stream.auth"
    : null;
  if (!step) return send();
  // The shared terminal API sends JSON text. Read only the diagnostic fields.
  const { cwd, sessionId, cols, rows } = typeof init?.body === "string" && step !== "stream.auth"
    ? readTerminalRequest(init.body) : {};
  const details = {
    url: terminalTraceUrl(url, runtimeBase || origin || PARSE_BASE),
    runtime: terminalTraceRuntime(getRuntimeKey()),
    transport: route ? "native-hub" : "host-fetch",
    cwd, sessionId, cols, rows,
  };
  trace.log(`${step}.request`, details);
  return send().then((response) => {
    trace.log(`${step}.response`, { ...details, status: response.status });
    return response;
  }, (error: unknown) => {
    trace.log(`${step}.response`, { ...details, status: null });
    throw error;
  });
}

function readTerminalRequest(text: string) {
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== "object") return {};
    return {
      cwd: "cwd" in body && typeof body.cwd === "string" ? body.cwd : undefined,
      sessionId: "sessionId" in body && typeof body.sessionId === "string" ? body.sessionId : undefined,
      cols: "cols" in body && typeof body.cols === "number" ? body.cols : undefined,
      rows: "rows" in body && typeof body.rows === "number" ? body.rows : undefined,
    };
  } catch {
    return {};
  }
}

globalThis.fetch = bridgeFetch;
