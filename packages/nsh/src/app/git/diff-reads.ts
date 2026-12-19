import { z } from "zod";

import { DEFAULT_CONTEXT_DIFF_LINES } from "@/components/views/diffView/diffContextLines";
import type { GitPathUnavailableReason } from "@/lib/api/git-path-diff";
import type { GitAPI } from "@/lib/api/types";
import { extractHunkPatch, getPatchHunkAnchors, haveMatchingPatchVersions } from "@/lib/diff/patchFileDiff";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";
import { useGitStore } from "@/stores/useGitStore";

import { t } from "../../lib/i18n";
import { createTextDiffDataFromPatch } from "../../ui/diff-data";
import type { MultiFileDiffEntryProps } from "../../ui/multi-file-diff-entry";

export type LocalDiffReader = NonNullable<MultiFileDiffEntryProps["readLocalDiff"]>;
export type HunkApplier = NonNullable<MultiFileDiffEntryProps["applyHunk"]>;
const pathUnavailableError = z.object({
  name: z.literal("GitPathUnavailableError"),
  reason: z.enum(["path_not_found", "nested_repository", "untracked_directory"]),
});

export const pathUnavailableReason = (error: Error): GitPathUnavailableReason | undefined => {
  const unavailable = pathUnavailableError.safeParse(error);
  return unavailable.success ? unavailable.data.reason : undefined;
};

export function hunkApplier(
  git: () => Pick<GitAPI, "stageGitHunk" | "unstageGitHunk" | "revertGitHunk"> | null,
  runtimeKey: () => string,
  onApplied: (directory: string, path: string) => Promise<void>,
): HunkApplier {
  return async ({ directory, path, patch, action }) => {
    const api = git();
    const mutate = action === "stage" ? api?.stageGitHunk : action === "unstage" ? api?.unstageGitHunk : api?.revertGitHunk;
    if (!mutate) throw new Error(t("diffView.hunk.unsupported"));
    const startedOn = runtimeKey();
    await mutate(directory, path, patch);
    if (runtimeKey() === startedOn) await onApplied(directory, path);
  };
}

export function storeDiffReader(git: () => GitAPI | null): LocalDiffReader {
  const store = useGitStore.getState;
  const read = localDiffReader(git, (directory) => {
    const api = git();
    if (api) void store().fetchStatus(directory, api, { force: true, silent: true });
  });
  return async (request, signal) => {
    if (request.staged) return read(request, signal);
    const { directory, file } = request;
    const runtimeKey = getRuntimeKey();
    const end = store().beginDiffRead(directory, file.path);
    signal.addEventListener("abort", end, { once: true });
    try {
      const result = await read(request, signal);
      if ("data" in result && hasFileVersionsDiff(file.path) && !signal.aborted && runtimeKey === getRuntimeKey()) {
        store().setDiff(directory, file.path, { ...result.data, submodule: result.data.submodule ?? null }, runtimeKey);
      }
      return result;
    } finally {
      signal.removeEventListener("abort", end);
      end();
    }
  };
}

export function localDiffReader(git: () => Pick<GitAPI, "getGitDiff" | "getGitFileDiff"> | null, onPathMissing: (directory: string) => void): LocalDiffReader {
  return async (request) => {
    const api = git();
    const { directory, file, staged } = request;
    const getGitDiff = api?.getGitDiff;
    if (!getGitDiff || !api.getGitFileDiff) throw new Error("Git diff is unavailable on this runtime");
    try {
      if (hasFileVersionsDiff(file.path)) {
        const response = await api.getGitFileDiff(directory, { path: file.path, staged, previousPath: file.previousPath });
        return {
          data: {
            original: response.original ?? "",
            modified: response.modified ?? "",
            isBinary: response.isBinary,
            submodule: response.submodule,
            contextMode: "full",
          },
        };
      }
      const readsWholeFile = request.contextMode === "full";
      const known = request.knownPatch;
      const readPatch = (contextLines: number) => getGitDiff(directory, { path: file.path, staged, contextLines, previousPath: file.previousPath });
      const [response, normal] = await Promise.all([
        known && !readsWholeFile ? { diff: known.patch, submodule: known.submodule } : readPatch(request.contextLines),
        request.hunkEligible && readsWholeFile ? known?.patch ?? readPatch(DEFAULT_CONTEXT_DIFF_LINES).then((result) => result.diff) : null,
      ]);
      const patch = normal ?? response.diff;
      if (normal !== null && /^@@\s/m.test(patch) && response.diff !== patch && !haveMatchingPatchVersions(response.diff, patch)) {
        throw new Error(t("diffView.hunk.unavailable"));
      }
      return {
        data: { ...createTextDiffDataFromPatch(file.path, response.diff, request.contextMode), submodule: response.submodule },
        hunks: request.hunkEligible
          ? { source: { patch, submodule: response.submodule }, anchors: getPatchHunkAnchors(patch), patchAt: (index) => extractHunkPatch(patch, index) }
          : undefined,
      };
    } catch (error) {
      const unavailable = pathUnavailableError.safeParse(error);
      if (!unavailable.success) throw error;
      const { reason } = unavailable.data;
      if (reason === "path_not_found") onPathMissing(directory);
      return { failure: { kind: "unavailable", reason } };
    }
  };
}
