import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { browserPreviewAvailable } from "../../lib/browser/preview-availability";
import { select, snapshot } from "../../state/bind";

export function closeUnavailableBrowserTabs(directoryKey: Accessor<string>) {
  if (browserPreviewAvailable) return;
  const panel = select(useUIStore, (state) => state.contextPanelByDirectory[directoryKey()]);
  effect(() => {
    const key = directoryKey();
    const tabs = (panel()?.tabs ?? []).filter((tab) => tab.mode === "browser").map((tab) => tab.id);
    if (tabs.length > 0) untracked(() => snapshot(useUIStore).closeContextPanelTabs(key, tabs));
  });
}
