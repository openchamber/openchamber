import type { GitWorktreeArchive } from "@/lib/api/types";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  archive: GitWorktreeArchive;
  label: string;
  dateLabel: string;
  busy: boolean;
  touch?: boolean;
  nativeLabels?: { archivedWorktreeLabel: string; sessionDateLabel: string };
};

export const archiveFixtureLocale = "fr";

const archive: GitWorktreeArchive = {
  id: "archive-a",
  ref: "refs/archives/archive-a",
  commit: "a1b2c3",
  head: "d4e5f6",
  path: "/workspace/worktrees/release",
  branch: "fix/release",
  branchExists: true,
  title: "Notes de version",
  archivedAt: new Date(2024, 5, 15, 12).getTime(),
  sessionIds: [],
};
const longLabel = "Préparer les notes de version pour le prochain déploiement";
const longBranchArchive = {
  ...archive,
  title: longLabel,
  branch: "feature/release-notes-for-the-upcoming-deployment",
};
const yesterday = new Date();
yesterday.setDate(yesterday.getDate() - 1);
yesterday.setHours(12, 0, 0, 0);

function state(
  name: string,
  options: Partial<Omit<State, "id">> = {},
): State {
  return {
    id: `archived-worktree-row-${name}`,
    width: 440,
    direction: "ltr",
    archive,
    label: archive.title,
    dateLabel: "15 juin 2024",
    busy: false,
    ...options,
  };
}

export const archivedWorktreeRowStates = [
  state("base"),
  state("busy", { busy: true }),
  state("touch", { touch: true }),
  state("touch-busy", { busy: true, touch: true }),
  state("same-branch", {
    archive: { ...archive, title: archive.branch },
    label: archive.branch,
  }),
  state("branch-fallback", {
    archive: { ...archive, title: "" },
    label: archive.branch,
  }),
  state("path-fallback", {
    archive: { ...archive, title: "", branch: "", path: "/workspace/worktrees/sauvegarde/" },
    label: "sauvegarde",
    nativeLabels: { archivedWorktreeLabel: "sauvegarde", sessionDateLabel: "15 juin 2024" },
  }),
  state("root-path", { archive: { ...archive, title: "", branch: "", path: "/" }, label: "/" }),
  state("empty-label", { archive: { ...archive, title: "", branch: "", path: "" }, label: "" }),
  state("yesterday", {
    archive: { ...archive, archivedAt: yesterday.getTime() },
    dateLabel: "Hier",
  }),
  state("narrow", { width: 245, archive: longBranchArchive, label: longLabel }),
  state("touch-narrow", { width: 245, archive: longBranchArchive, label: longLabel, touch: true }),
  state("rtl", { direction: "rtl", archive: { ...archive, title: "ملاحظات الإصدار" }, label: "ملاحظات الإصدار" }),
  state("touch-rtl", {
    direction: "rtl",
    archive: { ...archive, title: "ملاحظات الإصدار" },
    label: "ملاحظات الإصدار",
    touch: true,
  }),
] as const;
