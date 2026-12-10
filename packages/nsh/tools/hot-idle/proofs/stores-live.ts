import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

export const STORE_READS_KEY = "hot-idle-store-reads";

const reads: Record<string, number> = {};

const count = (name: string) => {
  reads[name] = (reads[name] ?? 0) + 1;
};

for (const [name, store] of [
  ["useUIStore", useUIStore],
  ["useConfigStore", useConfigStore],
  ["useSessionUIStore", useSessionUIStore],
  ["useGlobalSessionsStore", useGlobalSessionsStore],
  ["useProjectsStore", useProjectsStore],
] as const) {
  count(name);
  store.getState();
  store.subscribe(() => count(name));
}
