import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { SessionMovedTo } from '@/lib/locations/machine-work-api';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const SessionMovedRow: React.FC<{ movedTo: SessionMovedTo }> = React.memo(({ movedTo }) => {
  const { t } = useI18n();
  return (
    <div role="group" className="flex oc-composer-row min-w-0 items-center gap-2 border-b border-edge ps-3 pe-1.5">
      <Icon name="computer" className="size-3.5 shrink-0 text-status-warning" aria-hidden="true" />
      <span dir="auto" className="min-w-0 flex-1 truncate text-sm text-muted-foreground" title={movedTo.directory}>
        {t('machineWork.moved.text', { machine: movedTo.machine })}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => useSessionUIStore.getState().setCurrentSession(movedTo.sessionId, movedTo.key)}
        onMouseDown={(event) => event.preventDefault()}
        className="shrink-0 text-primary/80 hover:bg-transparent hover:text-primary"
      >
        {t('machineWork.moved.open')}
      </Button>
    </div>
  );
});

SessionMovedRow.displayName = 'SessionMovedRow';
