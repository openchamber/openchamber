import React from 'react';

import { Button } from '@/components/ui/button';
import { FileTreeChevron } from '@/components/views/files/FileTreeRowParts';
import { useI18n } from '@/lib/i18n';
import type { ProjectRepository } from '@/lib/projectRepositories';
import { cn } from '@/lib/utils';

const ROW_CLASS = 'flex min-h-11 w-full min-w-0 items-center gap-2 rounded-md px-2 text-start touch-manipulation focus:outline-none active:bg-interactive-hover';
const ACTIVE_CLASS = 'bg-interactive-selection text-interactive-selection-foreground';
const NAME_CLASS = 'min-w-0 truncate typography-ui-label';
const FACT_CLASS = 'min-w-0 shrink truncate typography-meta text-muted-foreground';

const RepositoryFacts: React.FC<{ repository: ProjectRepository }> = ({ repository }) => {
  const { t } = useI18n();
  const { branch, ahead, behind } = repository;
  return (
    <>
      {branch ? <span dir="ltr" className={FACT_CLASS}>{branch}</span> : null}
      {ahead > 0 || behind > 0 ? (
        <span dir="auto" className="shrink-0 typography-micro tabular-nums text-muted-foreground">
          {t('gitView.sync.syncCounts', { behind, ahead })}
        </span>
      ) : null}
    </>
  );
};

export const MobileRepositoryRow: React.FC<{
  repository: ProjectRepository;
  shownCount: number;
  active: boolean;
  onActivate: (directory: string) => void;
}> = ({ repository, shownCount, active, onActivate }) => {
  const { t } = useI18n();
  const count = shownCount;
  const changed = count === 1
    ? t('gitView.repositories.changedFilesSingle', { count })
    : t('gitView.repositories.changedFilesPlural', { count });
  return (
    <button
      type="button"
      data-repository-row={repository.directory}
      aria-current={active ? 'true' : undefined}
      onClick={() => onActivate(repository.directory)}
      className={cn(ROW_CLASS, active && ACTIVE_CLASS)}
    >
      <span dir="ltr" className={cn(NAME_CLASS, 'font-semibold')}>{repository.label}</span>
      <RepositoryFacts repository={repository} />
      <span className="min-w-2 flex-1" />
      {repository.files.length > 0 ? (
        <span className="shrink-0 typography-meta tabular-nums text-muted-foreground" aria-label={changed}>{count}</span>
      ) : (
        <span className="shrink-0 typography-meta text-muted-foreground">{t('gitView.repositories.noChanges')}</span>
      )}
    </button>
  );
};

const MobileUnreadRepositoryRow: React.FC<{
  repository: ProjectRepository;
  onRetry: (directory: string) => void;
}> = ({ repository, onRetry }) => {
  const { t } = useI18n();
  return (
    <div data-repository-row={repository.directory} className="flex min-h-11 w-full min-w-0 items-center gap-2 px-2">
      <span dir="ltr" className={cn(NAME_CLASS, 'font-semibold')}>{repository.label}</span>
      <span className="min-w-0 flex-1 truncate typography-meta text-[var(--status-error)]">
        {t('gitView.repositories.couldNotRead')}
      </span>
      <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => onRetry(repository.directory)}>
        {t('gitView.empty.retryDiscovery')}
      </Button>
    </div>
  );
};

const MobileCleanRepositories: React.FC<{
  repositories: readonly ProjectRepository[];
  followsOthers: boolean;
  activeDirectory: string;
  expanded: boolean;
  onToggle: () => void;
  onActivate: (directory: string) => void;
}> = ({ repositories, followsOthers, activeDirectory, expanded, onToggle, onActivate }) => {
  const { t } = useI18n();
  const opening = React.useRef(false);
  const revealWhenOpened = React.useCallback((node: HTMLDivElement | null) => {
    if (!node || !opening.current) return;
    opening.current = false;
    node.scrollIntoView({ block: 'nearest' });
  }, []);
  const count = repositories.length;
  if (count === 0) return null;
  const single = count === 1;
  const label = followsOthers
    ? t(single ? 'gitView.repositories.moreWithoutChangesSingle' : 'gitView.repositories.moreWithoutChangesPlural', { count })
    : t(single ? 'gitView.repositories.withoutChangesSingle' : 'gitView.repositories.withoutChangesPlural', { count });
  return (
    <div data-clean-repositories="">
      <button
        type="button"
        onClick={() => {
          opening.current = !expanded;
          onToggle();
        }}
        aria-expanded={expanded}
        className={cn(ROW_CLASS, 'text-muted-foreground')}
      >
        <FileTreeChevron expanded={expanded} />
        <span className="min-w-0 truncate typography-ui-label">{label}</span>
      </button>
      {expanded ? (
        <div ref={revealWhenOpened}>
          {repositories.map((repository) => (
            <button
              key={repository.directory}
              type="button"
              data-repository-row={repository.directory}
              aria-current={repository.directory === activeDirectory ? 'true' : undefined}
              onClick={() => onActivate(repository.directory)}
              className={cn(ROW_CLASS, 'ps-7', repository.directory === activeDirectory && ACTIVE_CLASS)}
            >
              <span dir="ltr" className={NAME_CLASS}>{repository.label}</span>
              <RepositoryFacts repository={repository} />
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
};

export const MobileRepositoryListEnd: React.FC<{
  clean: readonly ProjectRepository[];
  unread: readonly ProjectRepository[];
  incomplete: boolean;
  discoveryFailed: boolean;
  followsOthers: boolean;
  activeDirectory: string;
  cleanExpanded: boolean;
  onToggleClean: () => void;
  onActivate: (directory: string) => void;
  onRetry: (directory: string) => void;
  onRetryDiscovery: () => void;
}> = ({ clean, unread, incomplete, discoveryFailed, followsOthers, activeDirectory, cleanExpanded, onToggleClean, onActivate, onRetry, onRetryDiscovery }) => {
  const { t } = useI18n();
  return (
    <>
      {unread.map((repository) => (
        <MobileUnreadRepositoryRow key={repository.directory} repository={repository} onRetry={onRetry} />
      ))}
      <MobileCleanRepositories
        repositories={clean}
        followsOthers={followsOthers}
        activeDirectory={activeDirectory}
        expanded={cleanExpanded}
        onToggle={onToggleClean}
        onActivate={onActivate}
      />
      {incomplete ? (
        <p data-repository-search-incomplete="" className="px-2 py-2 typography-meta text-muted-foreground">
          {t('gitView.repositories.searchIncomplete')}
        </p>
      ) : null}
      {discoveryFailed ? (
        <div data-repository-search-failed="" className="flex min-h-11 w-full min-w-0 items-center gap-2 px-2">
          <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground">
            {t('gitView.repositories.searchFailed')}
          </span>
          <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={onRetryDiscovery}>
            {t('gitView.empty.retryDiscovery')}
          </Button>
        </div>
      ) : null}
    </>
  );
};
