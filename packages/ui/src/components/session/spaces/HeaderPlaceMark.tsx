import { MachineIcon } from '@/components/icon/MachineIcon';

import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { useWatchedFolderGone } from '@/lib/locations/folderPresence';
import { useSpaceNameOf } from '@/lib/spaces/space-mark';
import { cn } from '@/lib/utils';

export const HeaderPlaceMark: React.FC<{ directory: string | null; branch: string | null; draft: boolean }> = ({ directory, branch, draft }) => {
  const { t } = useI18n();
  const spaceName = useSpaceNameOf(directory);
  const nodeId = nodeIdOfLocation(directory);
  const machine = useNodeMark(nodeId);
  const folderGone = useWatchedFolderGone(draft ? null : directory);
  const iconClass = cn('flex-shrink-0 text-muted-foreground', draft ? 'h-3.5 w-3.5' : 'h-3 w-3');
  const textClass = cn('oc-truncate', draft && 'text-muted-foreground');
  if (spaceName) {
    return (
      <span className="inline-flex min-w-0 items-center gap-0.5" title={t('sessions.sidebar.group.space')}>
        <Icon name="instance" className={iconClass} />
        <span dir="auto" className={textClass}>{spaceName}</span>
      </span>
    );
  }
  const machineName = nodeId === null ? null : machine?.name || t('sessions.sidebar.grouping.machineUnnamed');
  const machineMark = machineName === null ? null : (
    <span className="inline-flex min-w-0 items-center gap-0.5" title={t('sessions.sidebar.group.machine')}>
      <MachineIcon nodeId={nodeId} className={iconClass} />
      <span dir="auto" className={textClass}>{machineName}</span>
    </span>
  );
  const goneMark = folderGone ? (
    <span className="inline-flex min-w-0 items-center gap-0.5 text-status-warning">
      <Icon name="alert" className="h-3 w-3 flex-shrink-0" />
      <span className="oc-truncate">{t('sessions.folderGone.mark')}</span>
    </span>
  ) : null;
  return (
    <>
      {machineMark}
      {branch && !folderGone ? (
        <span className="inline-flex min-w-0 items-center gap-0.5">
          <Icon name="git-branch" className={iconClass} />
          <span dir="ltr" className={textClass}>{branch}</span>
        </span>
      ) : null}
      {goneMark}
    </>
  );
};
