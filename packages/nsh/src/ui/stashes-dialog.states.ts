import type { GitStashEntry } from "@/lib/api/types";
import type { StashesGit } from "./stashes-dialog";

export type StashesDialogState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  props: {
    open: boolean;
    directory: string | null;
    hasUncommittedChanges: boolean;
    hasStagedChanges: boolean;
    uncommittedFileCount: number;
  };
  list?: "empty" | "loading" | "error" | "many";
  counts?: "loading" | "error";
  action?: "pending" | "error" | "no-changes";
};

const BASE: StashesDialogState = {
  id: "stashes-dialog-base",
  width: 1280,
  direction: "ltr",
  locale: "en",
  props: {
    open: true,
    directory: "/repo",
    hasUncommittedChanges: true,
    hasStagedChanges: true,
    uncommittedFileCount: 3,
  },
};

export const STASH_ENTRIES: readonly GitStashEntry[] = [
  { ref: "stash@{0}", hash: "a".repeat(40), message: "On main: Adjust search", relativeTime: "2 minutes ago" },
  { ref: "stash@{1}", hash: "", message: "", relativeTime: "an hour ago" },
  {
    ref: "stash@{2}",
    hash: "b".repeat(64),
    message: "On main: Preserve the previous changes to the documentation and keep the draft details available for the next release",
    relativeTime: "yesterday",
  },
];

export const stashesDialogStates: readonly StashesDialogState[] = [
  BASE,
  { ...BASE, id: "stashes-dialog-closed", props: { ...BASE.props, open: false } },
  { ...BASE, id: "stashes-dialog-clean", props: { ...BASE.props, hasUncommittedChanges: false, hasStagedChanges: false, uncommittedFileCount: 0 } },
  { ...BASE, id: "stashes-dialog-no-directory", props: { ...BASE.props, directory: null } },
  { ...BASE, id: "stashes-dialog-empty", list: "empty" },
  { ...BASE, id: "stashes-dialog-loading", list: "loading" },
  { ...BASE, id: "stashes-dialog-load-error", list: "error" },
  { ...BASE, id: "stashes-dialog-counting", counts: "loading" },
  { ...BASE, id: "stashes-dialog-count-error", counts: "error" },
  { ...BASE, id: "stashes-dialog-narrow", width: 390 },
  { ...BASE, id: "stashes-dialog-rtl", direction: "rtl", locale: "ar" },
  { ...BASE, id: "stashes-dialog-overflow", list: "many" },
  { ...BASE, id: "stashes-dialog-action-pending", action: "pending" },
  { ...BASE, id: "stashes-dialog-action-error", action: "error" },
  { ...BASE, id: "stashes-dialog-no-changes", action: "no-changes" },
];

export function stashesDialogState(id?: string): StashesDialogState {
  return stashesDialogStates.find((state) => state.id === id) ?? BASE;
}

export function makeStashesFixtureGit(
  state: StashesDialogState,
  record: (call: string) => void = () => {},
  onList: (entries: readonly GitStashEntry[]) => void = () => {},
): StashesGit {
  let entries = state.list === "empty" ? [] : [...STASH_ENTRIES];
  if (state.list === "many") {
    entries = Array.from({ length: 16 }, (_, index) => ({
      ...STASH_ENTRIES[0],
      ref: `stash@{${index}}`,
      hash: (index + 1).toString(16).padStart(40, "0"),
      message: `WIP on main: Draft ${index + 1}`,
    }));
  }
  const pending = new Promise<never>(() => {});
  const renumber = (next: GitStashEntry[]) => next.map((entry, index) => ({ ...entry, ref: `stash@{${index}}` }));
  const run = async (action: "apply" | "pop" | "drop", ref: string) => {
    record(`${action}:${ref}`);
    if (state.action === "pending") return pending;
    if (state.action === "error") throw new Error("Stash could not be restored.");
    if (action !== "apply") entries = renumber(entries.filter((entry) => entry.hash !== ref));
    return { success: true, ref };
  };
  return {
    listGitStashes: async () => {
      if (state.list === "loading") return pending;
      if (state.list === "error") throw new Error("Git status unavailable.");
      onList(entries);
      return { stashes: [...entries] };
    },
    countGitStashFiles: async (_directory, refs) => {
      if (state.counts === "loading") return pending;
      if (state.counts === "error") throw new Error("File counts unavailable.");
      return { counts: Object.fromEntries(refs.map((ref, index) => [ref, index + 2])) };
    },
    stashGitChanges: async (_directory, options) => {
      const message = options?.message ?? "";
      record(`create:${message}`);
      if (state.action === "pending") return pending;
      if (state.action === "error") throw new Error("Stash could not be created.");
      const created = state.action !== "no-changes";
      if (created) entries = renumber([
        { ref: "stash@{0}", hash: "c".repeat(40), message, relativeTime: "now" },
        ...entries,
      ]);
      return { created, success: true, message, output: "" };
    },
    applyGitStash: (_directory, { ref }) => run("apply", ref),
    popGitStash: (_directory, { ref }) => run("pop", ref),
    dropGitStash: (_directory, { ref }) => run("drop", ref),
  };
}
