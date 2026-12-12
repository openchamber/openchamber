import type { MergeConflictDetails } from "@/lib/gitApi";

export type ConflictDialogState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  locale: "en" | "ar";
  open: boolean;
  directory: string;
  operation: "merge" | "rebase";
  conflictFiles: string[];
  load: "success" | "pending" | "error";
  details: MergeConflictDetails;
  activeSession: boolean;
  promptError?: boolean;
};

const longPath = "packages/ui/src/components/views/git/conflicts/repository-settings/this-file-name-is-long-enough-to-truncate-in-the-dialog.tsx";
const headInfo = "97ac1ee Update repository settings\nAuthor: Casey <casey@example.test>";
const details: MergeConflictDetails = {
  operation: "merge",
  unmergedFiles: ["src/app.ts", "src/settings.ts"],
  headInfo,
  statusPorcelain: "UU src/app.ts\nUU src/settings.ts",
  diff: "diff --cc src/app.ts",
};

const base: Omit<ConflictDialogState, "id"> = {
  width: 1280,
  height: 800,
  direction: "ltr",
  locale: "en",
  open: true,
  directory: "/workspace/conflict-fixture",
  operation: "merge",
  conflictFiles: ["src/initial.ts"],
  load: "success",
  details,
  activeSession: true,
};

export const conflictDialogStates = [
  { ...base, id: "conflict-dialog-ready" },
  { ...base, id: "conflict-dialog-closed", open: false },
  { ...base, id: "conflict-dialog-loading", load: "pending" },
  { ...base, id: "conflict-dialog-no-files-loading", load: "pending", conflictFiles: [] },
  { ...base, id: "conflict-dialog-error", load: "error" },
  { ...base, id: "conflict-dialog-no-files-error", load: "error", conflictFiles: [] },
  { ...base, id: "conflict-dialog-idle", directory: "", conflictFiles: [] },
  { ...base, id: "conflict-dialog-empty", details: { ...details, unmergedFiles: [], headInfo: "" } },
  { ...base, id: "conflict-dialog-no-head", details: { ...details, headInfo: "" } },
  { ...base, id: "conflict-dialog-head-only", details: { ...details, unmergedFiles: [] } },
  { ...base, id: "conflict-dialog-no-current", activeSession: false },
  { ...base, id: "conflict-dialog-prompt-error", promptError: true },
  { ...base, id: "conflict-dialog-short", height: 280 },
  {
    ...base,
    id: "conflict-dialog-narrow",
    width: 360,
    operation: "rebase",
    details: {
      ...details,
      operation: "rebase",
      unmergedFiles: [longPath, ...Array.from({ length: 10 }, (_, index) => `src/conflict-${index}.ts`)],
      headInfo: Array.from({ length: 7 }, (_, index) => `97ac1ee Rebase commit ${index}`).join("\n"),
    },
  },
  { ...base, id: "conflict-dialog-rtl", direction: "rtl", locale: "ar", details: { ...details, unmergedFiles: [longPath, "src/settings.ts"] } },
] as const satisfies readonly ConflictDialogState[];

export function conflictDialogState(id: string | null | undefined): ConflictDialogState {
  return conflictDialogStates.find((state) => state.id === id) ?? conflictDialogStates[0];
}

export const conflictLoadError = "Git could not read the repository index.";
export const promptLoadError = "Project prompts could not be read.";
export const fixturePrompts = {
  "git.conflict.resolve.visible": "Investigate the {{operation_label}} conflict at {{head_ref}}.",
  "git.conflict.resolve.instructions": "Inspect {{operation}} in {{directory}} ({{head_info}}) before running {{continue_cmd}}.",
};

export function loadFixtureConflict(state: ConflictDialogState): Promise<MergeConflictDetails> {
  if (state.load === "pending") return new Promise(() => {});
  if (state.load === "error") return Promise.reject(new Error(conflictLoadError));
  return Promise.resolve(state.details);
}
