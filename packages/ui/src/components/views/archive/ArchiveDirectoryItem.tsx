import type { ReactNode } from 'react';
import type { Session } from '@/lib/opencode/model';
import { Icon } from '@/components/icon/Icon';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { sessionEvents } from '@/lib/sessionEvents';
import { cn } from '@/lib/utils';

export function ArchiveDirectoryItem({ label, count, isSelected, onSelect, fullPath, sessionsForDelete, fromDeletedSpace = false }: {
  label: string;
  count: number | null;
  isSelected: boolean;
  onSelect: () => void;
  fullPath?: string;
  sessionsForDelete?: Session[];
  fromDeletedSpace?: boolean;
}): ReactNode {
  const { t } = useI18n();
  return (
    <div className="group/dir relative">
      <button
        type="button"
        onClick={onSelect}
        title={fromDeletedSpace ? t('spaces.archive.groupTitle', { name: label }) : fullPath}
        className={cn(
          'flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-start typography-ui-label oc-control-focus outline-none',
          isSelected
            ? 'bg-interactive-selection text-foreground'
            : 'text-muted-foreground hover:bg-interactive-hover/50 hover:text-foreground',
        )}
      >
        {fromDeletedSpace ? <Icon name="instance" className="h-3.5 w-3.5 flex-shrink-0" /> : null}
        <span dir="auto" className="oc-ui-start-align min-w-0 flex-1 truncate">{label}</span>
        {count === null ? null : (
          <span className={cn(
            'flex-shrink-0 typography-micro tabular-nums text-muted-foreground transition-opacity',
            sessionsForDelete && 'min-w-5 text-end group-hover/dir:opacity-0 group-has-[:focus-visible]/dir:opacity-0',
          )}>{count}</span>
        )}
      </button>
      {sessionsForDelete ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => sessionEvents.requestDelete({ sessions: sessionsForDelete, mode: 'session' })}
              className="absolute inset-e-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground opacity-0 transition-opacity hover:text-[var(--error-text)] group-hover/dir:opacity-100 group-has-[:focus-visible]/dir:opacity-100 oc-control-focus outline-none"
              aria-label={t('sessions.archivePage.deleteProjectAria', { label })}
            >
              <Icon name="delete-bin" className="h-3.5 w-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>{t('sessions.archivePage.deleteProject')}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}
