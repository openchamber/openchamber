import { View, type JSX } from "nsh";

import { useUIStore } from "@/stores/useUIStore";
import type { ContextPanelTab } from "@/stores/ui/types";

import { t } from "../lib/i18n";

export type ContextFileTabDraftsOptions = {
  hasFileDraft?: (path: string) => boolean;
  closeFilesKeepingDrafts?: (paths: readonly string[], close: () => void) => void;
};

export function useContextFileTabDrafts(
  directoryKey: string,
  tabs: readonly ContextPanelTab[],
  options: ContextFileTabDraftsOptions = {},
) {
  const closeTabsKeepingDrafts = (tabIds: string[]) => {
    if (!directoryKey) return;
    const filePaths = tabs.flatMap((tab) => (
      tab.mode === "file" && tab.targetPath && tabIds.includes(tab.id) ? [tab.targetPath] : []
    ));
    const close = () => useUIStore.getState().closeContextPanelTabs(directoryKey, tabIds);
    if (options.closeFilesKeepingDrafts) {
      options.closeFilesKeepingDrafts(filePaths, close);
    } else if (filePaths.length === 0 || (options.hasFileDraft && !filePaths.some(options.hasFileDraft))) {
      close();
    }
  };

  const unsavedMark = (tab: ContextPanelTab, active = true): JSX.Element | undefined => (
    tab.mode === "file" && tab.targetPath && options.hasFileDraft?.(tab.targetPath)
      ? (
        <View
          testID={`use-context-file-tab-drafts-${tab.id}-mark`}
          role="image"
          accessibilityLabel={t("filesView.unsaved.title")}
          class={`me-1 size-1.5 shrink-0 rounded-full bg-current ${active ? "" : "text-muted-foreground group-hover:text-foreground"}`}
        />
      )
      : undefined
  );

  return { closeTabsKeepingDrafts, unsavedMark };
}
