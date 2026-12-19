import { useCallback, useMemo } from "react";

import { parseWorkingEntryKey, sectionEntryKey, workingEntryKey, workingSectionId } from "@/components/views/git/workingEntry";
import type { WorkingEntry } from "@/components/views/git/workingEntry";
import { entryOf } from "@/components/views/git/workingChangeGroups";
import { getRuntimeKey } from "@/lib/runtime-switch";

import { fileDiffRevision } from "../../lib/file-diff-revision";
import type { useGitViewModel } from "../../ported/components/views/useGitViewModel";
import { isFindRevealFor, toWorkingFileEntry } from "../../ui/diff-data";
import type { MultiFileDiffEntryProps } from "../../ui/multi-file-diff-entry";
import { workingFindSources } from "./find-sources";
import { useGitFind } from "./git-find";

type Model = ReturnType<typeof useGitViewModel>;
type FindActions = Pick<MultiFileDiffEntryProps, "registerViewerRef" | "onFindWordRequest" | "onFullContextChange" | "findReveal">;

export function useWorkingGitFind(model: Model, active: boolean) {
  const { git, changeGroups, contentRevisionOf, workingDiffStatsOf, diffHideWhitespace, getWorkingLayoutForFile, currentDirectory } = model;
  const runtimeKey = getRuntimeKey();
  const buildSources = useCallback((isFullContext: (key: string) => boolean) => {
    const rows = changeGroups.flatMap((group) => {
      const stats = workingDiffStatsOf(group.repository);
      return group.entries.map((status) => {
        const file = toWorkingFileEntry(status, group.statsScope, stats);
        const entry = entryOf(group, file.path);
        const key = workingEntryKey(entry);
        const full = isFullContext(key);
        const version = fileDiffRevision(file, contentRevisionOf(entry.repository, file.path));
        return {
          key, file, full, directory: entry.repository, staged: entry.section === "staged", layout: getWorkingLayoutForFile(file.path),
          revision: JSON.stringify([runtimeKey, entry.section, full, diffHideWhitespace, version]),
        };
      });
    });
    return workingFindSources(git, rows, diffHideWhitespace);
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
