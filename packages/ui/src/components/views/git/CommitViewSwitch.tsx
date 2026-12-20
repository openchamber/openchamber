import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';

export function CommitViewSwitch({ graph, onChange }: { graph: boolean; onChange: (next: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={t('gitView.history.title')}
      className="oc-recessed inline-flex shrink-0 items-center gap-0.5 rounded-lg bg-[color-mix(in_srgb,var(--foreground)_4%,transparent)] p-0.5">
      {[false, true].map(mode => {
        const label = mode ? t('gitView.graph.title') : t('gitView.list.title');
        return (
          <Tooltip key={label}>
            <TooltipTrigger asChild>
              <Button type="button" variant="ghost" size="xs" aria-pressed={graph === mode} aria-label={label}
                className={graph === mode ? 'oc-raised bg-background text-foreground dark:bg-surface-elevated' : 'text-muted-foreground'}
                onClick={() => onChange(mode)}>
                <Icon name={mode ? 'git-branch' : 'list-unordered'} className="size-4" />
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
