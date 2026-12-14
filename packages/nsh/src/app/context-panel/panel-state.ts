import { getRelativePathLabel } from "@/components/layout/contextPanelPaths";
import { getSessionIDFromDedupeKey } from "@/components/layout/contextPanelSessionTitles";
import { browserUrlLabel } from "@/lib/browser/url";
import { getDisambiguatingFolders } from "@/lib/path-utils";
import { isPluginContextPanelMode, machinePluginOf, pluginIdFromMode } from "@/lib/surfaces/modes";
import type { ContextPanelMode, PluginContextPanelMode } from "@/lib/surfaces/modes";
import { CONTEXT_SURFACES } from "@/lib/surfaces/registry";
import type { ContextSurfaceDescriptor } from "@/lib/surfaces/registry";
import type { useGuestsStore } from "@/lib/guests/store";
import type { ContextPanelTab } from "@/stores/ui/types";
import { isTrackerBranchTab } from "@/stores/useUIStore";

import { t, translate } from "../../lib/i18n";

export type GuestLabels = {
  guests: ReturnType<typeof useGuestsStore.getState>["guests"];
  surfaces: readonly ContextSurfaceDescriptor[];
};

export const TAB_LABEL_MAX_CHARS = 24;

const guestPanelLabel = (mode: PluginContextPanelMode, labels: GuestLabels): string | undefined => (
  machinePluginOf(mode)
    ? labels.surfaces.find((surface) => surface.mode === mode)?.label
    : labels.guests.find((guest) => guest.id === pluginIdFromMode(mode))?.name
);

export function modeLabel(mode: ContextPanelMode, labels: GuestLabels): string {
  if (isPluginContextPanelMode(mode)) return guestPanelLabel(mode, labels) ?? t("contextRail.surface.plugin");
  return translate(CONTEXT_SURFACES.find((surface) => surface.mode === mode)?.labelKey ?? "contextPanel.mode.context");
}

const fileName = (path: string | null): string | null => {
  const normalized = path?.replace(/\\/g, "/").trim();
  if (!normalized) return null;
  return normalized.split("/").filter(Boolean).at(-1) ?? normalized;
};

export function tabLabel(tab: ContextPanelTab, titles: ReadonlyMap<string, string>, labels: GuestLabels): string {
  if (tab.mode === "chat") {
    const id = getSessionIDFromDedupeKey(tab.dedupeKey);
    return (id ? titles.get(id) : undefined) || tab.sessionTitleFallback?.trim() || t("contextPanel.mode.chat");
  }
  if (tab.mode === "browser") return browserUrlLabel(tab.targetPath ?? "") || tab.label || t("contextPanel.mode.browser");
  if (tab.label) return tab.label;
  if (tab.mode === "file") return fileName(tab.targetPath) || t("contextPanel.mode.files");
  if (tab.mode === "diff") return t("contextPanel.mode.diff");
  return modeLabel(tab.mode, labels);
}

const truncate = (value: string): string => (
  value.length <= TAB_LABEL_MAX_CHARS ? value : `${value.slice(0, TAB_LABEL_MAX_CHARS - 3)}...`
);

export type TabText = {
  id: string;
  label: string;
  title: string;
  labelFolder?: string;
  closable: boolean;
  preview: boolean;
};
export function modeTabs(tabs: readonly ContextPanelTab[], active: ContextPanelTab | null): ContextPanelTab[] {
  if (!active) return [];
  const own = tabs.filter((tab) => tab.mode === active.mode);
  return active.mode === "pr" ? [...own.filter(isTrackerBranchTab), ...own.filter((tab) => !isTrackerBranchTab(tab))] : own;
}

export function tabTexts(
  tabs: readonly ContextPanelTab[],
  directory: string,
  titles: ReadonlyMap<string, string>,
  labels: GuestLabels,
  trackerBranch: string | null,
): TabText[] {
  const folders = getDisambiguatingFolders(tabs
    .filter((tab) => tab.mode === "file")
    .map((tab) => getRelativePathLabel(tab.targetPath, directory)));
  return tabs.map((tab) => {
    const branchTab = isTrackerBranchTab(tab);
    const raw = branchTab ? trackerBranch || t("contextPanel.tracker.branchTab") : tabLabel(tab, titles, labels);
    const path = getRelativePathLabel(tab.targetPath, directory);
    return {
      id: tab.id,
      label: truncate(raw),
      title: path ? `${raw}: ${path}` : raw,
      labelFolder: tab.mode === "file" ? folders.get(path) : undefined,
      closable: !branchTab,
      preview: tab.preview,
    };
  });
}
