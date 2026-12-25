import { signal } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { turnRows, type Row, type Turn } from "../chat/rows";
import { toggled } from "../lib/toggled";

export const reasoningSettings = () => {
  const state = useUIStore.getState();
  return { show: state.showReasoningTraces, collapsible: state.collapsibleThinkingBlocks, expandWhileStreaming: state.expandReasoningWhileStreaming, keepNotes: state.keepStepNotes };
};

export function createExpansion({ turnOf, toolStates, refresh, refreshQuietly }: {
  turnOf: (turnId: string) => Turn | undefined;
  toolStates: Parameters<typeof turnRows>[3];
  refresh: (turnIds: ReadonlySet<string>) => void;
  refreshQuietly: (turnIds: ReadonlySet<string>) => void;
}) {
  const open = signal<ReadonlySet<string>>(new Set());
  // What the reader closed while it would show by itself (see Expansion in chat/rows.ts).
  const closed = signal<ReadonlySet<string>>(new Set());
  // Live groups the reader expanded past the seven-row preview ("Show less" / "Show N earlier").
  const groupAll = signal<ReadonlySet<string>>(new Set());

  return {
    open,
    closed,
    groupAll,
    isOpen: (key: string) => open().has(key) || !closed().has(key),
    toggle(row: Row) {
      if (row.kind === "group" || row.kind === "fold" || row.kind === "reasoning" || (row.kind === "tool" && row.script)) {
        const nextOpen = new Set(open());
        const nextClosed = new Set(closed());
        if (row.open) {
          nextOpen.delete(row.key);
          nextClosed.add(row.key);
        } else {
          nextClosed.delete(row.key);
          nextOpen.add(row.key);
        }
        open.set(nextOpen);
        closed.set(nextClosed);
        refresh(new Set([row.turnId]));
        return;
      }
      open.set(toggled(open(), row.key));
      refresh(new Set([row.turnId]));
    },
    keepOpen(row: Row) {
      if (row.kind !== "tool" || !row.open || open().has(row.key)) return;
      open.set(new Set(open()).add(row.key));
      refresh(new Set([row.turnId]));
    },
    toggleGroupMore(row: Row) {
      if (row.kind !== "group") return;
      groupAll.set(toggled(groupAll(), row.key));
      refresh(new Set([row.turnId]));
    },
    openTurn(turnId: string) {
      const next = new Set(open());
      const all = new Set(groupAll());
      const turn = turnOf(turnId);
      if (!turn) return;
      next.add(`fold:${turnId}`);
      for (const row of turnRows(turn, { open: next }, false, toolStates, false, reasoningSettings())) {
        if (row.kind === "group") {
          next.add(row.key);
          all.add(row.key);
        }
        if (row.kind === "reasoning" || (row.kind === "tool" && row.expandable)) next.add(row.key);
      }
      open.set(next);
      groupAll.set(all);
      refreshQuietly(new Set([turnId]));
    },
  };
}
