import * as React from 'react';
import { Icon } from '@/components/icon/Icon';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { MobileSheetRow, MobileSheetSearch, MobileSheetSection } from '@/components/ui/MobileSheetList';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useRevealInScroller } from '@/hooks/useRevealInScroller';
import { useI18n } from '@/lib/i18n';
import type { TaskCounts } from '@/lib/scheduledTasksApi';
import { cn } from '@/lib/utils';
import { SessionSearchInput } from './SessionSearchInput';
import { groupScopes, type ScheduledTaskScope } from './scheduledTaskProjects';

const SEARCH_THRESHOLD = 8;

const GROUP_LABEL_KEYS = {
  withTasks: 'sessions.scheduledTasks.projects.withTasks',
  other: 'sessions.scheduledTasks.projects.other',
} as const;

type PickerProps = {
  scopes: readonly ScheduledTaskScope[];
  counts: TaskCounts | null;
  selectedID: string;
  onSelect: (scopeID: string) => void;
};

const TaskCount: React.FC<{ count: number | undefined }> = ({ count }) => {
  const { t } = useI18n();
  if (!count) return null;
  const label = t('sessions.scheduledTasks.projects.taskCount', { count });
  return (
    <span className="shrink-0 typography-meta tabular-nums text-muted-foreground" title={label}>
      <span aria-hidden="true">{count}</span>
      <span className="sr-only">{label}</span>
    </span>
  );
};

export function ScheduledTaskProjectColumn({ scopes, counts, countsSettled, selectedID, onSelect }: PickerProps & { countsSettled: boolean }) {
  const { t } = useI18n();
  const [storedQuery, setQuery] = React.useState('');
  const searchable = scopes.length > SEARCH_THRESHOLD;
  const query = searchable ? storedQuery : '';
  const groups = groupScopes(scopes, counts, query);
  const found = groups.some((group) => group.scopes.length > 0);

  const selectedHasTasks = (counts?.[selectedID] ?? 0) > 0;
  const { scrollerRef, rowRef } = useRevealInScroller([selectedID, selectedHasTasks, countsSettled, query].join('\n'));

  return (
    <div className="hidden w-60 flex-shrink-0 flex-col border-e border-edge @min-[42rem]:flex">
      {searchable ? (
        <div className="px-2 pt-2">
          <SessionSearchInput
            value={storedQuery}
            onSearch={setQuery}
            placeholder={t('chat.chatInput.draftPicker.searchProjects')}
            clearLabel={t('sessions.sidebar.header.search.clear')}
            quiet
          />
        </div>
      ) : null}
      <ScrollableOverlay ref={scrollerRef} outerClassName="flex-1 min-h-0" className="p-2" disableHorizontal>
        {countsSettled && !found ? (
          <div role="status" className="px-2 py-2 typography-meta text-muted-foreground">
            {query ? t('chat.chatInput.draftPicker.noProjectsFound') : t('sessions.scheduledTasks.dialog.project.empty')}
          </div>
        ) : null}
        {countsSettled ? groups.map((group) => (
          <div
            key={group.kind}
            role={group.kind === 'plain' ? undefined : 'group'}
            aria-label={group.kind === 'plain' ? undefined : t(GROUP_LABEL_KEYS[group.kind])}
            className="space-y-0.5"
          >
            {group.kind === 'plain' ? null : (
              <div className="px-2 pb-1 pt-4 typography-ui-label text-muted-foreground">{t(GROUP_LABEL_KEYS[group.kind])}</div>
            )}
            {group.scopes.map((scope) => {
              const selected = scope.id === selectedID;
              const count = counts?.[scope.id];
              return (
                <button
                  key={scope.id}
                  ref={selected ? rowRef : undefined}
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  onClick={() => onSelect(scope.id)}
                  className={cn(
                    'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label oc-control-focus outline-none',
                    selected ? 'bg-interactive-selection' : 'hover:bg-interactive-hover/50 hover:text-foreground',
                    selected || count ? 'text-foreground' : 'text-muted-foreground',
                  )}
                >
                  <span className="flex min-w-0 flex-1">{scope.label}</span>
                  <TaskCount count={count} />
                </button>
              );
            })}
          </div>
        )) : null}
      </ScrollableOverlay>
    </div>
  );
}

export function ScheduledTaskProjectSheetPicker({ layout, scopes, counts, selectedID, onSelect }: PickerProps & { layout: 'page' | 'mobile' }) {
  const { t } = useI18n();
  const onPage = layout === 'page';
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const label = t('sessions.scheduledTasks.dialog.project.label');
  const selected = scopes.find((scope) => scope.id === selectedID);
  const groups = groupScopes(scopes, counts, query.trim());
  const found = groups.some((group) => group.scopes.length > 0);

  const close = () => {
    setOpen(false);
    setQuery('');
    triggerRef.current?.focus();
  };
  const rowsOf = (rows: readonly ScheduledTaskScope[]) => rows.map((scope) => (
    <MobileSheetRow
      key={scope.id}
      selected={scope.id === selectedID}
      meta={<TaskCount count={counts?.[scope.id]} />}
      onClick={() => {
        onSelect(scope.id);
        close();
      }}
    >
      {scope.label}
    </MobileSheetRow>
  ));

  return (
    <div className={cn('flex flex-col items-start gap-1', onPage && 'min-w-0 flex-1 basis-40 @min-[42rem]:hidden')}>
      {onPage ? null : <span className="typography-meta text-muted-foreground">{label}</span>}
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={scopes.length === 0}
        onClick={() => setOpen(true)}
        className={cn(dropdownTriggerVariants({ size: onPage ? 'default' : 'touch' }), 'w-full min-w-0')}
      >
        <span className="sr-only">{label}</span>
        <span className="flex min-w-0 flex-1">
          {selected?.label ?? (scopes.length > 0 ? t('sessions.scheduledTasks.dialog.project.placeholder') : t('sessions.scheduledTasks.dialog.project.empty'))}
        </span>
        <Icon name="arrow-down-s" className="size-4 opacity-50" />
      </button>
      <MobileOverlayPanel
        open={open}
        title={label}
        onClose={close}
        subheader={<MobileSheetSearch autoFocus={onPage} value={query} onChange={setQuery} placeholder={t('chat.chatInput.draftPicker.searchProjects')} />}
      >
        {found ? groups.map((group) => (group.kind === 'plain' ? (
          <React.Fragment key={group.kind}>{rowsOf(group.scopes)}</React.Fragment>
        ) : (
          <MobileSheetSection key={group.kind} title={t(GROUP_LABEL_KEYS[group.kind])}>{rowsOf(group.scopes)}</MobileSheetSection>
        ))) : (
          <div role="status" className="px-3 py-6 text-center typography-meta text-muted-foreground">{t('chat.chatInput.draftPicker.noProjectsFound')}</div>
        )}
      </MobileOverlayPanel>
    </div>
  );
}
