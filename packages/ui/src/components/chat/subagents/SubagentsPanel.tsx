import React from 'react';
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual';

import { FormCard } from '@/components/chat/FormCard';
import { PermissionCard } from '@/components/chat/PermissionCard';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { formatCost } from '@/components/chat/work-status/subagentCost';
import { SubagentStatusRow } from '@/components/chat/work-status/SubagentStatusRow';
import { useOpenChildSession } from '@/components/chat/work-status/useOpenChildSession';
import { useSubagentRows, type SubagentRow } from '@/components/chat/work-status/useSubagentRows';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useI18n } from '@/lib/i18n';
import type { FormRequest, PermissionRequest } from '@/lib/opencode/model';
import { cn } from '@/lib/utils';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useDirectoryStore, useDirectorySync } from '@/sync/sync-context';
import type { State } from '@/sync/types';
import { findSubagentTask } from './subagentTask';

const NO_PERMISSIONS: PermissionRequest[] = [];
const NO_FORMS: FormRequest[] = [];

const useSubagentTask = (parentId: string, childId: string, directory: string | null): string | null => {
  const store = useDirectoryStore(directory ?? undefined);
  return React.useMemo(() => {
    const state = store.getState();
    return findSubagentTask(state.message[parentId], state.message[childId], state.part, childId);
  }, [childId, parentId, store]);
};

const SubagentDetails: React.FC<{ row: SubagentRow; parentId: string; directory: string | null; onOpenSession: (() => void) | null }> = ({ row, parentId, directory, onOpenSession }) => {
  const { t } = useI18n();
  const childId = row.child.id;
  const permissions = useDirectorySync(React.useCallback((state: State) => state.permission[childId] ?? NO_PERMISSIONS, [childId]), directory ?? undefined);
  const forms = useDirectorySync(React.useCallback((state: State) => state.form[childId] ?? NO_FORMS, [childId]), directory ?? undefined);
  const task = useSubagentTask(parentId, childId, directory);
  const [taskOpen, setTaskOpen] = React.useState(false);

  return (
    <>
      {forms.length > 0 || permissions.length > 0 ? (
        <div className="mb-1.5 ms-[1.5625rem] flex flex-col gap-2">
          {forms.map((form) => <FormCard key={form.id} form={form} directory={directory ?? undefined} />)}
          {permissions.map((permission) => <PermissionCard key={permission.id} permission={permission} />)}
        </div>
      ) : null}
      <div className="oc-tile mb-1.5 ms-[1.5625rem] flex flex-col gap-2.5 rounded-lg px-3 py-2.5">
        <section>
          <h4 className="typography-micro font-medium text-muted-foreground">{t('subagents.panel.report')}</h4>
          <div className="mt-1">
            {row.run?.output.trim() ? (
              <div style={row.run.state === 'error' ? { color: 'var(--status-error)' } : undefined}>
                <SimpleMarkdownRenderer content={row.run.output} singleTilde={false} className="typography-markdown-body" enableFileReferences={false} />
              </div>
            ) : (
              <p className="typography-meta text-muted-foreground">{t('subagents.panel.noReport')}</p>
            )}
          </div>
        </section>
        {task ? (
          <section>
            <button
              type="button"
              onClick={() => setTaskOpen((open) => !open)}
              aria-expanded={taskOpen}
              className="flex items-center gap-1 typography-micro font-medium text-muted-foreground hover:text-foreground"
            >
              <Icon name="arrow-right-s" className={cn('size-3.5 transition-transform', taskOpen && 'rotate-90 rtl:-rotate-90')} />
              {t('subagents.panel.task')}
            </button>
            {taskOpen ? (
              <ScrollableOverlay as="pre" dir="auto" outerClassName="mt-1 max-h-72" className="whitespace-pre-wrap break-words font-mono typography-micro text-foreground" disableHorizontal>{task}</ScrollableOverlay>
            ) : null}
          </section>
        ) : null}
        {onOpenSession ? (
          <div>
            <Button type="button" size="xs" variant="ghost" onClick={onOpenSession}>
              <Icon name="chat-4" className="size-3.5" />
              {t('subagents.panel.openSession')}
            </Button>
          </div>
        ) : null}
      </div>
    </>
  );
};

const VIRTUALIZE_THRESHOLD = 20;
const ESTIMATED_SUBAGENT_ROW_HEIGHT = 48;

const SubagentEntry: React.FC<{
  row: SubagentRow;
  parentId: string;
  directory: string | null;
  open: boolean;
  onToggleId: (id: string) => void;
  openChildSession: ((sessionId: string, label: string, childDirectory: string | undefined) => void) | null;
}> = React.memo(({ row, parentId, directory, open, onToggleId, openChildSession }) => {
  const { t } = useI18n();
  const label = row.child.title?.trim() || t('chat.workStatus.subagent.untitled');
  const handleToggle = React.useCallback(() => onToggleId(row.child.id), [onToggleId, row.child.id]);
  const handleOpenSession = React.useMemo(
    () => (openChildSession ? () => openChildSession(row.child.id, label, row.child.directory) : null),
    [label, openChildSession, row.child.directory, row.child.id],
  );
  return (
    <>
      <SubagentStatusRow row={row} directory={directory} onClick={handleToggle} ariaLabel={label} expanded={open} showActivity />
      {open ? <SubagentDetails row={row} parentId={parentId} directory={directory} onOpenSession={handleOpenSession} /> : null}
    </>
  );
});

export const SubagentsPanel: React.FC<{ directory: string | null }> = ({ directory }) => {
  const { t } = useI18n();
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const rows = useSubagentRows(sessionId, directory);
  const openChildSession = useOpenChildSession(directory);
  const [toggled, setToggled] = React.useState<ReadonlySet<string>>(() => new Set());
  const [scrollElement, setScrollElement] = React.useState<HTMLElement | null>(null);

  const flip = React.useCallback((id: string) => setToggled((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  }), []);

  const pinnedIndices = React.useMemo(() => {
    const indices: number[] = [];
    for (let index = 0; index < rows.length; index += 1) {
      const row = rows[index];
      if ((row.blocked || row.asked) !== toggled.has(row.child.id)) indices.push(index);
    }
    return indices;
  }, [rows, toggled]);
  const rangeExtractor = React.useCallback((range: Parameters<typeof defaultRangeExtractor>[0]) => {
    const indexes = defaultRangeExtractor(range);
    if (pinnedIndices.length === 0) return indexes;
    return [...new Set([...indexes, ...pinnedIndices])].sort((a, b) => a - b);
  }, [pinnedIndices]);

  const virtualize = rows.length > VIRTUALIZE_THRESHOLD;
  const virtualizer = useVirtualizer({
    count: virtualize ? rows.length : 0,
    getScrollElement: () => scrollElement,
    estimateSize: () => ESTIMATED_SUBAGENT_ROW_HEIGHT,
    overscan: 6,
    enabled: virtualize && scrollElement !== null,
    initialRect: { width: 420, height: 700 },
    rangeExtractor,
  });

  if (!sessionId || rows.length === 0) {
    return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('subagents.panel.empty')}</p>;
  }

  const finished = rows.filter((row) => row.finished).length;
  const cost = rows.reduce((sum, row) => sum + row.cost, 0);
  const openSessionHandler = directory ? openChildSession : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <ScrollableOverlay
        ref={setScrollElement}
        outerClassName="min-h-0 flex-1"
        className={cn('px-3 py-3', virtualize && '[overflow-anchor:none]')}
        disableHorizontal
      >
        {virtualize ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = rows[item.index];
              if (!row) return null;
              const open = (row.blocked || row.asked) !== toggled.has(row.child.id);
              return (
                <div
                  key={row.child.id}
                  data-index={item.index}
                  ref={open ? virtualizer.measureElement : undefined}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  <SubagentEntry
                    row={row}
                    parentId={sessionId}
                    directory={directory}
                    open={open}
                    onToggleId={flip}
                    openChildSession={openSessionHandler}
                  />
                </div>
              );
            })}
          </div>
        ) : (
          rows.map((row) => {
            const open = (row.blocked || row.asked) !== toggled.has(row.child.id);
            return (
              <SubagentEntry
                key={row.child.id}
                row={row}
                parentId={sessionId}
                directory={directory}
                open={open}
                onToggleId={flip}
                openChildSession={openSessionHandler}
              />
            );
          })
        )}
      </ScrollableOverlay>
      <div className="flex shrink-0 flex-wrap items-center gap-x-1.5 border-t border-edge px-3 py-2 typography-micro text-muted-foreground">
        <span className="tabular-nums" dir="auto">{t('subagents.panel.summary', { done: finished, total: rows.length })}</span>
        {cost > 0 ? (
          <>
            <span aria-hidden>·</span>
            <span className="tabular-nums" dir="ltr">{formatCost(cost)}</span>
          </>
        ) : null}
      </div>
    </div>
  );
};
