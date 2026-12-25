import type { TrackerAPI, TrackerAuthStatus } from "@/lib/api/types";

export const AUTHORIZATION_WATCH_MS = 3 * 60_000;
export const AUTHORIZATION_POLL_MS = 1_500;
export const COPIED_MS = 1_500;

type AuthStatus = TrackerAuthStatus & { error?: string };
export type TrackerAuthAccess = {
  entry: { status: AuthStatus | null; isLoading: boolean; hasChecked: boolean };
  current: () => AuthStatus | null;
  refreshStatus: (trackers: TrackerAPI | undefined, provider: string, options?: { force?: boolean }) => Promise<AuthStatus | null>;
  setStatus: (provider: string, status: AuthStatus | null) => void;
};

type AccountSnapshot = { connected: boolean; ids: string; currentId: string; signInTimes: string };

export function snapshotAccounts(status: TrackerAuthStatus | null): AccountSnapshot {
  const accounts = status?.accounts ?? [];
  const current = accounts.find((entry) => entry.current);
  return {
    connected: Boolean(status?.connected),
    ids: accounts.map((entry) => entry.id).slice().sort().join(","),
    currentId: current?.id || (status?.connected ? status.account?.id : "") || "",
    signInTimes: accounts.map((entry) => `${entry.id}:${entry.authorizedAt ?? 0}`).sort().join(","),
  };
}

export function authorizationCompleted(previous: AccountSnapshot, next: AccountSnapshot): boolean {
  if (!next.connected) return false;
  if (!previous.connected) return true;
  return next.ids !== previous.ids || next.currentId !== previous.currentId || next.signInTimes !== previous.signInTimes;
}

export const typedOrigin = (value: string): string | null => {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
};
export const NO_AUTH: TrackerAuthAccess = {
  entry: { status: null, isLoading: false, hasChecked: false },
  current: () => null,
  refreshStatus: async () => null,
  setStatus: () => undefined,
};
