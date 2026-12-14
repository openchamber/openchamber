import type { MobileDeleteWorktreeDialogProps } from "./mobile-delete-worktree-dialog";

type DialogStateProps = Omit<MobileDeleteWorktreeDialogProps, "onClose" | "onDeleted" | "removeWorktreeInBackground" | "testID">;

export type MobileDeleteWorktreeDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: DialogStateProps;
};

export const mobileDeleteWorktreeDialogUnit = "mobile-delete-worktree-dialog";
const project = { id: "fixture-project", path: "/fixture/project" };
const worktree = {
  path: "/fixture/worktrees/release",
  projectDirectory: project.path,
  branch: "preview",
  label: "Preview",
};
const defaults: DialogStateProps = {
  open: true,
  project,
  worktree,
  worktreeStatus: { outcome: "clean", remoteName: "origin" },
  canDeleteBranch: true,
  linkedSessionIds: ["ses_fixture_release", "ses_fixture_review"],
};
const narrowWorktree = {
  ...worktree,
  branch: "",
  label: "Prepare the next accessibility release across all supported platforms",
};

function state(
  name: string,
  props: Partial<DialogStateProps> = {},
  frame: { width: number; direction: "ltr" | "rtl"; locale: "en" | "ar" } = { width: 1280, direction: "ltr", locale: "en" },
): MobileDeleteWorktreeDialogState {
  return { id: `${mobileDeleteWorktreeDialogUnit}-${name}`, ...frame, props: { ...defaults, ...props } };
}

export const mobileDeleteWorktreeDialogStates = [
  state("base"),
  state("plain", { canDeleteBranch: false, linkedSessionIds: [] }),
  state("checking", { worktreeStatus: undefined, canDeleteBranch: false, linkedSessionIds: [] }),
  state("dirty", { worktreeStatus: { outcome: "dirty" }, linkedSessionIds: [] }),
  state("failed", { worktreeStatus: { outcome: "failed" } }),
  state("closed", { open: false }),
  state("missing", { worktree: null }),
  state("path-only", { worktree: { ...worktree, branch: "", label: "" }, canDeleteBranch: false, linkedSessionIds: [] }),
  state("narrow", { worktree: narrowWorktree, canDeleteBranch: false }, { width: 320, direction: "ltr", locale: "en" }),
  state("rtl", {
    worktree: { ...worktree, branch: "release/accessibility-review-for-the-next-cross-platform-preview" },
    worktreeStatus: { outcome: "dirty" },
  }, { width: 1280, direction: "rtl", locale: "ar" }),
] as const;

export function getMobileDeleteWorktreeDialogState(id: string | undefined) {
  return mobileDeleteWorktreeDialogStates.find((state) => state.id === id) ?? mobileDeleteWorktreeDialogStates[0];
}
