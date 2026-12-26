import { updateDesktopSettings } from "@/lib/persistence";
import { shortcutRegistry, type ShortcutHandler } from "@/lib/shortcuts/registry";
import type { ShortcutActionId } from "@/lib/shortcuts/schema";
import { resolveSidebarGrouping, useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { useUIStore } from "@/stores/useUIStore";

const PROJECT_SORTS = ["manual", "a-z", "z-a", "date-added", "recent"] as const;

const display = () => useSessionDisplayStore.getState();

const DISPLAY_SHORTCUTS = {
  toggle_chats_section: () => {
    const next = !display().showChatsSection;
    display().setShowChatsSection(next);
    void updateDesktopSettings({ sidebarShowChatsSection: next });
  },
  toggle_pinned_section: () => {
    const next = !display().showPinnedSection;
    display().setShowPinnedSection(next);
    void updateDesktopSettings({ sidebarShowPinnedSection: next });
  },
  toggle_work_section: () => {
    if (!useUIStore.getState().sessionWorkEnabled) return false;
    const next = !display().showWorkSection;
    display().setShowWorkSection(next);
    void updateDesktopSettings({ sidebarShowWorkSection: next });
  },
  toggle_detailed_rows: () => {
    const next = !display().detailedZoneRows;
    display().setDetailedZoneRows(next);
    void updateDesktopSettings({ sidebarDetailedZoneRows: next });
  },
  toggle_list_grouping: () => {
    const next = resolveSidebarGrouping(display()) === "time" ? "project" : "time";
    display().setSidebarGrouping(next);
    void updateDesktopSettings({ sidebarGrouping: next });
  },
  toggle_project_display: () => {
    if (resolveSidebarGrouping(display()) === "time") return false;
    const next = display().projectDisplayMode === "single" ? "all" : "single";
    display().setProjectDisplayMode(next);
    void updateDesktopSettings({ sidebarProjectDisplayMode: next });
  },
  cycle_project_sort: () => {
    if (resolveSidebarGrouping(display()) === "time") return false;
    const next = PROJECT_SORTS[(PROJECT_SORTS.indexOf(display().projectSortOrder) + 1) % PROJECT_SORTS.length];
    display().setProjectSortOrder(next);
    void updateDesktopSettings({ sidebarProjectSortOrder: next });
  },
  toggle_selection_mode: () => {
    useSessionMultiSelectStore.getState().toggleMode();
  },
} satisfies Partial<Record<ShortcutActionId, () => boolean | void>>;

export function registerSidebarDisplayShortcuts(isVisible: () => boolean): () => void {
  const stops = Object.entries(DISPLAY_SHORTCUTS).map(([id, run]) => {
    const handler: ShortcutHandler = () => (isVisible() ? run() : false);
    // SAFETY: the keys of DISPLAY_SHORTCUTS are checked against ShortcutActionId above.
    return shortcutRegistry.register(id as ShortcutActionId, handler);
  });
  return () => stops.forEach((stop) => stop());
}
