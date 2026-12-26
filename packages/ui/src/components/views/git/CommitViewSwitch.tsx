import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';

const graphIcon: IconName = 'git-graph';

export function CommitViewSwitch({ graph, onChange }: { graph: boolean; onChange: (next: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('gitView.history.title')}
      className="oc-recessed inline-flex shrink-0 items-center rounded-[var(--oc-radius-tile)] p-0.5 bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] [[data-git-header-review-icons]_&>button]:w-7 [[data-git-header-review-icons]_&>button]:px-0">
      {[false, true].map(mode => {
        const label = mode ? t('gitView.graph.title') : t('gitView.list.title');
        return (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="sm" aria-pressed={graph === mode} aria-label={label}
                className={cn('h-6', graph === mode && 'oc-raised bg-background text-foreground dark:bg-surface-elevated')}
                onClick={() => onChange(mode)}>
                <Icon name={mode ? graphIcon : 'list-unordered'} className="size-4" />
                <span className="git-header__review-label typography-ui-label">{label}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{label}</TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
