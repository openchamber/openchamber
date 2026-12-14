import type { UsageProviderGroup } from "@/components/usage/usageGroups";
import type { Message } from "@/lib/opencode/model";
import type { ProviderResult, UsageWindow } from "@/types";

const unit = "mobile-session-metadata";
export const fixtureProviderId = "fixture-provider";

export type MetadataState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  open: boolean;
  limit: number;
  total?: number;
  compacted?: boolean;
  draft?: boolean;
  quota?: "loading" | "ready" | "stale" | "error";
  machineId: string;
  directory: string;
};

const state = (index: number, name: string, patch: Partial<MetadataState> = {}): MetadataState => {
  const machineId = index.toString(16).padStart(12, "0");
  return { id: `${unit}-${name}`, width: 380, direction: "ltr", open: true, limit: 0, machineId, directory: `/nodes/${machineId}/workspace`, ...patch };
};

export const mobileSessionMetadataStates: readonly MetadataState[] = [
  state(1, "closed", { open: false, limit: 100_000, total: 34_000 }),
  state(2, "empty"),
  state(3, "pending", { limit: 100_000 }),
  state(4, "draft", { limit: 100_000, total: 60_000, draft: true }),
  state(5, "compacted", { limit: 100_000, compacted: true }),
  state(6, "warn", { limit: 100_000, total: 78_400 }),
  state(7, "critical", { limit: 100_000, total: 108_000, width: 230, direction: "rtl" }),
  state(8, "loading", { quota: "loading" }),
  state(9, "usage", { quota: "ready" }),
  state(10, "stale", { quota: "stale" }),
  state(11, "error", { quota: "error" }),
];

export const usageWindow: UsageWindow = {
  usedPercent: 25,
  remainingPercent: 75,
  windowSeconds: 3600,
  resetAfterSeconds: null,
  resetAt: null,
  resetAtFormatted: null,
  resetAfterFormatted: null,
};
export const quotaFailure = "The provider could not be reached";

export function quotaResult(state: MetadataState): ProviderResult[] {
  if (!state.quota || state.quota === "loading") return [];
  const error = state.quota === "error";
  return [{
    providerId: "codex",
    providerName: "Codex",
    configured: true,
    ok: !error,
    error: error ? quotaFailure : undefined,
    fetchedAt: 1,
    usage: error ? null : { windows: { "1h": usageWindow } },
  }];
}

export function quotaGroups(state: MetadataState): UsageProviderGroup[] {
  return quotaResult(state).map((result) => ({
    providerId: result.providerId,
    providerName: result.providerName,
    providers: [],
    rows: result.usage ? [{ key: "window-1h", label: "1h", window: usageWindow }] : [],
    status: result.error ?? null,
  }));
}

export function fixtureMessages(state: MetadataState): Message[] {
  const reading: Message[] = state.total === undefined ? [] : [{
    id: `${state.id}-assistant`,
    sessionID: state.id,
    role: "assistant",
    time: { created: 1, completed: 2 },
    providerID: fixtureProviderId,
    modelID: state.id,
    agent: "build",
    tokens: { input: state.total, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }];
  if (!state.compacted) return reading;
  return [{
    id: `${state.id}-compaction`,
    sessionID: state.id,
    role: "compaction",
    time: { created: 3 },
    status: "completed",
    reason: "manual",
    summary: "",
  }];
}
