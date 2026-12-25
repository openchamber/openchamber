import React from 'react';

import { useReviewedFilesLanes } from '@/hooks/useReviewedFiles';
import { buildDiffFileFingerprint, reviewedFilesScopeKey, type ReviewedFileFingerprint } from '@/lib/reviewedFiles';
import { useReviewedFilesStore } from '@/stores/useReviewedFilesStore';
import { toWorkingFileEntry } from '../diffView/diffData';
import { stillChanged } from '../diffView/changedFiles';
import type { DiffData, FileEntry } from '../diffView/types';
import { useLinesOwed } from './useLinesOwed';
import type { WorkingChangesGroup } from './workingChangeGroups';
import { workingSectionId, type WorkingEntry, type WorkingSection } from './workingEntry';

type Lane = {
  id: string;
  scopeKey: string;
  ready: boolean;
  files: ReadonlyMap<string, FileEntry>;
  fingerprints: ReadonlyMap<string, ReviewedFileFingerprint>;
};

const SECTIONS: readonly WorkingSection[] = ['staged', 'unstaged'];
const NOT_REVIEWED: ReadonlySet<string> = new Set();

export type WorkingReviewedFiles = {
  isReviewed: (entry: WorkingEntry) => boolean;
  toggleReviewed: (entry: WorkingEntry, diffData: DiffData | null) => void;
};

export function useWorkingReviewedFiles({ runtimeKey, groups, onReviewedChange }: {
  runtimeKey: string;
  groups: readonly WorkingChangesGroup[];
  onReviewedChange?: (entry: WorkingEntry, reviewed: boolean) => void;
}): WorkingReviewedFiles {
  const linesOwed = useLinesOwed(groups);
  const lanes = React.useMemo(() => {
    const listed: Lane[] = [];
    for (const repository of new Set(groups.map((group) => group.repository))) {
      for (const section of SECTIONS) {
        const files = new Map<string, FileEntry>();
        for (const group of groups) {
          if (group.repository !== repository || group.section !== section) continue;
          for (const file of stillChanged(group.entries)) files.set(file.path, toWorkingFileEntry(file, group.statsScope, group.diffStats));
        }
        listed.push({
          id: workingSectionId(repository, section),
          scopeKey: reviewedFilesScopeKey(runtimeKey, repository, { kind: 'working-tree', scope: section === 'staged' ? 'staged' : 'working' }),
          ready: !linesOwed.has(repository),
          files,
          fingerprints: new Map([...files].map(([path, file]) => [path, buildDiffFileFingerprint(file)])),
        });
      }
    }
    return listed;
  }, [groups, linesOwed, runtimeKey]);

  const reviewedIn = useReviewedFilesLanes(lanes);
  const reviewed = React.useMemo(() => new Map(lanes.map((lane, index) => [lane.id, reviewedIn[index] ?? NOT_REVIEWED])), [lanes, reviewedIn]);

  const isReviewed = React.useCallback((entry: WorkingEntry) => (
    (reviewed.get(workingSectionId(entry.repository, entry.section)) ?? NOT_REVIEWED).has(entry.path)
  ), [reviewed]);

  const toggleReviewed = React.useCallback((entry: WorkingEntry, diffData: DiffData | null) => {
    const laneId = workingSectionId(entry.repository, entry.section);
    const lane = lanes.find((candidate) => candidate.id === laneId);
    const current = lane?.fingerprints.get(entry.path);
    if (!lane?.ready || !current) return;
    const store = useReviewedFilesStore.getState();
    if (isReviewed(entry)) {
      store.unmarkReviewed(lane.scopeKey, entry.path);
      onReviewedChange?.(entry, false);
      return;
    }
    const file = lane.files.get(entry.path);
    const shownPatch = diffData?.contextMode !== 'full' ? diffData?.patch : undefined;
    store.markReviewed(lane.scopeKey, entry.path, file && shownPatch !== undefined ? buildDiffFileFingerprint(file, { patch: shownPatch }) : current);
    onReviewedChange?.(entry, true);
  }, [isReviewed, lanes, onReviewedChange]);

  return { isReviewed, toggleReviewed };
}
