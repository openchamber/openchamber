import React from "react";
import type { Accessor } from "nsh";
import { useUsageHistoryStore } from "@/components/views/usage/usageHistoryStore";
import { isSameLocalDay } from "@/components/views/usage/usageStatsModel";
import {
  selectUsageStatsEntry,
  selectUsageToolsEntry,
  useTodayRollover,
  useUsageRangeStore,
  useUsageStatsStore,
} from "@/components/views/usage/usageStatsStore";
import { useUsageHistoryOnOpen } from "@/hooks/useUsageHistoryOnOpen";
import { resolveUsageProjectID } from "@/lib/opencode/session-stats";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { resolveModelMetadata } from "@/stores/config/metadata";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { formatDateTimeForPreference, formatTimeForPreference } from "../lib/timeFormat";
import { useHook } from "../state/hooks/use-hook";

function useHistoryProjectID(directory: string | null): string | null {
  const runtimeKey = getRuntimeKey();
  const [resolution, setResolution] = React.useState<{ runtimeKey: string; directory: string; id: string } | null>(null);
  React.useEffect(() => {
    setResolution(null);
    if (!directory) return undefined;
    let current = true;
    void resolveUsageProjectID(directory).then((id) => {
      if (current) setResolution({ runtimeKey, directory, id });
    }, () => undefined);
    return () => { current = false; };
  }, [runtimeKey, directory]);
  return resolution?.runtimeKey === runtimeKey && resolution.directory === directory ? resolution.id : null;
}

export function usageStatsData(projectDirectory: Accessor<string | null>) {
  return useHook(() => {
    const directory = projectDirectory();
    const range = useUsageRangeStore((state) => state.range);
    const lastCustom = useUsageRangeStore((state) => state.lastCustom);
    const choosePreset = useUsageRangeStore((state) => state.choosePreset);
    const applyCustom = useUsageRangeStore((state) => state.applyCustom);
    const request = React.useMemo(() => ({ range, projectDirectory: directory }), [range, directory]);
    const entry = useUsageStatsStore((store) => selectUsageStatsEntry(store, request));
    const toolsEntry = useUsageStatsStore((store) => selectUsageToolsEntry(store, request));
    const toolsRequested = useUsageStatsStore((store) => store.toolsRequested);
    const { load, loadTools } = useUsageStatsStore.getState();

    const loadReport = React.useCallback(() => { void load(request); }, [load, request]);
    React.useLayoutEffect(() => {
      loadReport();
    }, [loadReport, entry]);
    useTodayRollover(range === "1d", loadReport);

    const hasReport = Boolean(entry?.stats);
    React.useEffect(() => {
      if (toolsRequested && hasReport) void loadTools(request);
    }, [hasReport, loadTools, request, toolsRequested]);

    const refreshHistory = useUsageHistoryOnOpen(true);
    const history = useUsageHistoryStore((state) => state.entry);
    const opencodeProjectID = useHistoryProjectID(directory);
    const modelsMetadata = useConfigStore((state) => state.modelsMetadata);
    const providers = useConfigStore((state) => state.providers);
    const modelCost = React.useCallback(
      (providerID: string, modelID: string) => resolveModelMetadata(modelsMetadata, providers, providerID, modelID)?.cost,
      [modelsMetadata, providers],
    );
    const timeFormat = useUIStore((state) => state.timeFormatPreference);
    const formatTimestamp = (timestamp: number) => isSameLocalDay(timestamp, Date.now())
      ? formatTimeForPreference(timestamp, timeFormat)
      : formatDateTimeForPreference(timestamp, timeFormat, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

    return {
      range,
      lastCustom,
      choosePreset,
      applyCustom,
      entry,
      refresh: () => { void load(request, { force: true }); },
      tools: { entry: toolsEntry, load: () => { void loadTools(request, { force: true }); } },
      refreshHistory: () => { void refreshHistory(); },
      history: { entry: history, opencodeProjectID, modelCost, formatSavedTime: formatTimestamp },
      formatUpdatedAt: formatTimestamp,
    };
  });
}
