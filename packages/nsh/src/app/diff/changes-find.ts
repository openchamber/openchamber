import { useCallback } from "react";

import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";
import type { useDiffViewComparisons } from "@/components/views/diffView/useDiffViewComparisons";
import type { DiffScope, FileEntry } from "@/components/views/diffView/types";
import type { GitAPI } from "@/lib/api/types";

import { fileDiffRevision } from "../../lib/file-diff-revision";
import { findPayloadRevision } from "../../ui/diff-data";
import { comparisonFindDiff, turnFindDiff, workingFindSources } from "../git/find-sources";
import { useGitFind } from "../git/git-find";

type ChangesFindInput = {
  visible: boolean;
  runtimeKey: string;
  directory: string | undefined;
  git: GitAPI;
  scope: DiffScope;
  files: FileEntry[];
  comparisons: ReturnType<typeof useDiffViewComparisons>;
  turn: string;
  hideWhitespace: boolean;
  stagedOf: (path: string) => boolean;
  layoutFor: (file: FileEntry) => DiffFindSource["layout"];
  contentRevisionOf: (path: string) => number;
};

export function useChangesFind(input: ChangesFindInput) {
  const { visible, runtimeKey, directory, git, scope, files, comparisons, turn, hideWhitespace, stagedOf, layoutFor, contentRevisionOf } = input;
  const { comparisonDiffData, comparisonPathRevisions, comparisonRangeKey, lastTurnDiffData, fetchComparisonDiffEntry, loadFullComparisonDiff } = comparisons;
  const buildSources = useCallback((isFullContext: (path: string) => boolean): readonly DiffFindSource[] => {
    if (scope === "all" || scope === "working" || scope === "staged") {
      return directory ? workingFindSources(git, files.map((file) => {
        const full = isFullContext(file.path);
        const staged = stagedOf(file.path);
        return {
          key: file.path, directory, file, staged, full, layout: layoutFor(file),
          revision: JSON.stringify([runtimeKey, staged, full, hideWhitespace, fileDiffRevision(file, contentRevisionOf(file.path))]),
        };
      }), hideWhitespace) : [];
    }
    return files.map((file) => {
      const { path } = file;
      const full = isFullContext(path);
      const content = scope === "turn" ? findPayloadRevision(lastTurnDiffData.get(path)) : comparisonPathRevisions?.get(path);
      return {
        filePath: path, layout: layoutFor(file), revision: JSON.stringify([hideWhitespace, full, content]),
        load: () => scope === "turn"
          ? Promise.resolve(turnFindDiff(path, lastTurnDiffData.get(path), hideWhitespace))
          : comparisonFindDiff({
            path, full, shown: comparisonDiffData.get(path), read: fetchComparisonDiffEntry, readFull: loadFullComparisonDiff, hideWhitespace,
          }),
      };
    });
  }, [
    comparisonDiffData, comparisonPathRevisions, contentRevisionOf, directory, fetchComparisonDiffEntry, files, git, hideWhitespace, lastTurnDiffData, layoutFor,
    loadFullComparisonDiff, runtimeKey, scope, stagedOf,
  ]);
  const selection = scope === "turn" ? turn : comparisonRangeKey;
  return useGitFind(buildSources, visible && files.length > 0, JSON.stringify([runtimeKey, directory, scope, selection]));
}
