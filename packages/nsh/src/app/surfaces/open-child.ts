import { context } from "nsh";

import { useSessionUIStore } from "@/sync/session-ui-store";
import { useUIStore } from "@/stores/useUIStore";

export const ChildOpensHere = context<((sessionId: string) => void) | null>(null);

export function openChildSession(directory: string | null, childId: string, label: string, childDirectory?: string): void {
  if (!directory) return;
  const ui = useUIStore.getState();
  if (ui.isMobile) {
    void useSessionUIStore.getState().setCurrentSession(childId, childDirectory || directory);
    return;
  }
  ui.openContextPanelTab(directory, {
    mode: "chat",
    dedupeKey: `session:${childId}`,
    label,
    sessionTitleFallback: label,
    readOnly: true,
    targetDirectory: childDirectory && childDirectory !== directory ? childDirectory : null,
  });
}
