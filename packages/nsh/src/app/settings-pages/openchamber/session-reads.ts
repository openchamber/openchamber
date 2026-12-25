import { cleanup, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";
import { opencodeClient } from "@/lib/opencode/client";
import { fetchOpenCodeCompatibility } from "@/lib/opencode/compatibility";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { useUIStore } from "@/stores/useUIStore";
import { inWorkKeepsSessions } from "@/sync/session-retention";

import { heldPerDirectory } from "../../../host/held-answer";
import { afterPageShows } from "../../../host/open-reads";
import { memo, select } from "../../../state/bind";
import { useHook } from "../../../state/hooks/use-hook";
import type { CompactionChange, CompactionSettingsProps, LoadedCompaction } from "../../../ui/compaction-settings";
import type { SessionWarmingModeFieldProps, WarmingConfig } from "../../../ui/session-warming-mode-field";

const callableSchema = z.object({ authenticatedProviders: z.array(z.string().nullable().catch(null)) });
const heldProviders = heldPerDirectory<string[]>();
const heldCompaction = heldPerDirectory<LoadedCompaction>();
const heldWarming = heldPerDirectory<WarmingConfig>();

async function readCallableProviders(directory: string): Promise<string[]> {
  const url = directory ? `/api/small-model?directory=${encodeURIComponent(directory)}` : "/api/small-model";
  const response = await runtimeFetch(url, { method: "GET", headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return callableSchema.parse(await response.json()).authenticatedProviders.filter((id) => id !== null);
}

export function callableProviders(): Accessor<string[] | undefined> {
  const ids = signal<string[] | undefined>(undefined);
  const catalog = select(useConfigStore, (state) => state.providers);
  const directory = select(useDirectoryStore, (state) => state.currentDirectory);
  effect(() => {
    catalog();
    const target = directory() ?? "";
    return untracked(() => heldProviders.of(target).follow(() => readCallableProviders(target), (next) => {
      if (next.join("\n") !== ids()?.join("\n") || !ids()) ids.set(next);
    }, () => {}));
  });
  return ids;
}

type SessionCleanup = ReturnType<typeof useSessionAutoCleanup>;
let lastCleanup: { runtime: string; rule: string; candidates: SessionCleanup["candidates"] } | null = null;

export function sessionCleanup(): Accessor<SessionCleanup> {
  const runtime = getRuntimeKey();
  const sameRuntime = () => untracked(getRuntimeKey) === runtime;
  const known = lastCleanup?.runtime === runtime ? lastCleanup : null;
  const rule = select(useUIStore, (state) => JSON.stringify([
    state.autoDeleteEnabled, state.autoDeleteAfterDays, state.sessionRetentionOnlyArchived, state.sessionRetentionAction, inWorkKeepsSessions(state),
  ]));
  const counting = signal(known === null);
  if (known) cleanup(afterPageShows(() => counting.set(true)));
  const live = useHook(() => useSessionAutoCleanup({ autoRun: false, enabled: counting() }));
  let counted = false;
  return memo(() => {
    const current = live();
    counted ||= counting() && current.status !== "loading";
    if (!counted) {
      return known?.rule === rule() && sameRuntime()
        ? { ...current, status: "ready", candidates: known.candidates }
        : { ...current, status: "loading" };
    }
    if (current.status === "ready" && sameRuntime()) lastCleanup = { runtime, rule: rule(), candidates: current.candidates };
    return current;
  });
}

const forgetConfig = () => {
  heldCompaction.forget();
  heldWarming.forget();
};

export const compaction = (directory: string): CompactionSettingsProps => ({
  held: heldCompaction.of(directory),
  loadConfig: () => opencodeClient.getConfig(directory),
  fetchOpenCodeVersion: async () => (await fetchOpenCodeCompatibility()).version ?? null,
  writeCompaction: (change: CompactionChange) => runtimeFetch("/api/config/compaction", {
    method: "PUT",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(change),
  }).finally(forgetConfig),
});

export const warmingConfig = (directory: string): SessionWarmingModeFieldProps => ({
  held: heldWarming.of(directory),
  readConfig: () => opencodeClient.getConfig(directory),
  onSetMode: (mode) => useSessionWarmingStore.getState().setMode(mode).finally(forgetConfig),
  onSetMinutes: (scope, minutes) => useSessionWarmingStore.getState().setMinutes(scope, minutes).finally(forgetConfig),
});
