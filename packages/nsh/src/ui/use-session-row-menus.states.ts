import type { SessionNode } from "@/components/session/sidebar/types";
import type { Session } from "@/lib/opencode/model";

export type RowMenuState = {
  id: string;
  node: SessionNode;
  context?: boolean;
  legacy?: boolean;
  archived?: boolean;
  pinned?: boolean;
  track?: boolean;
  inWork?: boolean;
  folders?: boolean;
  zone?: boolean;
  mobile?: boolean;
  late?: "record" | "hint";
  rtl?: boolean;
  width?: number;
};

const target: Session = {
  id: "target", title: "Review session", projectID: "project", directory: "/repo", cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 2 },
};
const node = { session: target, children: [], worktree: null } satisfies SessionNode;
const archive = { ...node, session: { ...target, time: { ...target.time, archived: 3 } } };

export const rowMenuStates: readonly RowMenuState[] = [
  { id: "overflow", node, track: true },
  { id: "late-record", node, track: true, late: "record" },
  { id: "late-folder", node, folders: true, late: "record" },
  { id: "late-pinned", node, pinned: true, late: "record" },
  { id: "late-hint", node, track: true, late: "hint" },
  { id: "context", node, context: true },
  { id: "legacy-context", node, context: true, legacy: true },
  { id: "archived", node: archive, archived: true },
  { id: "active-bucket", node: archive },
  { id: "archive-zero", node: { ...node, session: { ...target, time: { ...target.time, archived: 0 } } }, archived: true },
  { id: "pinned", node, pinned: true },
  { id: "in-work", node, track: true, inWork: true },
  { id: "folder", node, folders: true },
  { id: "folder-zone", node, folders: true, zone: true },
  { id: "touch", node, mobile: true, width: 340 },
  { id: "rtl", node: { ...node, session: { ...target, title: "Перевірка нового сценарію" } }, rtl: true },
];

export function rowMenuState(id: string): RowMenuState {
  return rowMenuStates.find((state) => state.id === id) ?? rowMenuStates[0];
}
