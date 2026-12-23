import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import type { RowGuestMark } from '@/lib/guests/marks';
import { refTintStyle } from '@/lib/source-control/prVisualState';
import { cn } from '@/lib/utils';
import { GuestRowMarkLines } from './GuestRowMarks';
import { SidebarRefLinks } from './SidebarRefLinks';
import type { SessionRefLine } from './useSessionRefLines';
import { MachineIcon } from '@/components/icon/MachineIcon';
import type { RowPlace } from '../types';
import { TimelineProjectIcon, type TimelineRowProject } from './SessionTimelineRowBody';

type SessionRowTooltipBodyProps = {
  sessionTitle: string;
  updatedLabel: string;
  compactUpdatedLabel: string;
  projectLabel: string | null;
  project: TimelineRowProject | null;
  branchLabel: string | null;
  branchPlace: RowPlace | null;
  machineName: string | null;
  machineId?: string | null;
  branchPrIconColor: string | undefined;
  refLines: readonly SessionRefLine[];
  trackerDirectory: string | null;
  guestMarks: readonly RowGuestMark[];
  recap: string | null;
};

export function SessionRowTooltipBody({
  sessionTitle,
  updatedLabel,
  compactUpdatedLabel,
  projectLabel,
  project,
  branchLabel,
  branchPlace,
  machineName,
  machineId,
  branchPrIconColor,
  refLines,
  trackerDirectory,
  guestMarks,
  recap,
}: SessionRowTooltipBodyProps): React.ReactNode {
  const { t } = useI18n();
  return (
    <div className="flex min-w-44 flex-col gap-1.5 text-start text-xs">
      <div className="flex items-center justify-between gap-3">
        <span dir="auto" className="oc-ui-start-align min-w-0 truncate font-medium text-foreground">{sessionTitle}</span>
        <span className="flex-shrink-0 text-muted-foreground" title={updatedLabel}>{compactUpdatedLabel}</span>
      </div>
      {projectLabel ? (
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          {project
            ? <TimelineProjectIcon project={project} label={null} />
            : <Icon name="folder" className="h-3 w-3 flex-shrink-0" />}
          <span className="min-w-0 truncate">{projectLabel}</span>
        </div>
      ) : null}
      {branchLabel ? (
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          {branchPlace === 'space'
            ? <Icon name="instance" className="h-3 w-3 flex-shrink-0" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.space')} />
            : <Icon name="git-branch" className={cn('h-3 w-3 flex-shrink-0', branchPrIconColor && 'oc-ref-tint')} style={branchPrIconColor ? refTintStyle(branchPrIconColor) : undefined} />}
          <span className="min-w-0 truncate">{branchLabel}</span>
        </div>
      ) : null}
      {branchPlace === 'machine' && machineName ? (
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <MachineIcon nodeId={machineId ?? 'unknown'} className="h-3 w-3 flex-shrink-0" aria-hidden={false} role="img" aria-label={t('sessions.sidebar.group.machine')} />
          <span dir="auto" className="min-w-0 truncate">{machineName}</span>
        </div>
      ) : null}
      {refLines.length > 0 ? <SidebarRefLinks items={refLines} directory={trackerDirectory} /> : null}
      {guestMarks.length > 0 ? <GuestRowMarkLines marks={guestMarks} /> : null}
      {recap ? (
        <p className="min-w-0 line-clamp-4 text-muted-foreground">{recap}</p>
      ) : null}
    </div>
  );
}
