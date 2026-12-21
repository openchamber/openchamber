import React from 'react';

import type { GitStatus } from '@/lib/api/types';
import type { ProjectRepository } from '@/lib/projectRepositories';
import { isStagedStatusFile, isWorkingStatusFile } from '../diffView/diffData';
import { buildWorkingChangeGroups, type WorkingChangesGroup } from './workingChangeGroups';

type GroupsInput = Omit<Parameters<typeof buildWorkingChangeGroups>[0], 'repository' | 'repositoryName' | 'staged' | 'unstaged' | 'reverting' | 'diffStats'>;

type Built = {
  name: string | undefined;
  files: GitStatus['files'];
  diffStats: GitStatus['diffStats'];
  reverting: { paths: ReadonlySet<string>; everything: boolean };
  input: GroupsInput;
  groups: WorkingChangesGroup[];
};

const NO_GROUPS: WorkingChangesGroup[] = [];

export function useRepositoryChangeGroups(options: GroupsInput & {
  repositories: readonly ProjectRepository[];
  named: boolean;
  revertingOf: (repository: string) => { paths: ReadonlySet<string>; everything: boolean };
}): WorkingChangesGroup[] {
  const { repositories, named, revertingOf, t, onMove, onRevertFile, onViewDiff } = options;
  const builtRef = React.useRef(new Map<string, Built>());
  const sharedRef = React.useRef<WorkingChangesGroup[]>(NO_GROUPS);

  return React.useMemo(() => {
    const input: GroupsInput = { t, onMove, onRevertFile, onViewDiff };
    const built = new Map<string, Built>();
    const groups = repositories.flatMap((repository) => {
      const reverting = revertingOf(repository.directory);
      const before = builtRef.current.get(repository.directory);
      const name = named ? repository.label : undefined;
      const reusable = before && before.name === name && before.files === repository.files && before.diffStats === repository.diffStats && before.reverting.paths === reverting.paths
        && before.reverting.everything === reverting.everything && before.input.t === t && before.input.onMove === onMove
        && before.input.onRevertFile === onRevertFile && before.input.onViewDiff === onViewDiff;
      if (reusable) {
        built.set(repository.directory, before);
        return before.groups;
      }
      const sorted = [...repository.files].sort((first, second) => first.path.localeCompare(second.path));
      const next: Built = {
        name,
        files: repository.files,
        diffStats: repository.diffStats,
        reverting,
        input,
        groups: buildWorkingChangeGroups({
          ...input,
          repository: repository.directory,
          repositoryName: name,
          staged: sorted.filter(isStagedStatusFile),
          unstaged: sorted.filter(isWorkingStatusFile),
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
  }, [named, onMove, onRevertFile, onViewDiff, repositories, revertingOf, t]);
}
