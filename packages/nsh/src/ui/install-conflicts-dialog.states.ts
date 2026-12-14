import type { SkillConflict } from "./install-conflicts-dialog";

const conflicts: SkillConflict[] = [
  { skillName: "review-changes", scope: "project", source: "agents" },
  { skillName: "write-tests", scope: "user" },
];

const longConflicts: SkillConflict[] = [
  { skillName: "review-generated-integration-tests-and-their-dependencies-before-publishing", scope: "project", source: "opencode" },
  ...conflicts,
];

export const replacementConflicts: SkillConflict[] = [
  { skillName: "publish-release", scope: "project", source: "opencode" },
  conflicts[1],
];

export type InstallConflictsDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: { open: boolean; conflicts: SkillConflict[] };
};

export const installConflictsDialogStates: readonly InstallConflictsDialogState[] = [
  { id: "install-conflicts-dialog-base", width: 1280, direction: "ltr", locale: "en", props: { open: true, conflicts } },
  { id: "install-conflicts-dialog-closed", width: 1280, direction: "ltr", locale: "en", props: { open: false, conflicts } },
  { id: "install-conflicts-dialog-empty", width: 1280, direction: "ltr", locale: "en", props: { open: true, conflicts: [] } },
  { id: "install-conflicts-dialog-narrow", width: 390, direction: "ltr", locale: "en", props: { open: true, conflicts: longConflicts } },
  { id: "install-conflicts-dialog-rtl", width: 1280, direction: "rtl", locale: "ar", props: { open: true, conflicts: longConflicts } },
];

export const conflictsDialogState = (id: string) => installConflictsDialogStates.find((state) => state.id === id)
  ?? installConflictsDialogStates[0];
