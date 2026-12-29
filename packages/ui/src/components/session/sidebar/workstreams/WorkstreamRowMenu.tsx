import React from 'react';
import { Icon } from '@/components/icon/Icon';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { archiveWorkstream, deleteWorkstream, requestRenameWorkstream } from './workstreamActions';

export const WorkstreamRowMenu: React.FC<{
  workstreamId: string;
  triggerClassName?: string;
  iconClassName?: string;
}> = ({ workstreamId, triggerClassName, iconClassName }) => {
  const { t } = useI18n();
  const archived = useSessionDisplayStore((state) => state.workstreams.find((workstream) => workstream.id === workstreamId)?.archivedAt !== undefined);
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className={triggerClassName}
          aria-label={t('sessions.sidebar.workstream.actions')}
          title={t('sessions.sidebar.workstream.actions')}
          onClick={(event) => event.stopPropagation()}
        >
          <Icon name="more-2" className={iconClassName ?? 'size-3.5'} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[180px]">
        <DropdownMenuItem onClick={() => requestRenameWorkstream(workstreamId)}>
          <Icon name="edit" className="me-1 size-4" />
          {t('sessions.sidebar.workstream.rename')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => archiveWorkstream(workstreamId, !archived)}>
          <Icon name={archived ? 'inbox-unarchive' : 'inbox-archive'} className="me-1 size-4" />
          {t(archived ? 'sessions.sidebar.workstream.restore' : 'sessions.sidebar.workstream.archive')}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => deleteWorkstream(workstreamId)}>
          <Icon name="delete-bin" className="me-1 size-4" />
          {t('sessions.sidebar.workstream.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
