import { getKeptDiffs, STAGED_SCOPE, WORKING_SCOPE } from '../diffView/keptDiffs';
import { useUnifiedGitPanel } from './useUnifiedGitPanel';
import { workingEntryKey } from './workingEntry';

const commentedWorkingKeys = (): Set<string> => new Set(getKeptDiffs()
  .filter((kept) => kept.scope === WORKING_SCOPE || kept.scope === STAGED_SCOPE)
  .map((kept) => workingEntryKey({ repository: kept.directory, section: kept.scope === STAGED_SCOPE ? 'staged' : 'unstaged', path: kept.path })));

export const useWorkingGitPanel = (options: Omit<Parameters<typeof useUnifiedGitPanel>[0], 'initiallyExpandedKeys'>) => (
  useUnifiedGitPanel({ ...options, initiallyExpandedKeys: commentedWorkingKeys })
);
