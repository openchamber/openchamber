import type { GitPathUnavailableReason } from "@/lib/api/git-path-diff";
import type { GitAPI, GitStatus } from "@/lib/api/types";

export const directory = "/workspace/child";
export const filePath = "src/very-long-project-name/feature-огляд.ts";
export const imagePath = "images/icon.png";
export const oldImagePath = "images/previous.png";
export const failure = "The nested repository could not be read.";
export const diffFailure = "The selected file diff was not available.";
const prefix = "nested::";
const textDiff = `diff --git a/${filePath} b/${filePath}\n--- a/${filePath}\n+++ b/${filePath}\n@@ -1 +1 @@\n-before\n+after\n`;
const statuses: GitStatus["files"] = [
  { path: filePath, index: " ", working_dir: "M" },
  { path: imagePath, index: "R", working_dir: " ", previousPath: oldImagePath },
];
type State = { id: string; width: number; rtl: boolean; status: "loading" | "error" | "empty" | "files"; diff?: "loading" | "error" | GitPathUnavailableReason; expanded?: string; large?: boolean; autoReveal?: boolean; projectFails?: boolean };
const state = (id: string, options: Partial<State> = {}): State => ({ id: `nested-repository-changes-${id}`, width: 600, rtl: false, status: "files", ...options });
export const nestedChangesStates = [
  state("base"), state("loading", { status: "loading" }), state("error", { status: "error" }), state("empty", { status: "empty" }),
  state("loading-diff", { expanded: filePath, diff: "loading" }), state("diff-error", { expanded: filePath, diff: "error" }),
  state("nested-error", { expanded: filePath, diff: "nested_repository" }), state("untracked-error", { expanded: filePath, diff: "untracked_directory" }), state("missing-error", { expanded: filePath, diff: "path_not_found" }),
  state("text-diff", { expanded: filePath }), state("version-diff", { expanded: imagePath }), state("large", { expanded: filePath, large: true }),
  state("revealed-large", { expanded: filePath, large: true, autoReveal: true }), state("failed-project", { projectFails: true }),
  state("narrow", { width: 340 }), state("rtl", { rtl: true }),
];
export const nestedChangesState = (name: string) => nestedChangesStates.find(({ id }) => id === name) ?? nestedChangesStates[0];
export const findKeyPrefix = prefix;

export function fixtureGit(state: State, probe: (name: string) => void, unavailable: (reason: GitPathUnavailableReason) => Error): Pick<GitAPI, "getGitStatus" | "getGitFileDiff" | "getGitDiff"> {
  let tries = 0;
  const waitForDiff = async (path: string) => {
    if (path !== state.expanded) return;
    switch (state.diff) {
      case "loading": await new Promise<void>(() => undefined); break;
      case "error": throw new Error(diffFailure);
      case "nested_repository": case "untracked_directory": case "path_not_found": throw unavailable(state.diff);
    }
  };
  return {
    getGitStatus: async (dir, args) => {
      probe(`status:${dir}:${String(args?.fresh)}`);
      if (state.status === "loading") return new Promise<GitStatus>(() => undefined);
      if (state.status === "error" && tries++ === 0) throw new Error(failure);
      return {
        current: "main", tracking: null, ahead: 0, behind: 0, isClean: state.status === "empty", files: state.status === "empty" ? [] : statuses,
        diffStats: { staged: { [imagePath]: { insertions: 0, deletions: 0 } }, working: { [filePath]: { insertions: state.large ? 501 : 2, deletions: 1 } } },
      };
    },
    getGitDiff: async (dir, args) => { probe(`patch:${dir}:${args.path}:${String(args.staged)}:${args.contextLines}`); await waitForDiff(args.path); return { diff: textDiff, submodule: null }; },
    getGitFileDiff: async (dir, args) => { probe(`versions:${dir}:${args.path}:${String(args.staged)}:${args.previousPath}`); await waitForDiff(args.path); return { original: "", modified: "", path: args.path, isBinary: true, submodule: null }; },
  };
}
