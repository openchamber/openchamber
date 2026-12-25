import type { GitStatus } from '@/lib/api/types';
import type { I18nKey, I18nParams } from '@/lib/i18n';
import type { ChangedFile } from '../diffView/types';
import type { ChangesGroupConfig } from './ChangesPanel';
import type { GitIndexMutationDirection } from './gitIndexMutationQueue';
import { workingSectionId, type WorkingEntry, type WorkingSection } from './workingEntry';

export type WorkingChangesGroup = ChangesGroupConfig & {
  repository: string;
  section: WorkingSection;
};

export const revertFileQuestion = (group: ChangesGroupConfig, path: string, t: (key: I18nKey, params?: I18nParams) => string): string => (
  group.repositoryName
    ? t('gitView.repositories.revertFileInDescription', { path, name: group.repositoryName })
    : t('gitView.changes.revertFileDescription', { path })
);

export const entryOf = (group: WorkingChangesGroup, path: string): WorkingEntry => (
  { repository: group.repository, section: group.section, path }
);

export const buildWorkingChangeGroups = ({ repository, repositoryName, staged, unstaged, reverting, diffStats, t, onMove, onRevertFile, onViewDiff }: {
  repository: string;
  repositoryName?: string;
  staged: ChangedFile[];
  unstaged: ChangedFile[];
  reverting: NonNullable<ChangesGroupConfig['reverting']>;
  diffStats?: GitStatus['diffStats'];
  t: (key: I18nKey, params?: I18nParams) => string;
  onMove: (repository: string, paths: string[], direction: GitIndexMutationDirection) => void;
  onRevertFile: (repository: string, path: string) => void;
  onViewDiff: (path: string, staged: boolean, repository: string) => void;
}): WorkingChangesGroup[] => {
  const groups: WorkingChangesGroup[] = [];
  if (staged.length > 0) {
    groups.push({
      id: workingSectionId(repository, 'staged'),
      repository,
      section: 'staged',
      repositoryName,
      reverting,
      diffStats,
      title: t('gitView.changes.stagedTitle'),
      entries: staged,
      statsScope: 'staged',
      actionSymbol: '-',
      actionAllLabel: t('gitView.changes.unstageAllAria'),
      getActionLabel: (path) => t('gitView.changes.unstageFileAria', { path }),
      onActionFile: (path) => onMove(repository, [path], 'unstage'),
      onActionAll: (paths) => onMove(repository, paths, 'unstage'),
      onViewDiff: (path) => onViewDiff(path, true, repository),
      onRevertFile: (path) => onRevertFile(repository, path),
      showRevertActions: false,
      accent: true,
    });
  }
  if (unstaged.length > 0) {
    groups.push({
      id: workingSectionId(repository, 'unstaged'),
      repository,
      section: 'unstaged',
      repositoryName,
      reverting,
      diffStats,
      title: t('gitView.changes.title'),
      entries: unstaged,
      statsScope: 'working',
      actionSymbol: '+',
      actionAllLabel: t('gitView.changes.stageAllAria'),
      getActionLabel: (path) => t('gitView.changes.stageFileAria', { path }),
      onActionFile: (path) => onMove(repository, [path], 'stage'),
      onActionAll: (paths) => onMove(repository, paths, 'stage'),
      onViewDiff: (path) => onViewDiff(path, false, repository),
      onRevertFile: (path) => onRevertFile(repository, path),
    });
  }
  return groups;
};
