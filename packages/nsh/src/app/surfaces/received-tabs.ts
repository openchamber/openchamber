import { normalizeContextPanelDirectoryKey, useUIStore } from "@/stores/useUIStore";

const pagesTab = (receivedId: string, title: string) => ({ mode: "pages" as const, targetPath: receivedId, dedupeKey: receivedId, label: title });

export function openReceivedPageTab(directory: string | null, receivedId: string, title: string): void {
  if (!directory) return;
  useUIStore.getState().openContextPanelTab(directory, pagesTab(receivedId, title));
}

export function renameReceivedPageTab(directory: string | null, receivedId: string, title: string | null): void {
  if (!directory || !title) return;
  const state = useUIStore.getState();
  const tabs = state.contextPanelByDirectory[normalizeContextPanelDirectoryKey(directory)]?.tabs ?? [];
  const tab = tabs.find((entry) => entry.mode === "pages" && entry.targetPath === receivedId);
  if (!tab || tab.label === title) return;
  state.openContextPanelTab(directory, pagesTab(receivedId, title), { reveal: false });
}
