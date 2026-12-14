import { useSessionUIStore } from "@/sync/session-ui-store";

export function openChildInMainChat(directory: string | null, childId: string, childDirectory?: string): void {
  if (!directory) return;
  useSessionUIStore.getState().setCurrentSession(childId, childDirectory || directory);
}
