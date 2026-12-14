import { z } from "zod";

import { DEFAULT_CONTEXT_DIFF_LINES } from "@/components/views/diffView/diffContextLines";
import type { GitPathUnavailableReason } from "@/lib/api/git-path-diff";
import type { GitAPI } from "@/lib/api/types";
import { extractHunkPatch, getPatchHunkAnchors, haveMatchingPatchVersions } from "@/lib/diff/patchFileDiff";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";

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

export function localDiffReader(git: () => Pick<GitAPI, "getGitDiff" | "getGitFileDiff"> | null, onPathMissing: (directory: string) => void): LocalDiffReader {
  return async (request) => {
    const api = git();
    const { directory, file, staged } = request;
    if (!api?.getGitDiff || !api.getGitFileDiff) throw new Error("Git diff is unavailable on this runtime");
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
      const [response, normal] = await Promise.all([
        api.getGitDiff(directory, { path: file.path, staged, contextLines: request.contextLines, previousPath: file.previousPath }),
        request.hunkEligible && readsWholeFile
          ? api.getGitDiff(directory, { path: file.path, staged, contextLines: DEFAULT_CONTEXT_DIFF_LINES, previousPath: file.previousPath })
          : null,
      ]);
      const patch = normal?.diff ?? response.diff;
      if (normal && /^@@\s/m.test(patch) && response.diff !== patch && !haveMatchingPatchVersions(response.diff, patch)) {
        throw new Error(t("diffView.hunk.unavailable"));
      }
      return {
        data: { ...createTextDiffDataFromPatch(file.path, response.diff, request.contextMode), submodule: response.submodule },
        hunks: request.hunkEligible
          ? { anchors: getPatchHunkAnchors(patch), patchAt: (index) => extractHunkPatch(patch, index) }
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
