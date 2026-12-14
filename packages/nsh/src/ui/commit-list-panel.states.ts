import type { CommitActionsController } from "@/components/views/git/useCommitActions";
import type { GitLogEntry } from "@/lib/api/types";

import type { CommitListPanelProps } from "./commit-list-panel";

function commit(hash: string, message: string, author_name: string, refs = "", date = "2026-03-14T15:04:00"): GitLogEntry {
  return {
    hash, message, author_name, refs, date, body: "", author_email: "",
    filesChanged: 0, insertions: 0, deletions: 0, parents: [],
  };
}

export const headCommit = commit("8e32ab1000", "Restore navigation", "Ada", "HEAD -> topic, origin/topic, tag: v2.4, topic");
export const baseCommit = commit("7f10bc2000", "Record baseline", "Lin", "", "2026-03-13T09:05:00");
const intermediate = commit("6d12ab3000", "Update the build", "Sam", "HEAD");
const longCommit = commit(
  "5a70cd4000",
  "Give the comparison panel a long commit subject that truncates at the edge",
  "Alexandria Montgomery",
  "HEAD -> feature/very-long-branch-name, origin/main",
  "unknown date",
);
const arabicCommit = commit(
  "4b91de5000",
  "إصلاح التنقل بين الملفات في لوحة مقارنة التغييرات",
  "ليلى",
  "HEAD -> إصلاح, tag: v2.4",
);

export function commitActions(state: "full" | "busy" | "read-only" | "reset-only", record: (action: string, entry: GitLogEntry) => undefined): Omit<CommitActionsController, "dialogs"> {
  const regular = state !== "reset-only";
  return {
    busyHash: state === "busy" ? headCommit.hash : null,
    canMutate: state !== "read-only",
    hasCheckout: regular,
    hasCreateBranch: regular,
    hasCherryPick: regular,
    hasRevert: regular,
    hasReset: true,
    copySha: (entry) => record("copy", entry),
    checkout: (entry) => record("checkout", entry),
    openCreateBranch: (entry) => record("openCreateBranch", entry),
    cherryPick: (entry) => record("cherryPick", entry),
    revert: (entry) => record("revert", entry),
    reset: (entry, mode) => record(`reset-${mode}`, entry),
  };
}

type PanelState = {
  id: string;
  width: number;
  direction?: "rtl";
  props: Pick<CommitListPanelProps, "commits" | "loading" | "error" | "selectedHash" | "hasMore" | "branchDivider" | "focusSelected">;
};

const divider = { firstBaseHash: baseCommit.hash, branchName: "topic", baseName: "main", direction: "down" } as const;
const populated = { commits: [headCommit, baseCommit], loading: false, error: null, selectedHash: null };
const empty = { ...populated, commits: [] };

export const panelHeight = 320;

export const panelRows: readonly (readonly PanelState[])[] = [
  [
    { id: "commit-list-panel-base", width: 292, props: { ...populated, selectedHash: headCommit.hash, branchDivider: divider, hasMore: true } },
    { id: "commit-list-panel-focused", width: 256, props: { ...populated, commits: [intermediate, headCommit, baseCommit], selectedHash: intermediate.hash, focusSelected: true, branchDivider: { ...divider, direction: "up" } } },
    { id: "commit-list-panel-loading", width: 236, props: { ...empty, loading: true, error: "Previous request failed" } },
    { id: "commit-list-panel-error", width: 280, props: { ...empty, error: "La connexion au dépôt a été interrompue pendant la lecture de l’historique." } },
  ],
  [
    { id: "commit-list-panel-loading-more", width: 292, props: { ...populated, loading: true, hasMore: true } },
    { id: "commit-list-panel-narrow", width: 176, props: { ...populated, commits: [longCommit, baseCommit], error: "The next page could not be loaded" } },
    { id: "commit-list-panel-rtl", width: 292, direction: "rtl", props: { ...populated, commits: [arabicCommit, baseCommit], selectedHash: arabicCommit.hash, branchDivider: { ...divider, branchName: "إصلاح" } } },
    { id: "commit-list-panel-empty", width: 256, props: empty },
  ],
];

export const dropdownStates = [
  { id: "commit-list-panel-actions", actions: "full" },
  { id: "commit-list-panel-busy", actions: "busy" },
  { id: "commit-list-panel-read-only", actions: "read-only" },
  { id: "commit-list-panel-reset-only", actions: "reset-only" },
] as const;
