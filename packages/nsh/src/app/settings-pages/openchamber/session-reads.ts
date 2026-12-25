import { effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { opencodeClient } from "@/lib/opencode/client";
import { fetchOpenCodeCompatibility } from "@/lib/opencode/compatibility";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";

import { heldPerDirectory } from "../../../host/held-answer";
import { select } from "../../../state/bind";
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
