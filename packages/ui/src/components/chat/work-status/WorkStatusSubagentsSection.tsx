import React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { openSubagentsPanel } from '@/components/chat/subagents/panel';
import { shouldFoldRows, useListFold } from './listFold';
import { WorkStatusCollapsibleSection, WorkStatusFoldRow } from './WorkStatusPrimitives';
import { SubagentStatusRow } from './SubagentStatusRow';
import { useReportWorkStatusPresence } from './presenceContext';
import { useOpenChildSession } from './useOpenChildSession';
import { useSubagentRows, type SubagentRow } from './useSubagentRows';

type Props = {
  sessionId: string | null;
  directory: string | null;
};

const SECTION_ID = 'subagents';
const VIRTUALIZE_THRESHOLD = 20;
const FINISHED_SHOWN = 2;
const ESTIMATED_ROW_HEIGHT = 44;
const ESTIMATED_TOUCH_ROW_HEIGHT = 64;

const WorkStatusSubagentItem: React.FC<{
  row: SubagentRow;
  directory: string | null;
  openChildSession: (sessionId: string, label: string, childDirectory: string | undefined) => void;
}> = React.memo(({ row, directory, openChildSession }) => {
  const { t } = useI18n();
  const label = row.child.title?.trim() || t('chat.workStatus.subagent.untitled');
  const handleClick = React.useCallback(() => {
    openChildSession(row.child.id, label, row.child.directory);
  }, [label, openChildSession, row.child.directory, row.child.id]);
  return (
    <SubagentStatusRow
      row={row}
      directory={directory}
      onClick={directory ? handleClick : undefined}
      ariaLabel={t('chat.workStatus.action.openSubagent', { name: label })}
    />
  );
});

export const WorkStatusSubagentsSection: React.FC<Props> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const rows = useSubagentRows(sessionId, directory);
  const setSectionExpanded = useUIStore((state) => state.setWorkStatusSectionExpanded);
  const isMobile = useUIStore((state) => state.isMobile);
  const panelAvailable = !isMobile && !isVSCodeRuntime();
  const [scrollElement, setScrollElement] = React.useState<HTMLElement | null>(null);

  const hadChildren = React.useRef(rows.length > 0);
  React.useEffect(() => {
    const present = rows.length > 0;
    if (present && !hadChildren.current) setSectionExpanded(SECTION_ID, true);
    hadChildren.current = present;
  }, [rows.length, setSectionExpanded]);

  const openChildSession = useOpenChildSession(directory);

  useReportWorkStatusPresence('subagents', rows.length > 0);

  const [foldOpen, toggleFold] = useListFold(sessionId);
  const liveCount = rows.filter((row) => !row.finished).length;
  const limit = liveCount + FINISHED_SHOWN;
  const folds = shouldFoldRows(rows.length, limit);
  const shown = folds && !foldOpen ? rows.slice(0, limit) : rows;

  const virtualize = shown.length > VIRTUALIZE_THRESHOLD;
  const virtualizer = useVirtualizer({
    count: virtualize ? shown.length : 0,
    getScrollElement: () => scrollElement,
    estimateSize: () => (isMobile ? ESTIMATED_TOUCH_ROW_HEIGHT : ESTIMATED_ROW_HEIGHT),
    overscan: 4,
    enabled: virtualize && scrollElement !== null,
    initialRect: { width: 300, height: 336 },
  });

  if (rows.length === 0) return null;

  const busyChildren = rows.filter((row) => row.busy).length;

  return (
    <WorkStatusCollapsibleSection
      id={SECTION_ID}
      title={t('chat.workStatus.section.subagents')}
      icon="ai-agent"
      defaultExpanded
      summary={busyChildren > 0 ? `${busyChildren}/${rows.length}` : rows.length}
      titleAction={panelAvailable && directory ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 text-muted-foreground"
                onClick={() => openSubagentsPanel(directory)}
                aria-label={t('chat.workStatus.subagent.openPanel')}
              >
                <Icon name="external-link" className="size-[0.8125rem]" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t('chat.workStatus.subagent.openPanel')}</TooltipContent>
        </Tooltip>
      ) : undefined}
    >
      <ScrollableOverlay
        ref={setScrollElement}
        outerClassName="max-h-[21rem]"
        className={virtualize ? '[overflow-anchor:none]' : undefined}
        disableHorizontal
      >
        {virtualize ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = shown[item.index];
              if (!row) return null;
              return (
                <div
                  key={row.child.id}
                  data-index={item.index}
                  ref={isMobile ? virtualizer.measureElement : undefined}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  <WorkStatusSubagentItem row={row} directory={directory} openChildSession={openChildSession} />
                </div>
              );
            })}
          </div>
        ) : (
          shown.map((row) => (
            <WorkStatusSubagentItem key={row.child.id} row={row} directory={directory} openChildSession={openChildSession} />
          ))
        )}
      </ScrollableOverlay>
      {folds ? (
        <WorkStatusFoldRow
          open={foldOpen}
          onToggle={toggleFold}
          label={t('chat.workStatus.list.earlier', { count: rows.length - limit })}
        />
      ) : null}
    </WorkStatusCollapsibleSection>
  );
};
