import { Clipboard, effect, untracked } from "nsh";
import type { Accessor, PressEvent } from "nsh";

import { listSelectableUnits, type SelectableUnit } from "@/components/chat/messageSelection/selectableUnits";
import type { SessionMessageRecord } from "@/lib/exportSession";
import { messageSelectionKey, useMessageSelectionStore } from "@/stores/useMessageSelectionStore";
import type { ImageExportTarget } from "@/stores/useUIStore";

import type { Row } from "../../chat/rows";
import { memo, select } from "../../state/bind";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { useBridgedSyncRuntime } from "../../state/sync-bridge";
import type { createTranscriptStore } from "../../stores/transcript";
import type { MessageSelectionExportKind, MessageSelectionExportOutcome, MessageSelectionImageToast } from "../../ui/message-selection-bar";
import { readSessionRecordsUntil } from "./session-records";

type SelectionUnit = { kind: "prompt"; messageId: string } | { kind: "answer"; turnId: string };
export type ReadSelectionRecords = (
  target: { directory: string; sessionID: string },
  enough: (records: SessionMessageRecord[]) => boolean,
  isCurrent: () => boolean,
) => Promise<SessionMessageRecord[] | null>;

const keyOf = (unit: SelectionUnit): string | null => {
  if (unit.kind === "prompt") return messageSelectionKey("prompt", unit.messageId);
  return unit.turnId.startsWith("head:") ? null : messageSelectionKey("answer", unit.turnId);
};

const pickUnits = (records: SessionMessageRecord[], keys: ReadonlySet<string>): SelectableUnit[] =>
  listSelectableUnits(records).filter((unit) => keys.has(unit.key));

const orderedKeys = (rows: readonly Row[]): string[] => [...new Set(rows.flatMap((row) => {
  const unit: SelectionUnit | null = row.kind === "user" && !row.blank ? { kind: "prompt", messageId: row.messageId }
    : row.kind === "text" && row.depth === 0 ? { kind: "answer", turnId: row.turnId } : null;
  const key = unit && keyOf(unit);
  return key ? [key] : [];
}))];

export function createMessageSelection(input: {
  transcript: ReturnType<typeof createTranscriptStore>;
  sessionId: Accessor<string | null>;
  directory: Accessor<string | null>;
  readRecords?: ReadSelectionRecords;
  image?: {
    target: Accessor<ImageExportTarget>;
    share: (units: readonly SelectableUnit[]) => Promise<MessageSelectionImageToast | null>;
  };
}) {
  const store = useMessageSelectionStore;
  const syncRuntime = useBridgedSyncRuntime();
  const selection = select(store, (state) => state.selection);
  const keys = memo(() => {
    const current = selection();
    return current && current.sessionId === input.sessionId() ? current.keys : null;
  });
  const active = memo(() => keys() !== null);

  const end = () => {
    const sessionId = untracked(input.sessionId);
    if (sessionId) store.getState().end(sessionId);
  };
  effect(() => {
    const sessionId = input.sessionId();
    if (sessionId) return () => store.getState().end(sessionId);
  });

  const begin = (unit: SelectionUnit) => {
    const sessionId = input.sessionId();
    const key = keyOf(unit);
    if (sessionId && key) store.getState().begin(sessionId, key);
  };

  const press = (key: string, event?: PressEvent) => {
    const sessionId = input.sessionId();
    if (!sessionId) return;
    if (event?.modifiers.shift) store.getState().selectRange(sessionId, key, orderedKeys(input.transcript.rows()));
    else store.getState().toggle(sessionId, key);
  };

  const selectionOf = (unit: SelectionUnit) => {
    const selected = keys();
    const key = keyOf(unit);
    if (!selected || !key) return null;
    return { selected: selected.has(key), toggle: (event?: PressEvent) => press(key, event) };
  };

  const readRecords: ReadSelectionRecords = input.readRecords ?? (async (target, enough, isCurrent) => {
    const runtime = untracked(syncRuntime);
    return runtime ? readSessionRecordsUntil(runtime, target, enough, isCurrent) : null;
  });

  const exportSelection = async (kind: MessageSelectionExportKind): Promise<MessageSelectionExportOutcome> => {
    const started = store.getState().selection;
    const directory = input.directory();
    if (!started || started.sessionId !== input.sessionId() || !directory || started.keys.size === 0) return "stale";
    const sameRuntime = captureRuntimeInstance();
    const isCurrent = () => sameRuntime() && store.getState().selection?.id === started.id;
    const endUnlessChanged = () => {
      if (store.getState().selection?.keys === started.keys) store.getState().endSelection(started.id);
    };
    const complete = (records: SessionMessageRecord[]) => pickUnits(records, started.keys).length === started.keys.size;
    const records = await readRecords({ directory, sessionID: started.sessionId }, complete, isCurrent);
    if (!records || !isCurrent()) return "stale";
    const units = pickUnits(records, started.keys);
    if (units.length !== started.keys.size) {
      const found = new Set(units.map((unit) => unit.key));
      const picked = store.getState().selection?.keys ?? started.keys;
      store.getState().retain(started.id, new Set([...picked].filter((key) => found.has(key) || !started.keys.has(key))));
      return "missing";
    }
    if (kind === "image") {
      const outcome = await input.image?.share(units);
      if (!outcome) return "canceled";
      if (outcome.tone !== "error") endUnlessChanged();
      return outcome;
    }
    const { selectionClipboardItem } = await import("./selection-copy");
    if (await Clipboard.write(selectionClipboardItem(units)) === "failed") return "copyFailed";
    endUnlessChanged();
    return "done";
  };

  return {
    active,
    begin,
    end,
    selectionOf,
    bar: {
      get selectedCount() { return keys()?.size ?? 0; },
      copyOnly: !input.image,
      get imageTarget() { return input.image?.target(); },
      onEnd: end,
      exportSelection,
    },
  };
}
