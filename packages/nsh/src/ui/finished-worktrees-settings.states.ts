import type { Locale } from "../lib/i18n/runtime";

export type FinishedWorktreesSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: Locale;
  worktreeArchiveOnDoneEnabled: boolean;
  mergedWorktreeCleanupEnabled: boolean;
};

export const finishedWorktreesSettingsUnit = "finished-worktrees-settings";

const base: FinishedWorktreesSettingsState = {
  id: `${finishedWorktreesSettingsUnit}-base`,
  width: 340,
  direction: "ltr",
  locale: "en",
  worktreeArchiveOnDoneEnabled: false,
  mergedWorktreeCleanupEnabled: false,
};

export const finishedWorktreesSettingsStates = [
  base,
  { ...base, id: `${finishedWorktreesSettingsUnit}-done`, worktreeArchiveOnDoneEnabled: true },
  { ...base, id: `${finishedWorktreesSettingsUnit}-merged`, mergedWorktreeCleanupEnabled: true },
  {
    ...base,
    id: `${finishedWorktreesSettingsUnit}-both`,
    worktreeArchiveOnDoneEnabled: true,
    mergedWorktreeCleanupEnabled: true,
  },
  { ...base, id: `${finishedWorktreesSettingsUnit}-narrow`, width: 185 },
  { ...base, id: `${finishedWorktreesSettingsUnit}-rtl`, width: 260, direction: "rtl", locale: "ar" },
] satisfies readonly FinishedWorktreesSettingsState[];

export function finishedWorktreesSettingsState(id: string | null | undefined) {
  return finishedWorktreesSettingsStates.find((state) => state.id === id) ?? base;
}

export const finishedWorktreesSettingsIds = {
  section: "sessions.finished-worktrees-section",
  hint: "sessions.finished-worktrees-section-info-trigger",
  tooltip: "sessions.finished-worktrees-section-info-content",
  done: "sessions.worktree-archive-on-done",
  doneCheckbox: "sessions.worktree-archive-on-done-checkbox",
  merged: "sessions.merged-worktree-cleanup",
  mergedCheckbox: "sessions.merged-worktree-cleanup-checkbox",
} as const;
