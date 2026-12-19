import { updateAgentMemory } from "@/lib/agentMemoryApi";
import type { AgentMemoryEntry, AgentMemoryScope } from "@/lib/agentMemoryApi";
import { useAgentMemoryStore } from "@/stores/useAgentMemoryStore";

import { captureRuntimeInstance } from "../state/runtime-switch";

let writes: Promise<unknown> = Promise.resolve();

function enqueue(write: (runtimeIsCurrent: () => boolean) => Promise<boolean>): Promise<boolean> {
  const runtimeIsCurrent = captureRuntimeInstance();
  const next = writes.then(() => runtimeIsCurrent() ? write(runtimeIsCurrent) : false);
  writes = next.catch(() => undefined);
  return next;
}

export const deleteMemoryEntry = (scope: AgentMemoryScope, memoryId: string, projectPath: string | null) =>
  enqueue(() => useAgentMemoryStore.getState().deleteEntry(scope, memoryId, projectPath));

export const undoMemoryDream = (scope: AgentMemoryScope, projectPath: string | null) =>
  enqueue(() => useAgentMemoryStore.getState().undoDream(scope, projectPath));

export const saveMemoryEntry = (scope: AgentMemoryScope, projectPath: string | null, memoryId: string, patch: { title?: string; body?: string }) =>
  enqueue(async (runtimeIsCurrent) => {
    try {
      const saved = await updateAgentMemory(scope, projectPath, memoryId, patch);
      const put = (entries: AgentMemoryEntry[]) => entries.map((entry) => entry.id === memoryId ? saved : entry);
      if (runtimeIsCurrent()) useAgentMemoryStore.setState((state) => scope === "global" ? { global: put(state.global) } : state.projectPath === projectPath ? { project: put(state.project) } : {});
      return true;
    } catch (error) {
      if (runtimeIsCurrent()) useAgentMemoryStore.setState({ error: error instanceof Error ? error.message : "Failed to save memory" });
      return false;
    }
  });
