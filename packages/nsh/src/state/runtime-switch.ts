import { signal, untracked } from "nsh";

export type RuntimeEndpointChangedDetail = {
  apiBaseUrl: string;
  previousApiBaseUrl: string;
  runtimeKey: string;
  previousRuntimeKey: string;
  privateRelay?: boolean;
};

type RuntimeListener = (detail: RuntimeEndpointChangedDetail) => void;

export const MOBILE_DISCONNECTED_RUNTIME_KEY = "mobile-disconnected";
const UNINITIALIZED_RUNTIME_KEY = "url:default";

const endpoint = signal({ apiBaseUrl: "", runtimeKey: "" });
let instanceGeneration = 0;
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

export const getRuntimeApiBaseUrl = (): string => endpoint().apiBaseUrl;

export const isSshForwardedRuntime = (): boolean => activeSshForwarded ?? false;

export const getRuntimeKey = (): string => {
  const { apiBaseUrl, runtimeKey } = endpoint();
  return runtimeKey || normalizeRuntimeUrlKey(apiBaseUrl);
};

export const captureRuntimeInstance = (): (() => boolean) => {
  const generation = instanceGeneration;
  const key = getRuntimeKey();
  return () => generation === instanceGeneration && key === getRuntimeKey();
};

export const initializeRuntimeEndpoint = (options: { apiBaseUrl?: string | null; runtimeKey?: string | null } = {}): void => {
  const current = untracked(endpoint);
  if (current.apiBaseUrl || current.runtimeKey) return;
  const apiBaseUrl = options.apiBaseUrl?.trim() ?? "";
  if (!apiBaseUrl) return;
  endpoint.set({ apiBaseUrl, runtimeKey: options.runtimeKey?.trim() || normalizeRuntimeUrlKey(apiBaseUrl) });
};

export const switchRuntimeEndpoint = (options: {
  apiBaseUrl: string;
  clientToken?: string | null;
  runtimeKey?: string | null;
  requestHeaders?: Record<string, string> | null;
  relay?: unknown;
  sshForwarded?: boolean;
}): void => {
  const apiBaseUrl = options.apiBaseUrl.trim();
  const previousApiBaseUrl = untracked(getRuntimeApiBaseUrl);
  const previousRuntimeKey = untracked(getRuntimeKey);
  const key = options.runtimeKey?.trim() || normalizeRuntimeUrlKey(apiBaseUrl);
  const runtimeChanged = key !== previousRuntimeKey;
  const sshForwarded = options.sshForwarded ?? (apiBaseUrl === previousApiBaseUrl && key === previousRuntimeKey && isSshForwardedRuntime());
  const detail = { apiBaseUrl, previousApiBaseUrl, runtimeKey: key, previousRuntimeKey, privateRelay: Boolean(options.relay) };
  for (const listener of [...willChange]) listener(detail);
  if (runtimeChanged) instanceGeneration += 1;
  activeSshForwarded = sshForwarded;
  endpoint.set({ apiBaseUrl, runtimeKey: key });
  for (const listener of [...changed]) listener(detail);
};

export const subscribeRuntimeEndpointWillChange = (callback: RuntimeListener): (() => void) => {
  willChange.add(callback);
  return () => willChange.delete(callback);
};

export const subscribeRuntimeEndpointChanged = (callback: RuntimeListener): (() => void) => {
  changed.add(callback);
  return () => changed.delete(callback);
};
