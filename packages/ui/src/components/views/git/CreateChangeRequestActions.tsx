import type { ReactNode } from 'react';
import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { useI18n } from '@/lib/i18n';

export function CreateChangeRequestActions({ label, draft, creating, disabled, onCreate, onChooseDraft }: {
  label: string;
  draft: boolean;
  creating: boolean;
  disabled: boolean;
  onCreate: () => void;
  onChooseDraft: (draft: boolean) => void;
}): ReactNode {
  const { t } = useI18n();
  return (
    <div className="flex items-center gap-px">
      <ButtonTooltip sideOffset={8} label={t('contextTooltips.git.createChangeRequest')}>
        <Button
          size="sm"
          className="rounded-e-none"
          onClick={onCreate}
          disabled={disabled}
          aria-busy={creating}
        >
          <ButtonFeedback state={creating ? 'pending' : null}>
            <Icon name={draft ? 'git-pr-draft' : 'git-pull-request'} className="size-4" />
            <span>{label}</span>
          </ButtonFeedback>
        </Button>
      </ButtonTooltip>
      <DropdownMenu>
        <ButtonTooltip sideOffset={8} label={t('gitView.pr.createKindAria')}>
          <DropdownMenuTrigger asChild>
            <Button
              size="sm"
              className="rounded-s-none px-1.5"
              disabled={creating}
              aria-label={t('gitView.pr.createKindAria')}
            >
              <Icon name="arrow-down-s" className="size-4" />
            </Button>
          </DropdownMenuTrigger>
        </ButtonTooltip>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuRadioGroup value={draft ? 'draft' : 'ready'} onValueChange={(value) => onChooseDraft(value === 'draft')}>
            <DropdownMenuRadioItem value="ready">{t('gitView.pr.actions.createPr')}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="draft">{t('gitView.pr.actions.createDraftPr')}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
