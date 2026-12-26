import { signal, untracked } from "nsh";

import { refreshRuntimeUrlAuthToken, setRuntimeAuthEndpoint } from "@/lib/runtime-auth";
import { configureRuntimeUrlResolver } from "@/lib/runtime-url";

export type RuntimeEndpointChangedDetail = {
  apiBaseUrl: string;
  previousApiBaseUrl: string;
  runtimeKey: string;
  previousRuntimeKey: string;
  privateRelay?: boolean;
};

type RuntimeListener = (detail: RuntimeEndpointChangedDetail) => void;

type RuntimeEvent = { readonly detail?: RuntimeEndpointChangedDetail };

type HostWindow = {
  __OPENCHAMBER_API_BASE_URL__?: string;
  __OPENCHAMBER_LOCAL_ORIGIN__?: string;
  location?: { origin?: string };
  addEventListener(type: string, listener: (event: RuntimeEvent) => void): void;
  removeEventListener(type: string, listener: (event: RuntimeEvent) => void): void;
  dispatchEvent(event: CustomEvent<RuntimeEndpointChangedDetail>): boolean;
};

const WILL_CHANGE_EVENT = "openchamber:runtime-endpoint-will-change";
const CHANGED_EVENT = "openchamber:runtime-endpoint-changed";

const hostWindow = (): HostWindow | undefined => {
  // SAFETY: NSH has no window; a host that defines one (a test, an embedding page) gives it the browser's shape, which is all this module reads.
  return (globalThis as { window?: HostWindow }).window;
};

const injectedApiBaseUrl = (): string => hostWindow()?.__OPENCHAMBER_API_BASE_URL__?.trim() ?? "";

const shareWithOpaqueFrame = (apiBaseUrl: string): void => {
  const host = hostWindow();
  if (apiBaseUrl && host?.location?.origin === "null") host.__OPENCHAMBER_API_BASE_URL__ = apiBaseUrl;
};

export const MOBILE_DISCONNECTED_RUNTIME_KEY = "mobile-disconnected";
export const IN_APP_ORIGIN = "http://nsh.invalid";
const UNINITIALIZED_RUNTIME_KEY = "url:default";

const endpoint = signal({ apiBaseUrl: "", runtimeKey: "" });
let instanceGeneration = 0;
let activeInstance = 0;
const instanceEnded = new Set<() => void>();
let activeSshForwarded: boolean | null = null;
const willChange = new Set<RuntimeListener>();
const changed = new Set<RuntimeListener>();

const normalizeRuntimeUrlKey = (value: string): string => {
  try {
    const url = new URL(value);
    url.hash = "";
    url.search = "";
    url.pathname = url.pathname.replace(/\/+$/, "") || "/";
    return `url:${url.toString().replace(/\/+$/, "")}`;
  } catch {
    return `url:${value.trim().replace(/\/+$/, "") || "default"}`;
  }
};

export const isTransientRuntimeKey = (runtimeKey: string): boolean =>
  runtimeKey === "" || runtimeKey === MOBILE_DISCONNECTED_RUNTIME_KEY || runtimeKey === UNINITIALIZED_RUNTIME_KEY;

export const getRuntimeApiBaseUrl = (): string => endpoint().apiBaseUrl || injectedApiBaseUrl();

export const isSshForwardedRuntime = (): boolean => activeSshForwarded ?? false;

const sameOrigin = (left: string, right: string): boolean => {
  if (!left || !right) return false;
  try {
    return new URL(left).origin === new URL(right).origin;
  } catch {
    return false;
  }
};

export const getRuntimeKey = (): string => {
  const { runtimeKey } = endpoint();
  if (runtimeKey) return runtimeKey;
  const apiBaseUrl = getRuntimeApiBaseUrl();
  return sameOrigin(apiBaseUrl, hostWindow()?.__OPENCHAMBER_LOCAL_ORIGIN__?.trim() ?? "") ? "local" : normalizeRuntimeUrlKey(apiBaseUrl);
};

export const captureRuntimeInstance = (): (() => boolean) => {
  const generation = instanceGeneration;
  const key = getRuntimeKey();
  return () => generation === instanceGeneration && key === getRuntimeKey();
};

export const initializeRuntimeEndpoint = (options: { apiBaseUrl?: string | null; runtimeKey?: string | null } = {}): void => {
  const current = untracked(endpoint);
  if (current.apiBaseUrl || current.runtimeKey) return;
  const apiBaseUrl = options.apiBaseUrl?.trim() || injectedApiBaseUrl();
  const pageOrigin = hostWindow()?.location?.origin ?? "";
  const sameOriginBaseUrl = /^https?:\/\//.test(pageOrigin) && pageOrigin !== IN_APP_ORIGIN ? pageOrigin : "";
  if (!apiBaseUrl && !sameOriginBaseUrl) return;
  const localOrigin = hostWindow()?.__OPENCHAMBER_LOCAL_ORIGIN__?.trim() ?? "";
  const local = localOrigin && (!apiBaseUrl || sameOrigin(apiBaseUrl, localOrigin));
  endpoint.set({ apiBaseUrl, runtimeKey: options.runtimeKey?.trim() || (local ? "local" : normalizeRuntimeUrlKey(apiBaseUrl || sameOriginBaseUrl)) });
};

let filesBaseUrl = "";
export const getRuntimeFilesBaseUrl = (): string => filesBaseUrl;

export const switchRuntimeEndpoint = (options: {
  apiBaseUrl: string;
  filesBaseUrl?: string;
  clientToken?: string | null;
  runtimeKey?: string | null;
  requestHeaders?: Record<string, string> | null;
  relay?: unknown;
  sshForwarded?: boolean;
  instance?: number;
}): void => {
  const apiBaseUrl = options.apiBaseUrl.trim();
  const previousApiBaseUrl = untracked(getRuntimeApiBaseUrl);
  const previousRuntimeKey = untracked(getRuntimeKey);
  const key = options.runtimeKey?.trim() || normalizeRuntimeUrlKey(apiBaseUrl);
  const runtimeChanged = key !== previousRuntimeKey;
  const sshForwarded = options.sshForwarded ?? (apiBaseUrl === previousApiBaseUrl && key === previousRuntimeKey && isSshForwardedRuntime());
  const detail = { apiBaseUrl, previousApiBaseUrl, runtimeKey: key, previousRuntimeKey, privateRelay: Boolean(options.relay) };
  announce(WILL_CHANGE_EVENT, willChange, detail);
  const instance = options.instance ?? activeInstance;
  const instanceChanged = runtimeChanged || instance !== activeInstance;
  if (instanceChanged) {
    activeInstance = instance;
    instanceGeneration += 1;
    for (const end of [...instanceEnded]) end();
  }
  activeSshForwarded = sshForwarded;
  endpoint.set({ apiBaseUrl, runtimeKey: key });
  shareWithOpaqueFrame(apiBaseUrl);
  filesBaseUrl = options.filesBaseUrl ?? (apiBaseUrl === previousApiBaseUrl ? filesBaseUrl : "");
  configureRuntimeUrlResolver({ apiBaseUrl: filesBaseUrl || apiBaseUrl, realtimeBaseUrl: apiBaseUrl });
  setRuntimeAuthEndpoint({ apiBaseUrl, clientToken: options.clientToken, requestHeaders: options.requestHeaders, runtimeChanged: instanceChanged });
  void refreshRuntimeUrlAuthToken().catch(() => {});
  announce(CHANGED_EVENT, changed, detail);
};

function announce(type: string, listeners: Set<RuntimeListener>, detail: RuntimeEndpointChangedDetail) {
  const host = hostWindow();
  if (host) host.dispatchEvent(new CustomEvent(type, { detail }));
  else for (const listener of [...listeners]) listener(detail);
}

function listen(type: string, listeners: Set<RuntimeListener>, callback: RuntimeListener): () => void {
  const host = hostWindow();
  if (!host) {
    listeners.add(callback);
    return () => listeners.delete(callback);
  }
  const listener = (event: RuntimeEvent) => {
    const key = getRuntimeKey();
    callback(event.detail ?? { apiBaseUrl: getRuntimeApiBaseUrl(), previousApiBaseUrl: "", runtimeKey: key, previousRuntimeKey: "" });
  };
  host.addEventListener(type, listener);
  return () => host.removeEventListener(type, listener);
}

export const subscribeRuntimeInstanceEnded = (callback: () => void): (() => void) => {
  instanceEnded.add(callback);
  return () => instanceEnded.delete(callback);
};

export const subscribeRuntimeEndpointWillChange = (callback: RuntimeListener): (() => void) => listen(WILL_CHANGE_EVENT, willChange, callback);

export const subscribeRuntimeEndpointChanged = (callback: RuntimeListener): (() => void) => listen(CHANGED_EVENT, changed, callback);
