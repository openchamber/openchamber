import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { machinePathOf, nodeIdOfLocation } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { formatDirectoryName } from '@/lib/utils';

export const FolderGonePane: React.FC<{ directory: string }> = ({ directory }) => {
  const { t } = useI18n();
  const nodeId = nodeIdOfLocation(directory);
  const machine = useNodeMark(nodeId)?.name || t('sessions.sidebar.group.machine');
  const name = formatDirectoryName(directory) || directory;
  return (
    <div role="status" className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center">
      <Icon name="alert" className="h-6 w-6 text-status-warning" aria-hidden="true" />
      <div className="typography-ui-header text-foreground">{t('sessions.folderGone.panelTitle')}</div>
      <div className="max-w-sm typography-micro text-muted-foreground" title={machinePathOf(directory)}>
        {nodeId ? t('sessions.folderGone.panelBodyOnMachine', { name, machine }) : t('sessions.folderGone.panelBody', { name })}
      </div>
    </div>
  );
};
