import type { Session } from "@/lib/opencode/model";
import type { WorktreeMetadata } from "@/types/worktree";

import type { SessionDeleteDialog, SessionDialogsProps } from "./session-dialogs";

type State = {
  id: string;
  mode?: SessionDeleteDialog["mode"];
  count?: number;
  check?: SessionDialogsProps["uncommittedCheck"];
  branch?: "protected" | "local" | "remote";
  date?: boolean;
  keep?: boolean;
  narrow?: boolean;
  rtl?: boolean;
  untitled?: boolean;
  missing?: boolean;
};

export const sessionDialogsStates: readonly State[] = [
  { id: "worktree-many", mode: "worktree", count: 7, check: "dirty", branch: "remote", keep: true },
  { id: "closed" },
  { id: "directory" },
  { id: "session-one", mode: "session", count: 1, untitled: true },
  { id: "session-one-date", mode: "session", count: 1, date: true },
  { id: "session-many", mode: "session", count: 3 },
  { id: "session-many-date", mode: "session", count: 6, date: true },
  { id: "worktree-empty", mode: "worktree", check: "clean", branch: "protected" },
  { id: "worktree-one", mode: "worktree", count: 1, check: "clean", branch: "local", keep: true },
  { id: "worktree-checking", mode: "worktree", count: 1, check: "checking" },
  { id: "worktree-failed", mode: "worktree", count: 1, check: "failed", branch: "remote", keep: true },
  { id: "worktree-missing", mode: "worktree", check: "clean", missing: true },
  { id: "narrow-rtl", mode: "session", count: 3, narrow: true, rtl: true, date: true },
];

export function sessionDialogCase(id?: string) {
  return sessionDialogsStates.find((state) => state.id === id) ?? sessionDialogsStates[0];
}

export function sessionDialogInput(state: State): SessionDeleteDialog | null {
  if (!state.mode) return null;
  const path = `/home/fixture/project/worktrees/${state.id}`;
  const worktree: WorktreeMetadata | null = state.missing ? null : {
    path, projectDirectory: "/home/fixture/project", branch: "feature/test", label: "Fix login",
  };
  const sessions: Session[] = Array.from({ length: state.count ?? 0 }, (_, index) => ({
    id: `session-${index + 1}`,
    projectID: "fixture",
    directory: state.mode === "worktree" ? path : "/home/fixture/project",
    title: state.untitled ? "" : state.rtl ? `إصلاح إعدادات المشروع والجلسة ${index + 1}` : `Fix login ${index + 1}`,
    time: { created: 1, updated: 1 },
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }));
  return { mode: state.mode, sessions, worktree: state.mode === "worktree" ? worktree : null, dateLabel: state.date ? "Nov 16" : undefined };
}
