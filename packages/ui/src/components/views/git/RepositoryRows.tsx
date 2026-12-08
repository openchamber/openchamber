import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { ProjectRepository, RepositoryFileAction } from '@/lib/projectRepositories';
import { cn } from '@/lib/utils';
import { FileTreeChevron } from '../files/FileTreeRowParts';

export type RepositoryListing = {
  shown: readonly ProjectRepository[];
  clean: readonly ProjectRepository[];
  unread: readonly ProjectRepository[];
  incomplete: boolean;
  discoveryFailed: boolean;
  directories: readonly string[];
  active: ProjectRepository | null;
  onActivate: (directory: string) => void;
  onAction: (directory: string, action: RepositoryFileAction) => void;
  onRetry: (directory: string) => void;
  onRetryDiscovery: () => void;
};

const ROW_STYLE: React.CSSProperties = { blockSize: 'calc(max(1lh, 1rem) + 0.5rem)' };
const ROW_CLASS = 'group relative flex w-full min-w-0 items-center rounded-md typography-meta select-none';
const TOGGLE_CLASS = 'flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:bg-interactive-hover';
const PICK_CLASS = 'flex min-w-0 flex-1 items-center gap-1.5 self-stretch text-start focus-visible:outline-none';
const NESTED_ROW_CLASS = 'ps-6';

const rowFill = (isActive: boolean): string => (
  isActive
    ? 'text-foreground hover:bg-interactive-hover'
    : 'text-foreground/90 hover:bg-interactive-hover hover:text-foreground'
);

const Dot: React.FC = () => <span aria-hidden className="shrink-0 text-muted-foreground/60">·</span>;

const RepositoryName: React.FC<{ repository: ProjectRepository; strong?: boolean }> = ({ repository, strong = false }) => (
  <span dir="ltr" className={cn('min-w-0 truncate', strong ? 'typography-ui-header font-semibold' : 'typography-meta')}>
    {repository.label}
  </span>
);

const RepositoryFacts: React.FC<{ repository: ProjectRepository }> = ({ repository }) => {
  const { t } = useI18n();
  const { branch, ahead, behind } = repository;
  return (
    <>
      {branch ? (
        <>
          <Dot />
          <span dir="ltr" className="min-w-0 shrink truncate typography-meta text-muted-foreground">{branch}</span>
        </>
      ) : null}
      {ahead > 0 || behind > 0 ? (
        <span dir="auto" className="shrink-0 typography-micro tabular-nums text-muted-foreground">
          {t('gitView.sync.syncCounts', { behind, ahead })}
        </span>
      ) : null}
    </>
  );
};

export const RepositoryRow = React.memo<{
  repository: ProjectRepository;
  shownCount?: number;
  expanded: boolean;
  follows: boolean;
  onToggle: (directory: string) => void;
  onActivate: (directory: string) => void;
  onStageAll?: () => void;
}>(({ repository, shownCount, expanded, follows, onToggle, onActivate, onStageAll }) => {
  const { t } = useI18n();
  const count = shownCount ?? repository.files.length;
  const changed = count === 1
    ? t('gitView.repositories.changedFilesSingle', { count })
    : t('gitView.repositories.changedFilesPlural', { count });
  const stageAllLabel = t('gitView.repositories.stageAllIn', { name: repository.label });
  return (
    <div
      data-repository-row={repository.directory}
      aria-current={repository.isActive ? 'true' : undefined}
      className={cn(ROW_CLASS, follows && 'mt-2', rowFill(repository.isActive))}
      style={ROW_STYLE}
      title={repository.directory}
    >
      {count > 0 ? (
        <button
          type="button"
          onClick={() => onToggle(repository.directory)}
          aria-expanded={expanded}
          aria-label={t(expanded ? 'gitView.repositories.hideFilesAria' : 'gitView.repositories.showFilesAria', { name: repository.label })}
          className={TOGGLE_CLASS}
        >
          <FileTreeChevron expanded={expanded} />
        </button>
      ) : <span aria-hidden className="size-6 shrink-0" />}
      <button type="button" onClick={() => onActivate(repository.directory)} className={PICK_CLASS}>
        <Icon
          name="git-repository"
          className={cn('size-3.5 shrink-0', repository.isActive ? 'text-[var(--primary-text)]' : 'text-muted-foreground')}
        />
        <RepositoryName repository={repository} strong />
        <RepositoryFacts repository={repository} />
        <span className="min-w-2 flex-1" />
        {repository.files.length > 0 ? (
          <span
            className={cn(
              'shrink-0 pe-2 typography-micro tabular-nums text-muted-foreground',
              onStageAll && 'transition-opacity [@media(hover:hover)]:group-hover:opacity-0 [@media(hover:hover)]:group-has-[:focus-visible]:opacity-0',
            )}
            aria-label={changed}
            title={changed}
          >
            {count}
          </span>
        ) : (
          <span className="shrink-0 pe-2 typography-micro text-muted-foreground">{t('gitView.repositories.noChanges')}</span>
        )}
      </button>
      {onStageAll ? (
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onStageAll();
          }}
          aria-label={stageAllLabel}
          data-row-tooltip={stageAllLabel}
          className="flex size-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-opacity hover:text-foreground focus-visible:outline-none focus-visible:bg-interactive-hover [@media(hover:hover)]:pointer-events-none [@media(hover:hover)]:absolute [@media(hover:hover)]:end-1 [@media(hover:hover)]:opacity-0 [@media(hover:hover)]:group-hover:pointer-events-auto [@media(hover:hover)]:group-hover:opacity-100 [@media(hover:hover)]:group-has-[:focus-visible]:pointer-events-auto [@media(hover:hover)]:group-has-[:focus-visible]:opacity-100 [@media(hover:hover)]:focus-visible:pointer-events-auto [@media(hover:hover)]:focus-visible:opacity-100"
        >
          <Icon name="add" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
});
RepositoryRow.displayName = 'RepositoryRow';

const UnreadRepositoryRow = React.memo<{
  repository: ProjectRepository;
  onRetry: (directory: string) => void;
}>(({ repository, onRetry }) => {
  const { t } = useI18n();
  const detail = repository.read.kind === 'unreadable' ? repository.read.message : repository.directory;
  return (
    <div data-repository-row={repository.directory} className={cn(ROW_CLASS, NESTED_ROW_CLASS, 'gap-1.5')} style={ROW_STYLE} title={detail}>
      <RepositoryName repository={repository} />
      <Dot />
      <span className="min-w-0 flex-1 truncate typography-meta text-[var(--status-error)]">
        {t('gitView.repositories.couldNotRead')}
      </span>
      <Button type="button" variant="ghost" size="xs" className="me-1 shrink-0" onClick={() => onRetry(repository.directory)}>
        {t('gitView.empty.retryDiscovery')}
      </Button>
    </div>
  );
});
UnreadRepositoryRow.displayName = 'UnreadRepositoryRow';

const CleanRepositoriesRow = React.memo<{
  repositories: readonly ProjectRepository[];
  followsOthers: boolean;
  onActivate: (directory: string) => void;
}>(({ repositories, followsOthers, onActivate }) => {
  const { t } = useI18n();
  const [expanded, setExpanded] = React.useState(false);
  const count = repositories.length;
  if (count === 0) return null;
  const single = count === 1;
  const label = followsOthers
    ? t(single ? 'gitView.repositories.moreWithoutChangesSingle' : 'gitView.repositories.moreWithoutChangesPlural', { count })
    : t(single ? 'gitView.repositories.withoutChangesSingle' : 'gitView.repositories.withoutChangesPlural', { count });
  return (
    <div data-clean-repositories="" className="mt-2">
      <button
        type="button"
        onClick={() => setExpanded((previous) => !previous)}
        aria-expanded={expanded}
        className={cn(ROW_CLASS, 'text-start text-muted-foreground hover:bg-interactive-hover hover:text-foreground focus-visible:outline-none focus-visible:bg-interactive-hover')}
        style={ROW_STYLE}
      >
        <span className="flex size-6 shrink-0 items-center justify-center"><FileTreeChevron expanded={expanded} /></span>
        <span className="min-w-0 truncate pe-2 typography-meta">{label}</span>
      </button>
      {expanded ? repositories.map((repository) => (
        <button
          key={repository.directory}
          type="button"
          onClick={() => onActivate(repository.directory)}
          aria-current={repository.isActive ? 'true' : undefined}
          data-repository-row={repository.directory}
          className={cn(ROW_CLASS, NESTED_ROW_CLASS, 'gap-1.5 pe-2 text-start focus-visible:outline-none', rowFill(repository.isActive))}
          style={ROW_STYLE}
        >
          <Icon
            name="git-repository"
            className={cn('size-3.5 shrink-0', repository.isActive ? 'text-[var(--primary-text)]' : 'text-muted-foreground')}
          />
          <RepositoryName repository={repository} />
          <RepositoryFacts repository={repository} />
        </button>
      )) : null}
    </div>
  );
});
CleanRepositoriesRow.displayName = 'CleanRepositoriesRow';

const IncompleteSearchLine: React.FC = () => {
  const { t } = useI18n();
  return (
    <p data-repository-search-incomplete="" className="px-2 py-1.5 typography-meta text-muted-foreground">
      {t('gitView.repositories.searchIncomplete')}
    </p>
  );
};

const FailedSearchRow: React.FC<{ onRetry: () => void }> = ({ onRetry }) => {
  const { t } = useI18n();
  return (
    <div data-repository-search-failed="" className={cn(ROW_CLASS, 'mt-1.5 gap-1.5 ps-2')} style={ROW_STYLE}>
      <span className="min-w-0 flex-1 truncate typography-meta text-muted-foreground">
        {t('gitView.repositories.searchFailed')}
      </span>
      <Button type="button" variant="ghost" size="xs" className="me-1 shrink-0" onClick={onRetry}>
        {t('gitView.empty.retryDiscovery')}
      </Button>
    </div>
  );
};

export const RepositoryPickList: React.FC<{ listing: RepositoryListing }> = ({ listing }) => (
  <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 pt-1">
    {listing.shown.map((repository, index) => (
      <RepositoryRow
        key={repository.directory}
        repository={repository}
        expanded={false}
        follows={index > 0}
        onToggle={listing.onActivate}
        onActivate={listing.onActivate}
      />
    ))}
    <RepositoryListEnd listing={listing} />
  </div>
);

export const RepositoryListEnd: React.FC<{ listing: RepositoryListing }> = ({ listing }) => (
  <>
    {listing.unread.map((repository) => (
      <UnreadRepositoryRow key={repository.directory} repository={repository} onRetry={listing.onRetry} />
    ))}
    <CleanRepositoriesRow
      repositories={listing.clean}
      followsOthers={listing.shown.length > 0 || listing.unread.length > 0}
      onActivate={listing.onActivate}
    />
    {listing.incomplete ? <IncompleteSearchLine /> : null}
    {listing.discoveryFailed ? <FailedSearchRow onRetry={listing.onRetryDiscovery} /> : null}
  </>
);
