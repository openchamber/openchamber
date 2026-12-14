import type { RenderRow } from "@/components/chat/timeline/types";

function promptRow(id: string, text: string): RenderRow {
  return {
    kind: "ungrouped",
    key: id,
    entry: {
      kind: "ungrouped",
      key: id,
      message: {
        info: { id, sessionID: "session", role: "user", time: { created: 1 } },
        parts: [{ id: `${id}-text`, type: "text", sessionID: "session", messageID: id, text }],
      },
    },
  };
}

export const initialRows: readonly RenderRow[] = [promptRow("prompt", "What changed?")];
export const emptyRows: readonly RenderRow[] = [];
export const equivalentRows: readonly RenderRow[] = [...initialRows];
export const rowsSnapshotReferences = new Map([
  [initialRows, "initial"],
  [equivalentRows, "equivalent"],
  [emptyRows, "empty"],
]);

export const rowsSnapshotStates = [
  { id: "rows-snapshot-base", width: 320, direction: "ltr", props: { rows: initialRows } },
  { id: "rows-snapshot-narrow", width: 160, direction: "ltr", props: { rows: emptyRows } },
  {
    id: "rows-snapshot-rtl",
    width: 320,
    direction: "rtl",
    props: { rows: [promptRow("rtl-prompt", "هل يمكنك توضيح التغييرات في ترتيب الرسائل وموضع القراءة بعد طي خطوات العمل؟")] },
  },
] as const;
