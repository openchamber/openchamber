export type HeapSnapshotState =
  | { kind: "idle" }
  | { kind: "writing" }
  | { kind: "written"; path: string }
  | { kind: "failed" };

export const HEAP_SNAPSHOT_PATH = "/Users/me/.local/share/opencode/heap-2026-12-10T09-41-07.heapsnapshot";

export const heapSnapshotRows: { id: string; state: HeapSnapshotState }[] = [
  { id: "heap-idle", state: { kind: "idle" } },
  { id: "heap-writing", state: { kind: "writing" } },
  { id: "heap-written", state: { kind: "written", path: HEAP_SNAPSHOT_PATH } },
  { id: "heap-failed", state: { kind: "failed" } },
];

export const HEAP_ROW_WIDTH = 632;

export function heapPartIds(row: string) {
  return { status: `${row}-status`, action: `${row}-action`, path: `${row}-path` };
}

export const STATUS_FRAME = { width: 800, height: 640 };

export const STATUS_TEXT = [
  "09:41:02.118 server  started OpenCode 1.4.2 on 127.0.0.1:4096",
  "09:41:02.301 sync    connected to the event stream",
  "09:41:05.774 session ses_7f2c opened in ~/projects/openchamber",
  "09:41:06.020 model   anthropic/claude-sonnet answered in 1.8 s",
  "09:41:07.512 sync    reconnected after 312 ms",
].join("\n");

export const statusDialogStates = {
  "status-dialog": { text: STATUS_TEXT },
  "status-dialog-empty": { text: "" },
} as const;

export type StatusDialogUnit = keyof typeof statusDialogStates;

export const statusTestIds = {
  popup: "status-popup",
  actions: "status-actions",
  copy: "status-copy",
  download: "status-download",
  log: "status-log",
  logText: "status-log-text",
  snapshot: "status-snapshot",
};
