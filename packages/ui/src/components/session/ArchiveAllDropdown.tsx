import React from 'react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';

interface ArchiveAllDropdownProps {
  onArchiveAll?: () => void;
}

const ArchiveAllDropdown: React.FC<ArchiveAllDropdownProps> = ({ onArchiveAll }) => {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <Tooltip delayDuration={500}>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md p-2 text-muted-foreground transition-colors hover:text-foreground data-[popup-open]:text-foreground"
              aria-label={t('vscodeLayout.actions.archiveAllAria')}
            >
              <Icon name="archive" className="h-5 w-5" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}><p>{t('vscodeLayout.actions.archiveAllAria')}</p></TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="min-w-[160px]">
        <DropdownMenuItem onSelect={onArchiveAll}>
          {t('vscodeLayout.actions.archiveAllConfirm')}
        </DropdownMenuItem>
        <DropdownMenuItem>{t('vscodeLayout.actions.cancel')}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export { ArchiveAllDropdown };
