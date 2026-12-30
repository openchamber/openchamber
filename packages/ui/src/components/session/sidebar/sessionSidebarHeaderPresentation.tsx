import { MachineIcon } from '@/components/icon/MachineIcon';
import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { getIntlLocale, useI18n } from '@/lib/i18n';
import type { SessionSidebarActivityKey } from './sessionSidebarRowModel';
import { ACTIVITY_TITLE_KEY, isBuiltinActivityKey } from './sessionSidebarActivityLabels';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { TooltipLabelWithShortcut } from '@/components/ui/action-toolbar';
import { formatShortcutForDisplay, getEffectiveShortcutCombo } from '@/lib/shortcuts';
import { sessionEvents } from '@/lib/sessionEvents';
import { useUIStore } from '@/stores/useUIStore';
import { formatTimelineDate, type TimelineDay } from './timelineDates';
import { MachineStatusMark } from './works/MachineStatus';
import { WorkstreamRowMenu } from './workstreams/WorkstreamRowMenu';

const AddProjectButton: React.FC = () => {
  const { t } = useI18n();
  const shortcutOverrides = useUIStore((state) => state.shortcutOverrides);
  const label = t('sessions.sidebar.header.actions.addProject');
  return <Tooltip>
    <TooltipTrigger asChild>
      <button
        type="button"
        onClick={(event) => { event.stopPropagation(); sessionEvents.requestDirectoryDialog(); }}
        className="absolute inset-e-0.5 top-1/2 z-10 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground oc-control-focus outline-none"
        aria-label={label}
      >
        <Icon name="add" className="h-4 w-4" />
      </button>
    </TooltipTrigger>
    <TooltipContent side="top">
      <TooltipLabelWithShortcut label={label} shortcut={formatShortcutForDisplay(getEffectiveShortcutCombo('add_project', shortcutOverrides), '')} />
    </TooltipContent>
  </Tooltip>;
};

const PreviewMark: React.FC = () => {
  const { t } = useI18n();
  return <span className="ms-1 rounded-full bg-interactive-selection px-1.5 typography-micro text-interactive-selection-foreground">
    {t('sessions.sidebar.sections.previewMark')}
  </span>;
};


export const SessionSidebarActivityHeader: React.FC<{
  activityKey: SessionSidebarActivityKey;
  label?: string;
  preview?: boolean;
  loading?: boolean;
  collapsed: boolean;
  alwaysShowActions: boolean;
  statusIndicator?: React.ReactNode;
  onToggle: () => void;
  onNewChat: () => void;
}> = ({ activityKey, label, preview = false, loading = false, collapsed, alwaysShowActions, statusIndicator = null, onToggle, onNewChat }) => {
  const { t } = useI18n();
  const chats = activityKey === 'chats';
  const workstreams = activityKey === 'workstreams';
  const timeline = activityKey === 'timeline';
  const pagesAction = activityKey === 'pages'
    ? t(collapsed ? 'sessions.sidebar.pages.expand' : 'sessions.sidebar.pages.collapse')
    : undefined;
  const toggle = (
    <button
      type="button"
      onClick={onToggle}
      data-row-drag=""
      className={cn('group flex w-full items-center gap-1 py-1 ps-4 text-start oc-control-focus outline-none', chats || workstreams || timeline ? 'pe-10' : 'pe-3.5')}
      aria-expanded={!collapsed}
      aria-label={pagesAction}
    >
      <span className="min-w-0 truncate typography-micro font-semibold tracking-[0.01em] text-muted-foreground group-hover:text-foreground" dir="auto">
        {label ?? (isBuiltinActivityKey(activityKey) ? t(ACTIVITY_TITLE_KEY[activityKey]) : '')}
      </span>
      {preview ? <PreviewMark /> : null}
      <Icon
        name={collapsed ? 'arrow-right-s' : 'arrow-down-s'}
        className={cn(
          'h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground',
          collapsed || alwaysShowActions ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
        )}
      />
      {statusIndicator ? <span className="ms-0.5 inline-flex shrink-0 items-center">{statusIndicator}</span> : null}
      {loading ? <Spinner className="size-3 text-muted-foreground" aria-label={t('sessions.sidebar.group.empty.loadingSessions')} /> : null}
    </button>
  );
  return <div className="relative group/chats -ms-2.5 -me-2">
    {pagesAction ? <Tooltip>
      <TooltipTrigger asChild>{toggle}</TooltipTrigger>
      <TooltipContent side="top">{pagesAction}</TooltipContent>
    </Tooltip> : toggle}
    {chats || workstreams ? <button
      type="button"
      onClick={(event) => { event.stopPropagation(); onNewChat(); }}
      className={cn('absolute inset-e-0.5 top-1/2 z-10 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground oc-control-focus outline-none', alwaysShowActions ? 'opacity-100' : 'opacity-0 pointer-events-none group-hover/chats:opacity-100 group-hover/chats:pointer-events-auto group-has-[:focus-visible]/chats:opacity-100 group-has-[:focus-visible]/chats:pointer-events-auto')}
      aria-label={workstreams ? t('sessions.sidebar.workstream.new') : t('sessions.sidebar.header.actions.newSession')}
      title={workstreams ? t('sessions.sidebar.workstream.new') : undefined}
    >
      <Icon name="add" className="h-4 w-4" />
    </button> : null}
    {timeline ? <AddProjectButton /> : null}
  </div>;
};

export const SessionSidebarCaption: React.FC<{
  label?: string;
  preview?: boolean;
  collapsed: boolean;
  alwaysShowActions: boolean;
  addsProjects: boolean;
  nested?: boolean;
  workstreamId?: string | null;
  statusIndicator?: React.ReactNode;
  onToggle: () => void;
}> = ({ label, preview = false, collapsed, alwaysShowActions, addsProjects, nested = false, workstreamId = null, statusIndicator = null, onToggle }) => {
  const { t } = useI18n();
  return <div className="relative -ms-2.5 -me-2">
    <button
      type="button"
      onClick={onToggle}
      data-row-drag=""
      className={cn('group flex w-full items-center gap-1 py-1 text-start oc-control-focus outline-none', nested ? 'ps-7' : 'ps-4', addsProjects || workstreamId ? 'pe-10' : 'pe-3.5')}
      aria-expanded={!collapsed}
    >
      <span className="min-w-0 truncate typography-micro font-semibold tracking-[0.01em] text-muted-foreground group-hover:text-foreground" dir="auto">
        {label ?? t('sessions.sidebar.activity.projectsTitle')}
      </span>
      {preview ? <PreviewMark /> : null}
      <Icon
        name={collapsed ? 'arrow-right-s' : 'arrow-down-s'}
        className={cn(
          'h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground',
          collapsed || alwaysShowActions ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
        )}
      />
      {statusIndicator ? <span className="ms-0.5 inline-flex shrink-0 items-center">{statusIndicator}</span> : null}
    </button>
    {workstreamId ? (
      <WorkstreamRowMenu
        workstreamId={workstreamId}
        triggerClassName="absolute inset-e-0.5 top-1/2 z-10 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:text-foreground oc-control-focus outline-none"
        iconClassName="size-3.5"
      />
    ) : null}
    {addsProjects ? <AddProjectButton /> : null}
  </div>;
};

export const SessionSidebarComputerHeading: React.FC<{
  nodeId: string | null;
  label: string | undefined;
  collapsed: boolean;
  alwaysShowActions: boolean;
  statusIndicator?: React.ReactNode;
  onToggle: () => void;
}> = ({ nodeId, label, collapsed, alwaysShowActions, statusIndicator = null, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    className="group -ms-2.5 -me-2 flex w-[calc(100%+1.125rem)] items-center gap-1.5 py-1 ps-4 pe-3.5 text-start oc-control-focus outline-none"
    aria-expanded={!collapsed}
  >
    <MachineIcon nodeId={nodeId} className="size-4 shrink-0 text-muted-foreground" />
    <span className="min-w-0 truncate typography-ui-label font-medium text-foreground" dir="auto">{label}</span>
    {nodeId ? <MachineStatusMark nodeId={nodeId} /> : null}
    <Icon
      name={collapsed ? 'arrow-right-s' : 'arrow-down-s'}
      className={cn(
        'h-3.5 w-3.5 shrink-0 text-muted-foreground group-hover:text-foreground',
        collapsed || alwaysShowActions ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100',
      )}
    />
    {statusIndicator ? <span className="inline-flex shrink-0 items-center">{statusIndicator}</span> : null}
  </button>
);

export const SessionSidebarDateHeading: React.FC<{
  day: TimelineDay | null;
  inset: string | number;
  className?: string;
}> = ({ day, inset, className }) => {
  const { t, locale } = useI18n();
  let label: string;
  if (day === null) label = t('sessions.sidebar.timeline.noSessionsYet');
  else if (day.relation === 'today') label = t('common.date.today');
  else if (day.relation === 'yesterday') label = t('common.date.yesterday');
  else label = formatTimelineDate(day, getIntlLocale(locale));
  return <div className={cn('truncate pe-2 typography-micro font-medium text-muted-foreground', className)} style={{ paddingInlineStart: inset }}>
    {label}
  </div>;
};
