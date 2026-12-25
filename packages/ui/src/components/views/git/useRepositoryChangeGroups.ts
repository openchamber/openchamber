import React from 'react';

import type { GitStatus } from '@/lib/api/types';
import type { ProjectRepository } from '@/lib/projectRepositories';
import { filesLeftOut, withFiles } from '../diffView/changedFiles';
import { keptOn, STAGED_SCOPE, useKeptDiffs, WORKING_SCOPE } from '../diffView/keptDiffs';
import type { FileEntry } from '../diffView/types';
import { isStagedStatusFile, isWorkingStatusFile } from '../diffView/diffData';
import { buildWorkingChangeGroups, type WorkingChangesGroup } from './workingChangeGroups';

type GroupsInput = Omit<Parameters<typeof buildWorkingChangeGroups>[0], 'repository' | 'repositoryName' | 'staged' | 'unstaged' | 'reverting' | 'diffStats'>;

type Built = {
  name: string | undefined;
  files: GitStatus['files'];
  diffStats: GitStatus['diffStats'];
  reverting: { paths: ReadonlySet<string>; everything: boolean };
  input: GroupsInput;
  leftOut: readonly FileEntry[];
  groups: WorkingChangesGroup[];
};

const sameFiles = (first: readonly FileEntry[], second: readonly FileEntry[]): boolean => (
  first.length === second.length && first.every((file, index) => file === second[index])
);

const NO_GROUPS: WorkingChangesGroup[] = [];

export function useRepositoryChangeGroups(options: GroupsInput & {
  repositories: readonly ProjectRepository[];
  named: boolean;
  revertingOf: (repository: string) => { paths: ReadonlySet<string>; everything: boolean };
}): WorkingChangesGroup[] {
  const { repositories, named, revertingOf, t, onMove, onRevertFile, onViewDiff } = options;
  const kept = useKeptDiffs();
  const builtRef = React.useRef(new Map<string, Built>());
  const sharedRef = React.useRef<WorkingChangesGroup[]>(NO_GROUPS);

  return React.useMemo(() => {
    const input: GroupsInput = { t, onMove, onRevertFile, onViewDiff };
    const built = new Map<string, Built>();
    const groups = repositories.flatMap((repository) => {
      const reverting = revertingOf(repository.directory);
      const before = builtRef.current.get(repository.directory);
      const name = named ? repository.label : undefined;
      const keptHere = keptOn(kept, repository.directory, repository.branch);
      const staged = repository.files.filter(isStagedStatusFile);
      const unstaged = repository.files.filter(isWorkingStatusFile);
      const stagedLeftOut = filesLeftOut(staged, keptHere.filter((entry) => entry.scope === STAGED_SCOPE));
      const unstagedLeftOut = filesLeftOut(unstaged, keptHere.filter((entry) => entry.scope === WORKING_SCOPE));
      const leftOut = [...stagedLeftOut, ...unstagedLeftOut];
      const reusable = before && sameFiles(before.leftOut, leftOut) && before.name === name && before.files === repository.files && before.diffStats === repository.diffStats && before.reverting.paths === reverting.paths
        && before.reverting.everything === reverting.everything && before.input.t === t && before.input.onMove === onMove
        && before.input.onRevertFile === onRevertFile && before.input.onViewDiff === onViewDiff;
      if (reusable) {
        built.set(repository.directory, before);
        return before.groups;
      }
      const next: Built = {
        name,
        files: repository.files,
        diffStats: repository.diffStats,
        reverting,
        input,
        leftOut,
        groups: buildWorkingChangeGroups({
          ...input,
          repository: repository.directory,
          repositoryName: name,
          staged: withFiles(staged, stagedLeftOut),
          unstaged: withFiles(unstaged, unstagedLeftOut),
          reverting,
          diffStats: repository.diffStats,
        }),
      };
      built.set(repository.directory, next);
      return next.groups;
    });
    builtRef.current = built;
    const previous = sharedRef.current;
    const same = previous.length === groups.length && previous.every((group, index) => group === groups[index]);
    if (!same) sharedRef.current = groups;
    return sharedRef.current;
  }, [kept, named, onMove, onRevertFile, onViewDiff, repositories, revertingOf, t]);
}
