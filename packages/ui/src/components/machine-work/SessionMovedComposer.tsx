import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { SessionMovedTo } from '@/lib/locations/machine-work-api';
import { useSessionUIStore } from '@/sync/session-ui-store';

export const SessionMovedComposer: React.FC<{ movedTo: SessionMovedTo }> = ({ movedTo }) => {
  const { t } = useI18n();
  return (
    <div className="w-full py-3" data-composer-transient="">
      <div className="chat-input-column">
        <div role="group" className="flex min-w-0 items-center gap-2 rounded-2xl border border-edge bg-[var(--surface-background)] py-2 ps-4 pe-2">
          <Icon name="computer" className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <span dir="auto" className="min-w-0 flex-1 truncate typography-ui-label text-muted-foreground" title={movedTo.directory}>
            {t('machineWork.moved.text', { machine: movedTo.machine })}
          </span>
          <Button
            type="button"
            size="sm"
            className="max-w-[60%] shrink-0"
            onClick={() => useSessionUIStore.getState().setCurrentSession(movedTo.sessionId, movedTo.key)}
          >
            <span dir="auto" className="truncate">{t('machineWork.moved.open', { machine: movedTo.machine })}</span>
          </Button>
        </div>
      </div>
    </div>
  );
};
