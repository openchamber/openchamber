import type { AgentMemoryDream, AgentMemoryEntry } from "@/lib/agentMemoryApi";

export const MEMORY_PROJECT = "/workspace/openchamber";
export const MEMORY_VIEWED_AT = 1_767_000_000_000;

const entry = (id: string, title: string, body: string, type: AgentMemoryEntry["type"], createdAt: number, updatedAt: number, flagged?: boolean): AgentMemoryEntry => {
  const value: AgentMemoryEntry = { id, title, body, type, createdAt, updatedAt };
  if (flagged) value.flagged = true;
  return value;
};

export const memoryProjectEntries: AgentMemoryEntry[] = [
  entry("m1", "Run the gate before committing", "bun run check:changed -- --fast is the commit gate on personal branches.", "preference", MEMORY_VIEWED_AT + 1_000, MEMORY_VIEWED_AT + 1_000),
  entry("m2", "Composer lives in packages/ui", "The composer and its editor live in packages/ui/src/components/chat/composer; NSH ports it under src/ui/composer.", "fact", MEMORY_VIEWED_AT - 50_000, MEMORY_VIEWED_AT + 2_000),
  entry("m3", "Release notes format", "Release notes stay in changelog/unreleased.md and are written only when asked.", "reference", MEMORY_VIEWED_AT - 90_000, MEMORY_VIEWED_AT - 90_000, true),
];

export const memoryGlobalEntries: AgentMemoryEntry[] = [
  entry("g1", "Reply in Ukrainian", "Replies to the maintainer are in Ukrainian; repository text stays in English.", "preference", MEMORY_VIEWED_AT - 10_000, MEMORY_VIEWED_AT - 10_000),
];

export const memoryProjectDream: AgentMemoryDream = {
  finishedAt: Date.UTC(2026, 10, 14, 12),
  status: "done",
  merged: 2,
  removed: 1,
  rewritten: 0,
  undone: false,
  canUndo: true,
  toDocs: ["m3"],
};

export type MemorySectionState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: {
    projectPath: string | null;
    query: string;
    openMemoryId: string | null;
    split: boolean;
  };
};

const state = (id: string, props: Partial<MemorySectionState["props"]>, extra: { width?: number; height?: number; direction?: "ltr" | "rtl" } = {}): MemorySectionState => ({
  id,
  width: extra.width ?? 420,
  height: extra.height ?? 520,
  direction: extra.direction ?? "ltr",
  props: { projectPath: MEMORY_PROJECT, query: "", openMemoryId: null, split: false, ...props },
});

export const memorySectionStates: readonly MemorySectionState[] = [
  state("memory-list", {}),
  state("memory-no-match", { query: "zzzz" }),
  state("memory-no-project", { projectPath: null }),
  state("memory-view", { openMemoryId: "m2" }),
  state("memory-split", { split: true, openMemoryId: "m1" }, { width: 760 }),
  state("memory-split-empty", { split: true }, { width: 760 }),
  state("memory-narrow", {}, { width: 240 }),
  state("memory-rtl", {}, { direction: "rtl" }),
];
