import { createContext, useContext } from "react";
import { createStore, useStore } from "zustand";

import type { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";
import { useDeviceInfo as useRealDeviceInfo } from "@/lib/device";
import type { Session } from "@/lib/opencode/model";
import type { useGlobalSessionsStore as useRealGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { createPreferenceActions } from "@/stores/ui/preferenceActions";
import { useUIStore as useRealUIStore } from "@/stores/useUIStore";
import { RETENTION_KEEP_RECENT } from "@/sync/session-retention";

import {
  retentionFixtureResult,
  type RetentionState,
} from "../../../src/ui/session-retention-settings.states";

type Settings = ReturnType<typeof useRealUIStore.getState>;
type GlobalSessions = Pick<ReturnType<typeof useRealGlobalSessionsStore.getState>, "activeSessions" | "archivedSessions" | "status">;

export function retentionFixtureStores(state: RetentionState) {
  const settings = createStore<Settings>()((set, get, store) => ({
    ...useRealUIStore.getInitialState(),
    ...createPreferenceActions(set, get, store),
    autoDeleteAfterDays: state.days,
    autoDeleteEnabled: state.autoCleanup,
    autoDeleteLastRunAt: null,
    showDeletionDialog: state.deletionDialog,
    sessionRetentionAction: state.action,
    sessionRetentionOnlyArchived: state.onlyArchived,
    sessionRetentionIncludeInWork: state.includeInWork,
    sessionWorkEnabled: state.workEnabled,
  }));
  const old = Date.now() - 400 * 86_400_000;
  const sessions: Session[] = state.eligible === 0 ? [] : Array.from(
    { length: RETENTION_KEEP_RECENT + state.eligible },
    (_, index) => ({
      id: `${state.id}-${index}`,
      title: state.id,
      projectID: "retention-fixture",
      directory: "/retention-fixture",
      cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: old, updated: old, archived: state.onlyArchived ? old : undefined },
    }),
  );
  const global = createStore<GlobalSessions>(() => ({
    status: state.status,
    activeSessions: state.onlyArchived ? [] : sessions,
    archivedSessions: state.onlyArchived ? sessions : [],
  }));
  const run = createStore(() => ({ isRunning: state.running }));
  const runCleanup: ReturnType<typeof useSessionAutoCleanup>["runCleanup"] = () =>
    retentionFixtureResult(state.outcome, settings.getState().sessionRetentionAction);
  return { settings, global, run, runCleanup, mobile: state.mobile };
}

export const RetentionFixtureContext = createContext<ReturnType<typeof retentionFixtureStores> | null>(null);

function useFixture() {
  const stores = useContext(RetentionFixtureContext);
  if (!stores) throw new Error("Missing session retention fixture stores");
  return stores;
}

export function useUIStore<T>(selector: (value: Settings) => T): T {
  return useStore(useFixture().settings, selector);
}

export function useGlobalSessionsStore<T>(selector: (value: GlobalSessions) => T): T {
  return useStore(useFixture().global, selector);
}

export async function ensureGlobalSessionsLoaded() {}

export function useSessionRetentionRunStore<T>(selector: (value: { isRunning: boolean }) => T): T {
  return useStore(useFixture().run, selector);
}

export function useCleanupRunner() {
  return useFixture().runCleanup;
}

export function useDeviceInfo() {
  const device = useRealDeviceInfo();
  return { ...device, isMobile: useFixture().mobile };
}
