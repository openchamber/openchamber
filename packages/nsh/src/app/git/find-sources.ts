import { createFindDiffBatchReader } from "@/components/views/diffFind/findDiffBatch";
import { resolveFindDiff } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";
import { DEFAULT_CONTEXT_DIFF_LINES, FULL_CONTEXT_DIFF_LINES } from "@/components/views/diffView/diffContextLines";
import type { ComparisonDiffResult, DiffData, FileEntry } from "@/components/views/diffView/types";
import { GitPathUnavailableError } from "@/lib/api/git-path-diff";
import type { GitAPI, GitPathDiffResponse } from "@/lib/api/types";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";

import {
  comparisonResultDiffData, createTextDiffDataFromPatch, findDataToFileDiff, isStagedStatusFile, isWorkingStatusFile, toAbsolutePath, toNestedFileEntries,
} from "../../ui/diff-data";
import { pathUnavailableReason } from "./diff-reads";

export type WorkingFindRow = {
  key: string;
  directory: string;
  file: FileEntry;
  staged: boolean;
  full: boolean;
  layout: DiffFindSource["layout"];
  revision: string;
};

function searchableDiff(path: string, response: GitPathDiffResponse, full: boolean, hideWhitespace: boolean) {
  const data = { ...createTextDiffDataFromPatch(path, response.diff, full ? "full" : "patch"), submodule: response.submodule };
  return resolveFindDiff(findDataToFileDiff(path, data), hideWhitespace, full);
}

async function nestedSources(git: GitAPI, nested: string, key: string, layout: DiffFindSource["layout"], revision: string, hideWhitespace: boolean) {
  const status = await git.getGitStatus(nested, { fresh: true });
  return {
    nestedSources: toNestedFileEntries(status).map((file): DiffFindSource => ({
      filePath: `${key}${file.path}`, layout, revision,
      load: async () => {
        if (!git.getGitDiff || hasFileVersionsDiff(file.path)) return null;
        const response = await git.getGitDiff(nested, {
          path: file.path, previousPath: file.previousPath, contextLines: DEFAULT_CONTEXT_DIFF_LINES,
          staged: isStagedStatusFile(file) && !isWorkingStatusFile(file),
        });
        return searchableDiff(file.path, response, false, hideWhitespace);
      },
    })),
  };
}

export function workingFindSources(git: GitAPI | null | undefined, rows: readonly WorkingFindRow[], hideWhitespace: boolean): DiffFindSource[] {
  const readBatch = createFindDiffBatchReader();
  const currentRuntime = captureRuntimeInstance();
  const batchable = ({ file }: WorkingFindRow) => !file.previousPath && !hasFileVersionsDiff(file.path);
  const groupOf = ({ directory, staged, full }: WorkingFindRow) => JSON.stringify([directory, staged, full]);
  const groups = new Map<string, WorkingFindRow[]>();
  for (const row of rows) {
    const key = groupOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return rows.map((row): DiffFindSource => {
    const { key, directory, file, staged, full, layout, revision } = row;
    const contextLines = full ? FULL_CONTEXT_DIFF_LINES : DEFAULT_CONTEXT_DIFF_LINES;
    return {
      filePath: key, layout, revision,
      load: async () => {
        if (!currentRuntime() || !git?.getGitDiff || hasFileVersionsDiff(file.path)) return null;
        try {
          const getGitDiffs = git.getGitDiffs;
          const peers = groups.get(groupOf(row)) ?? [];
          const batch = getGitDiffs && !file.previousPath ? await readBatch({
            directory, filePath: file.path, revision, staged, contextLines, getGitDiffs,
            peers: peers.filter(batchable).map((peer) => ({ filePath: peer.file.path, revision: peer.revision })),
          }) : null;
          if (!currentRuntime()) return null;
          if (batch && !batch.ok && batch.reason) throw new GitPathUnavailableError(batch.error, batch.reason);
          const response = batch?.ok ? batch.diff : await git.getGitDiff(directory, { path: file.path, staged, contextLines, previousPath: file.previousPath });
          return searchableDiff(file.path, response, full, hideWhitespace);
        } catch (error) {
          if (!currentRuntime()) return null;
          const reason = error instanceof Error ? pathUnavailableReason(error) : undefined;
          if (reason === "nested_repository") return nestedSources(git, toAbsolutePath(directory, file.path), key, layout, revision, hideWhitespace);
          if (reason === "path_not_found" || reason === "untracked_directory") return null;
          throw error;
        }
      },
    };
  });
}

export const turnFindDiff = (path: string, data: DiffData | undefined, hideWhitespace: boolean) =>
  resolveFindDiff(data ? findDataToFileDiff(path, data) : null, hideWhitespace);

export async function comparisonFindDiff(input: {
  path: string;
  full: boolean;
  shown: ComparisonDiffResult | undefined;
  read: (path: string) => Promise<ComparisonDiffResult>;
  readFull: ((path: string) => Promise<ComparisonDiffResult>) | undefined;
  hideWhitespace: boolean;
}) {
  const { path, full, shown, read, readFull, hideWhitespace } = input;
  const cached = !full && shown ? comparisonResultDiffData(path, shown) : null;
  if (cached) return resolveFindDiff(findDataToFileDiff(path, cached), hideWhitespace);
  const result = full && readFull ? await readFull(path) : await read(path);
  if (result.status === "error") throw new Error(result.message);
  const data = comparisonResultDiffData(path, result);
  return resolveFindDiff(data ? findDataToFileDiff(path, data) : null, hideWhitespace, full);
}
