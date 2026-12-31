import React from 'react';

import { Icon } from '@/components/icon/Icon';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';

import type { GitDirectoriesEntry } from '@/lib/gitDirectories';
import { buildRepositoryTree, repositoryKindOf, repositoryLabel } from '@/lib/nestedRepositories';
import { cn } from '@/lib/utils';

type NestedRepoPickerProps = {
  repositories: string[];
  selectedRepository: string | null;
  onSelectRepository: (repository: string) => void;
  repositoryRoot?: string;
  repositoryEntries?: ReadonlyMap<string, GitDirectoriesEntry>;
};

const KIND_ICON = {
  root: 'folder-3',
  repository: 'git-repository',
  nested: 'git-branch',
  submodule: 'node-tree',
} as const;

const DEPTH_STEP_PX = 14;

export const NestedRepoPicker: React.FC<NestedRepoPickerProps> = ({
  repositories,
  selectedRepository,
  onSelectRepository,
  repositoryRoot,
  repositoryEntries,
}) => {
  const { t } = useI18n();
  const rows = React.useMemo(
    () => buildRepositoryTree(repositories, repositoryRoot, repositoryEntries),
    [repositories, repositoryRoot, repositoryEntries],
  );

  const relativePath = (repository: string): string => repositoryLabel(repository, repositoryRoot ?? repository);

  return (
    <Select
      value={selectedRepository ?? undefined}
      onValueChange={(value) => {
        if (value) {
          onSelectRepository(value);
        }
      }}
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <SelectTrigger
            data-git-header-repository=""
            className="min-w-0 max-w-[13rem] gap-1.5 px-2 py-1"
            aria-label={t('gitView.empty.selectRepositoryPlaceholder')}
          >
            <Icon
              name={KIND_ICON[repositoryKindOf(selectedRepository ?? '', repositoryRoot, repositoryEntries)]}
              className="size-3.5 shrink-0 text-muted-foreground"
            />
            <span className="grid min-w-0 grid-cols-[minmax(0,max-content)]">
              <span className="truncate font-medium text-start">
                {selectedRepository ? relativePath(selectedRepository) : ''}
              </span>
            </span>
          </SelectTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.git.switchRepository')}</TooltipContent>
      </Tooltip>
      <SelectContent align="start">
        {rows.map((row) => (
          <SelectItem key={row.path} value={row.path}>
            <span
              className="flex min-w-0 items-center gap-1.5"
              style={row.depth > 0 ? { paddingInlineStart: `${row.depth * DEPTH_STEP_PX}px` } : undefined}
            >
              <Icon name={KIND_ICON[row.kind]} className={cn('size-3.5 shrink-0 text-muted-foreground')} />
              <span className="truncate">{relativePath(row.path)}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
};
