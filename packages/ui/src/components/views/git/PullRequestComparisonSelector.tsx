import { useEffect, useState } from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { formatChangeRequestReference } from '@/lib/source-control/providers/terminology';
import { useSourceControlProvider } from '@/lib/source-control/providers/registry';
import { useTabletLayout } from '@/lib/device';
import { cn } from '@/lib/utils';
import type { usePullRequestComparison } from '@/hooks/usePullRequestComparison';
import { joinProjectPath } from '@/lib/source-control/projectPath';
import { revisionSuffix } from '@/lib/diff/pullRequestDiff';
import { PullRequestFilterButton } from './PullRequestFilterButton';
import { DEFAULT_PULL_REQUEST_FILTER } from './pullRequestFilter';

export function PullRequestComparisonSelector({ comparison, mobile = false }: {
  comparison: ReturnType<typeof usePullRequestComparison>;
  mobile?: boolean;
}) {
  const { t: translate } = useI18n();
  const descriptor = useSourceControlProvider(comparison.provider);
  const t = (key: I18nKey) => translate(changeRequestCopy(key, descriptor.terminology.changeRequest));
  const reference = (number: number) => formatChangeRequestReference(descriptor, number);
  const tablet = useTabletLayout();
  const sheet = mobile && !tablet.enabled;
  const [open, setOpen] = useState(false);
  const { enabled, setFilter } = comparison;
  useEffect(() => {
    if (enabled) return;
    setOpen(false);
    setFilter(DEFAULT_PULL_REQUEST_FILTER);
  }, [enabled, setFilter]);
  const label = t('pullRequestComparison.select');
  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next && !comparison.loading) void comparison.revalidate();
    if (!next) {
      comparison.setQuery('');
      setFilter(DEFAULT_PULL_REQUEST_FILTER);
    }
  };
  const selected = comparison.selectedSource;
  const selectedLabel = selected ? `${reference(selected.number)}${revisionSuffix(selected)}` : label;
  const trigger = <Button variant="ghost" className={cn(dropdownTriggerVariants({ size: mobile ? 'mobile' : 'default' }), 'min-w-0 max-w-48')}
    data-mobile-comparison-trigger={mobile || undefined}
    onClick={sheet ? () => changeOpen(true) : undefined}
    aria-haspopup={sheet ? 'dialog' : undefined} aria-expanded={sheet ? open : undefined}
    aria-label={label}>
    <span className="truncate">{selectedLabel}</span>
    <Icon name="arrow-down-s" className="size-3.5" />
  </Button>;
  const { visiblePrs } = comparison;
  const picker = <Command className="min-h-0" shouldFilter={false} onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation(); }}>
    <CommandInput autoFocus={!sheet} value={comparison.query} onValueChange={comparison.setQuery}
      trailing={<span className="contents" onKeyDown={(event) => { if (event.key !== 'Escape') event.stopPropagation(); }}>
        <PullRequestFilterButton comparison={comparison} mobile={sheet} />
      </span>}
      placeholder={t('session.githubPrPicker.searchPlaceholder')} aria-label={t('session.githubPrPicker.searchPlaceholder')} />
    {comparison.loading ? <div className="flex items-center gap-2 p-4 typography-meta text-muted-foreground">
      <Icon name="loader-4" className="size-4 animate-spin" />{t('session.githubPrPicker.loading.pullRequests')}
    </div> : comparison.error && comparison.prs.length === 0 && !comparison.hasMore ? <div className="flex flex-col items-center gap-2 p-4 typography-meta text-muted-foreground">
      <span>{comparison.error}</span>
      <Button variant="outline" size="sm" onClick={() => void comparison.refresh()}>{t('diffView.actions.retry')}</Button>
    </div> : <CommandList className={cn('min-h-0', mobile && 'max-h-[min(45dvh,24rem)]')}>
      <CommandEmpty>{t('session.githubPrPicker.empty.noPullRequestsFound')}</CommandEmpty>
      <CommandGroup>
        {open && visiblePrs.map((pr) => {
          const key = `${joinProjectPath(pr.project.owner, pr.project.name)}#${pr.number}`;
          return <CommandItem key={key} value={key} className={mobile ? 'min-h-11' : undefined}
            onSelect={() => { comparison.select(pr); changeOpen(false); }}>
            <div className="min-w-0 flex-1">
              <div dir="auto" className="oc-ui-start-align truncate typography-ui-label" title={pr.title}>{reference(pr.number)} {pr.title}</div>
              <div dir="ltr" className="oc-ui-start-align truncate typography-meta text-muted-foreground">{joinProjectPath(pr.project.owner, pr.project.name)} · {pr.head} → {pr.base}</div>
            </div>
            {selected?.number === pr.number && selected.sourceRepo?.owner === pr.project.owner && selected.sourceRepo?.repo === pr.project.name
              && <Icon name="check" className="size-4 shrink-0 text-foreground" />}
          </CommandItem>;
        })}
      </CommandGroup>
      {comparison.error && <p className="px-3 py-2 typography-meta text-muted-foreground">{comparison.error}</p>}
      {!comparison.error && comparison.incompleteProjectIds.length > 0 && <div className="flex items-center justify-between gap-2 px-3 py-2 typography-meta text-muted-foreground">
        <span>{t('pullRequestComparison.partial')}</span>
        <Button variant="outline" size="sm" onClick={() => void comparison.refresh()}>{t('diffView.actions.retry')}</Button>
      </div>}
      {comparison.hasMore && <Button variant="ghost" size="sm" disabled={comparison.loadingMore} aria-busy={comparison.loadingMore} onClick={() => void comparison.loadMore()}>
        <ButtonFeedback state={comparison.loadingMore ? 'pending' : null}>{comparison.error ? t('diffView.actions.retry') : t('session.githubPrPicker.actions.loadMore')}</ButtonFeedback>
      </Button>}
    </CommandList>}
  </Command>;
  if (sheet) return <>{trigger}<MobileOverlayPanel open={open} title={label} onClose={() => changeOpen(false)}>{picker}</MobileOverlayPanel></>;
  return <DropdownMenu open={open} onOpenChange={changeOpen}>
    <HoverTooltip label={selected?.sourceRepo ? `${joinProjectPath(selected.sourceRepo.owner, selected.sourceRepo.repo)} ${selectedLabel}` : label} side="bottom">
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
    </HoverTooltip>
    <DropdownMenuContent align="start" className="flex max-h-[min(var(--available-height),32rem)] w-[32rem] max-w-[calc(100vw-2rem)] flex-col overflow-hidden p-0">{picker}</DropdownMenuContent>
  </DropdownMenu>;
}
