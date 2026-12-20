import React from 'react';
import type { GitComparisonFile } from '@/hooks/useGitComparison';
import { LIST_ROUTE, type ChangesMode, type ChangesRoute } from '@/hooks/useMobileChangesNavigation';
import { useUIStore } from '@/stores/useUIStore';
import { phoneChangesViewMode } from '@/stores/ui/changesViewMode';
import { fileDiffFromPatch, isBinaryPatch } from '@/lib/diff/patchFileDiff';
import { statusToGitCode, type TurnSnapshotDiff } from '@/components/views/turnSnapshotDiff';
import type { DiffData } from '@/components/views/diffView/types';
import { useDiffReviewedFiles } from '@/components/views/diffView/useDiffReviewedFiles';
import { changesTreeFileOrder } from '@/components/views/git/changesTree';
import { useWorkingReviewedFiles } from '@/components/views/git/useWorkingReviewedFiles';
import { entryOf, type WorkingChangesGroup } from '@/components/views/git/workingChangeGroups';
import { sameWorkingEntry, type WorkingEntry } from '@/components/views/git/workingEntry';

export function useMobileTurnFiles(diffs: TurnSnapshotDiff[]) {
  return React.useMemo(() => {
    const files: GitComparisonFile[] = [];
    const data = new Map<string, DiffData>();
    for (const diff of diffs) {
      if (!diff.file) continue;
      files.push({
        path: diff.file,
        status: statusToGitCode(diff.status),
        insertions: diff.additions ?? 0,
        deletions: diff.deletions ?? 0,
      });
      if (typeof diff.patch === 'string') {
        const isBinary = isBinaryPatch(diff.patch);
        data.set(diff.file, {
          original: '',
          modified: '',
          patch: diff.patch,
          isBinary,
          fileDiff: isBinary ? undefined : fileDiffFromPatch(diff.file, diff.patch, { complete: true }),
        });
      } else {
        data.set(diff.file, { original: diff.before ?? '', modified: diff.after ?? '' });
      }
    }
    files.sort((a, b) => a.path.localeCompare(b.path));
    return { files, data };
  }, [diffs]);
}

type ComparisonReviewInput = Omit<Parameters<typeof useDiffReviewedFiles>[0], 'runtimeKey' | 'changedFiles'>;

export function useMobileChangesReview({
  runtimeKey, mode, groups, selectedDiff, comparison, openWorkingFile, setRoute, clearCommentTargets,
}: {
  runtimeKey: string;
  mode: ChangesMode;
  groups: WorkingChangesGroup[];
  selectedDiff: DiffData | null;
  comparison: ComparisonReviewInput & { files: GitComparisonFile[] | null; key: string | null };
  openWorkingFile: (entry: WorkingEntry) => void;
  setRoute: (route: ChangesRoute) => void;
  clearCommentTargets: () => void;
}) {
  const [unreviewedOnly, setUnreviewedOnly] = React.useState(false);
  const changesInTreeOrder = useUIStore((state) => phoneChangesViewMode(state) === 'tree');
  const working = useWorkingReviewedFiles({ runtimeKey, groups });
  const comparisonReviewFiles = React.useMemo(
    () => (comparison.files ?? []).map((file) => ({ ...file, index: '', working_dir: file.status, isNew: file.status === 'A' })),
    [comparison.files],
  );
  const compared = useDiffReviewedFiles({ ...comparison, runtimeKey, changedFiles: comparisonReviewFiles });
  const isWorkingReviewed = working.isReviewed;
  const shownChangeGroups = React.useMemo<WorkingChangesGroup[]>(
    () => unreviewedOnly ? groups.map((group) => (
      { ...group, entries: group.entries.filter((file) => !isWorkingReviewed(entryOf(group, file.path))) }
    )).filter((group) => group.entries.length > 0) : groups,
    [groups, isWorkingReviewed, unreviewedOnly],
  );
  const finishReviewStep = () => {
    if (unreviewedOnly) setRoute(LIST_ROUTE);
  };
  const toggleWorkingReview = (entry: WorkingEntry) => {
    const wasReviewed = working.isReviewed(entry);
    working.toggleReviewed(entry, selectedDiff);
    if (wasReviewed) return;
    const order = groups.flatMap((group) => {
      const entries = changesInTreeOrder ? changesTreeFileOrder(group.entries) : group.entries;
      return entries.map((file) => entryOf(group, file.path));
    });
    const index = order.findIndex((candidate) => sameWorkingEntry(candidate, entry));
    const next = order.find((candidate, position) => position > index && !working.isReviewed(candidate));
    if (next) openWorkingFile(next);
    else finishReviewStep();
  };
  const toggleComparisonReview = (path: string) => {
    compared.toggleReviewed(path, null);
    if (compared.reviewedPaths.has(path)) return;
    const index = comparison.files?.findIndex((entry) => entry.path === path) ?? -1;
    const next = comparison.files?.find((entry, position) => position > index && !compared.reviewedPaths.has(entry.path));
    clearCommentTargets();
    if (next && mode === 'turn') setRoute({ type: 'turn', path: next.path });
    else if (next && comparison.key) setRoute({ type: 'comparison', path: next.path, sourceKey: comparison.key });
    else finishReviewStep();
  };
  return {
    unreviewedOnly, setUnreviewedOnly, shownChangeGroups, toggleWorkingReview, toggleComparisonReview,
    isWorkingReviewed,
    comparisonReviewedPaths: compared.reviewedPaths,
  };
}
