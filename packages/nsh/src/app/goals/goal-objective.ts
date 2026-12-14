import { computed, effect, signal, type Accessor } from "nsh";

import { fetchGoalObjectiveContent } from "@/lib/goalObjectiveFiles";
import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";

import { getRuntimeApiBaseUrl, getRuntimeKey } from "../../state/runtime-switch";

export function observeGoalObjective(sessionId: Accessor<string | null>, goal: Accessor<SessionGoalPayload | null>) {
  const fileKey = computed(() => {
    const id = sessionId();
    const current = goal();
    return id && current?.objectiveFile
      ? JSON.stringify([getRuntimeKey(), getRuntimeApiBaseUrl(), id, current.id, current.updatedAt])
      : null;
  });
  const fetched = signal<{ key: string; content: string | null } | null>(null);
  effect(() => {
    const key = fileKey();
    const id = sessionId();
    if (!key || !id) return;
    let cancelled = false;
    void fetchGoalObjectiveContent(id).then((content) => {
      if (!cancelled) fetched.set({ key, content });
    });
    return () => { cancelled = true; };
  });
  return () => {
    const held = fetched();
    return held && held.key === fileKey() ? held.content : null;
  };
}
