import type { Accessor } from "nsh";
import { useShallow } from "zustand/shallow";

import { openClassificationProviders, useClassifierSourceName } from "@/components/sections/classification/classifierSources";
import { useCallableModelProviders } from "@/hooks/useCallableModelProviders";
import { useChatsRoot } from "@/hooks/useChatsRoot";
import { useManagedByText } from "@/hooks/useManagedByText";
import { useSessionAutoCleanup } from "@/hooks/useSessionAutoCleanup";
import { fetchOpenCodeCompatibility } from "@/lib/opencode/compatibility";
import { updateDesktopSettings } from "@/lib/persistence";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useAgentsStore } from "@/stores/useAgentsStore";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { selectSafetyNetAvailable, useRoutingStore } from "@/stores/useRoutingStore";
import { selectSessionCostSettings, useSessionCostSettingsStore, writeSessionCostSettings } from "@/stores/useSessionCostSettingsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionWarmingStore } from "@/stores/useSessionWarmingStore";
import { useSelectionStore } from "@/sync/selection-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { resetRetentionClock } from "@/sync/session-retention";
import { resetSessionWorkAutoDoneCooldown, SESSION_WORK_AUTO_DONE_DAY_OPTIONS } from "@/sync/session-work-auto-done";

import { select } from "../../../state/bind";
import { useHook } from "../../../state/hooks/use-hook";
import type { CompactionChange } from "../../../ui/compaction-settings";
import type { OpenChamberChildSettings } from "../../../ui/open-chamber-page";

const fetchOpenCodeVersion = async () => (await fetchOpenCodeCompatibility()).version ?? null;
const writeCompaction = (change: CompactionChange) => runtimeFetch("/api/config/compaction", {
  method: "PUT",
  headers: { "Content-Type": "application/json", Accept: "application/json" },
  body: JSON.stringify(change),
});

export function sessionsData(): Accessor<OpenChamberChildSettings> {
  const chatsRoot = useHook(() => useChatsRoot());
  const callable = useHook(() => useCallableModelProviders());
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const ownModel = select(useSelectionStore, (state) => {
    const id = currentSessionId();
    return Boolean(id && state.getSessionModelSelection(id));
  });
  const ownAgent = select(useSelectionStore, (state) => {
    const id = currentSessionId();
    return Boolean(id && state.getSessionAgentSelection(id));
  });
  const jevAvailable = select(useRoutingStore, selectSafetyNetAvailable);
  const classifierEffective = select(useRoutingStore, (state) => state.classifier?.effective ?? null);
  const classifierProviderName = useHook(() => useClassifierSourceName(classifierEffective()));
  const allowedPermissionModes = select(useEnterprisePolicyStore, (state) => state.permissionModes);
  const permissionModeForced = select(useEnterprisePolicyStore, (state) => state.permissionDefaultMode !== null);
  const managedByText = useHook(() => useManagedByText());
  const showChats = select(useSessionDisplayStore, (state) => state.showChatsSection);
  const showSubagents = select(useSessionDisplayStore, (state) => state.showSubagentSessions);
  const cost = useHook(() => useSessionCostSettingsStore(useShallow(selectSessionCostSettings)));
  const cleanup = useHook(() => useSessionAutoCleanup({ autoRun: false }));
  const warmingStatus = select(useSessionWarmingStore, (state) => state.status);
  const warmingEnabled = select(useSessionWarmingStore, (state) => state.enabled);
  const warmingMinutes = select(useSessionWarmingStore, (state) => state.minutes);
  return () => ({
    defaults: {
      isVSCode: false,
      chatsRoot: chatsRoot(),
      sessionHasOwnModel: ownModel(),
      sessionHasOwnAgent: ownAgent(),
      callableProviderIds: callable() ?? [],
      permissionMode: {
        safetyAvailable: jevAvailable(),
        classifierProviderName: classifierProviderName(),
        allowedPermissionModes: allowedPermissionModes(),
        permissionModeForced: permissionModeForced(),
        managedByText: managedByText(),
        openClassificationProviders,
        selectAgent: (agentName) => useAgentsStore.getState().setSelectedAgent(agentName),
      },
    },
    sessionWork: {
      jevAvailable: jevAvailable(),
      showChatsSection: showChats(),
      setShowChatsSection: (show) => useSessionDisplayStore.getState().setShowChatsSection(show),
      showSubagentSessions: showSubagents(),
      setShowSubagentSessions: (show) => useSessionDisplayStore.getState().setShowSubagentSessions(show),
      autoDoneDayOptions: SESSION_WORK_AUTO_DONE_DAY_OPTIONS,
      resetAutoDoneCooldown: resetSessionWorkAutoDoneCooldown,
    },
    sessionCost: {
      sessionCostSettings: cost(),
      saveSessionCostSettings: (changes) => {
        writeSessionCostSettings(changes);
        void updateDesktopSettings(changes);
      },
    },
    sessionRetention: {
      cleanup: cleanup(),
      resetRetentionClock,
    },
    sessionContext: {
      isVSCode: false,
      compaction: { fetchOpenCodeVersion, writeCompaction },
      warming: {
        perSessionStatus: warmingStatus(),
        perSessionEnabled: warmingEnabled(),
        perSessionMinutes: warmingMinutes(),
        onSetMode: (mode) => useSessionWarmingStore.getState().setMode(mode),
        onSetMinutes: (scope, minutes) => useSessionWarmingStore.getState().setMinutes(scope, minutes),
      },
    },
  });
}
