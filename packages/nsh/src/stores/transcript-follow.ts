import { untracked, type Accessor } from "nsh";
import type { SessionShell, TranscriptChange } from "openchamber-native";

import { subscribeGuests } from "@/lib/guests/machine-store";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { subscribeStreamGap } from "@/sync/stream-gap";

import type { Row } from "../chat/rows";
import type { TranscriptSource } from "../sources/transcript-source";
import { subscribeSessionRecords } from "../state/session-records";

export function followTranscript({ source, session, rows, apply, readServerActive, updateLeadChat, reproject, updateRuns, recordsMoveTurns, rebuildAll, refresh }: {
  source: TranscriptSource;
  session: Accessor<SessionShell | null>;
  rows: Accessor<readonly Row[]>;
  apply: (changes: TranscriptChange[]) => void;
  readServerActive: () => void;
  updateLeadChat: () => void;
  reproject: () => void;
  updateRuns: () => void;
  recordsMoveTurns: () => boolean;
  rebuildAll: () => void;
  refresh: (turnIds: ReadonlySet<string>) => void;
}): () => void {
  const unsubscribe = source.subscribe(apply);
  const unsubscribeSettings = useUIStore.subscribe((next, previous) => {
    if (next.showReasoningTraces !== previous.showReasoningTraces
      || next.collapsibleThinkingBlocks !== previous.collapsibleThinkingBlocks
      || next.expandReasoningWhileStreaming !== previous.expandReasoningWhileStreaming
      || next.keepStepNotes !== previous.keepStepNotes) rebuildAll();
    else if (selectWorkflowsShown(next) !== selectWorkflowsShown(previous)) updateRuns();
  });
  const unsubscribeGap = subscribeStreamGap(readServerActive);
  const unsubscribeGuests = subscribeGuests(reproject);
  updateLeadChat();
  const unsubscribeRecords = subscribeSessionRecords(() => {
    updateLeadChat();
    if (recordsMoveTurns()) rebuildAll();
    else updateRuns();
  });
  const unsubscribeActive = useGlobalSessionStatusStore.subscribe((next, previous) => {
    if (next.activeSessionIds === previous.activeSessionIds) return;
    const moved = rows().filter((row) => row.kind === "tool" && row.subagent !== undefined
      && next.activeSessionIds.has(row.subagent.childId) !== previous.activeSessionIds.has(row.subagent.childId));
    if (moved.length > 0) refresh(new Set(moved.map((row) => row.turnId)));
    updateRuns();
  });
  const unsubscribeWorkflows = useWorkflowRunsStore.subscribe((next, previous) => {
    const id = untracked(session)?.id ?? "";
    if (next.bySession[id] !== previous.bySession[id]) updateRuns();
  });
  return () => { unsubscribe(); unsubscribeSettings(); unsubscribeGap(); unsubscribeGuests(); unsubscribeRecords(); unsubscribeActive(); unsubscribeWorkflows(); };
}
