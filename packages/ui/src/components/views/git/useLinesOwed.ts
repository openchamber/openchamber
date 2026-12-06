import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { useGitStore } from '@/stores/useGitStore';
import type { WorkingChangesGroup } from './workingChangeGroups';

export function useLinesOwed(groups: readonly WorkingChangesGroup[]): ReadonlySet<string> {
  const repositories = React.useMemo(() => [...new Set(groups.map((group) => group.repository))], [groups]);
  const owed = useGitStore(useShallow((state) => repositories.filter((repository) => state.directories.get(repository)?.linesOwed === true)));
  return React.useMemo(() => new Set(owed), [owed]);
}
