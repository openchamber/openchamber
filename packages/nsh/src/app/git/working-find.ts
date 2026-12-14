import { useCallback, useMemo } from "react";

import { createFindDiffBatchReader } from "@/components/views/diffFind/findDiffBatch";
import { resolveFindDiff } from "@/components/views/diffFind/useDiffFind";
import type { DiffFindSource } from "@/components/views/diffFind/useDiffFind";
import { DEFAULT_CONTEXT_DIFF_LINES, FULL_CONTEXT_DIFF_LINES } from "@/components/views/diffView/diffContextLines";
import { parseWorkingEntryKey, sectionEntryKey, workingEntryKey, workingSectionId } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { entryOf } from "@/components/views/git/workingChangeGroups";
import { GitPathUnavailableError } from "@/lib/api/git-path-diff";
import type { GitAPI, GitPathDiffResponse } from "@/lib/api/types";
import { captureRuntimeInstance, getRuntimeKey } from "@/lib/runtime-switch";
import { hasFileVersionsDiff } from "@/lib/toolHelpers";

import { fileDiffRevision } from "../../lib/file-diff-revision";
import type { useGitViewModel } from "../../ported/components/views/useGitViewModel";
import {
  createTextDiffDataFromPatch, diffDataToFileDiff, isFindRevealFor, isStagedStatusFile, isWorkingStatusFile, toAbsolutePath,
  toNestedFileEntries, toWorkingFileEntry,
} from "../../ui/diff-data";
import type { MultiFileDiffEntryProps } from "../../ui/multi-file-diff-entry";
import { pathUnavailableReason } from "./diff-reads";
import { useGitFind } from "./git-find";

type Model = ReturnType<typeof useGitViewModel>;
type FindActions = Pick<MultiFileDiffEntryProps, "registerViewerRef" | "onFindWordRequest" | "onFullContextChange" | "findReveal">;

function searchableDiff(path: string, response: GitPathDiffResponse, full: boolean, hideWhitespace: boolean) {
  const data = { ...createTextDiffDataFromPatch(path, response.diff, full ? "full" : "patch"), submodule: response.submodule };
  return resolveFindDiff(diffDataToFileDiff(path, data), hideWhitespace);
}

async function nestedSources(git: GitAPI, entry: WorkingEntry, key: string, layout: DiffFindSource["layout"], revision: string, hideWhitespace: boolean) {
  const directory = toAbsolutePath(entry.repository, entry.path);
  const status = await git.getGitStatus(directory, { fresh: true });
  return {
    nestedSources: toNestedFileEntries(status).map((file): DiffFindSource => ({
      filePath: `${key}${file.path}`, layout, revision,
      load: async () => {
        if (!git.getGitDiff || hasFileVersionsDiff(file.path)) return null;
        const response = await git.getGitDiff(directory, {
          path: file.path, previousPath: file.previousPath, contextLines: DEFAULT_CONTEXT_DIFF_LINES,
          staged: isStagedStatusFile(file) && !isWorkingStatusFile(file),
        });
        return searchableDiff(file.path, response, false, hideWhitespace);
      },
    })),
  };
}

export function useWorkingGitFind(model: Model, active: boolean) {
  const { git, changeGroups, contentRevisionOf, workingDiffStatsOf, diffHideWhitespace, getWorkingLayoutForFile, currentDirectory } = model;
  const runtimeKey = getRuntimeKey();
  const buildSources = useCallback((isFullContext: (key: string) => boolean) => {
    const readBatch = createFindDiffBatchReader();
    const currentRuntime = captureRuntimeInstance();
    const groups = changeGroups.map((group) => {
      const stats = workingDiffStatsOf(group.repository);
      return group.entries.map((status) => {
        const file = toWorkingFileEntry(status, group.statsScope, stats);
        const entry = entryOf(group, file.path);
        const key = workingEntryKey(entry);
        const full = isFullContext(key);
        const version = fileDiffRevision(file, contentRevisionOf(entry.repository, file.path));
        const revision = JSON.stringify([runtimeKey, entry.section, full, diffHideWhitespace, version]);
        return { file, entry, key, full, revision };
      });
    });
    return groups.flatMap((peers) => peers.map(({ file, entry, key, full, revision }): DiffFindSource => {
      const directory = entry.repository;
      const layout = getWorkingLayoutForFile(file.path);
      const staged = entry.section === "staged";
      const contextLines = full ? FULL_CONTEXT_DIFF_LINES : DEFAULT_CONTEXT_DIFF_LINES;
      return {
        filePath: key, layout, revision,
        load: async () => {
          if (!currentRuntime() || !git?.getGitDiff || hasFileVersionsDiff(file.path)) return null;
          try {
            const getGitDiffs = git.getGitDiffs;
            const batch = getGitDiffs && !file.previousPath ? await readBatch({
              directory, filePath: file.path, revision, staged, contextLines, getGitDiffs,
              peers: peers.filter((peer) => peer.full === full && !peer.file.previousPath && !hasFileVersionsDiff(peer.file.path))
                .map((peer) => ({ filePath: peer.file.path, revision: peer.revision })),
            }) : null;
            if (!currentRuntime()) return null;
            if (batch && !batch.ok && batch.reason) throw new GitPathUnavailableError(batch.error, batch.reason);
            const response = batch?.ok ? batch.diff : await git.getGitDiff(directory, { path: file.path, staged, contextLines, previousPath: file.previousPath });
            return searchableDiff(file.path, response, full, diffHideWhitespace);
          } catch (error) {
            if (!currentRuntime()) return null;
            const reason = error instanceof Error ? pathUnavailableReason(error) : undefined;
            if (reason === "nested_repository") return nestedSources(git, entry, key, layout, revision, diffHideWhitespace);
            if (reason === "path_not_found" || reason === "untracked_directory") return null;
            throw error;
          }
        },
      };
    }));
  }, [changeGroups, contentRevisionOf, diffHideWhitespace, getWorkingLayoutForFile, git, runtimeKey, workingDiffStatsOf]);

  const available = Boolean(git?.getGitDiff) && changeGroups.some((group) => group.entries.length > 0);
  const find = useGitFind(buildSources, active && available, JSON.stringify([runtimeKey, currentDirectory]));
  const { onFullContextChange, openOnWord, registerViewer } = find;
  const handlersIn = useMemo(() => {
    const sections = new Map<string, Omit<FindActions, "findReveal">>();
    return (section: string) => {
      const existing = sections.get(section);
      if (existing) return existing;
      const handlers: Omit<FindActions, "findReveal"> = {
        registerViewerRef: (path, handle) => registerViewer(sectionEntryKey(section, path), handle),
        onFindWordRequest: (path, request) => openOnWord(sectionEntryKey(section, path), request),
        onFullContextChange: (path, full) => onFullContextChange(sectionEntryKey(section, path), full),
      };
      sections.set(section, handlers);
      return handlers;
    };
  }, [onFullContextChange, openOnWord, registerViewer]);
  const match = find.reveal?.match;
  const target = match ? parseWorkingEntryKey(match.key) : null;
  const revealRequest = useMemo(() => {
    if (!find.reveal) return undefined;
    const { match: { key, nonce }, mounted } = find.reveal;
    const entry = parseWorkingEntryKey(key);
    return entry ? { entry, nonce, mounted } : undefined;
  }, [find.reveal]);
  const entryActions = (entry: WorkingEntry): FindActions => {
    const section = workingSectionId(entry.repository, entry.section);
    const reveal = match && target && section === workingSectionId(target.repository, target.section) && isFindRevealFor(entry.path, target.path)
      ? { key: target.path, nonce: match.nonce }
      : null;
    return { ...handlersIn(section), findReveal: reveal };
  };
  return {
    bar: available ? find.bar : undefined,
    entryActions,
    revealRequest,
  };
}
