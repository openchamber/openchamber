import { useState } from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { HoverTooltip } from '@/components/ui/row-tooltip';
import { useI18n } from '@/lib/i18n';
import { useTabletLayout } from '@/lib/device';
import { useChangeRequestTerm } from '@/lib/source-control/providers/registry';
import type { ChangeRequestTerm } from '@/lib/source-control/providers/descriptor';
import { rankByQuery } from '@/lib/search/fuzzySearch';
import { cn } from '@/lib/utils';
import { branchBaseChainRank, branchRefLabel, type BranchComparisonChainSource } from './baseBranch';

export interface BranchComparisonChainEntry {
  ref: string;
  source: BranchComparisonChainSource;
}

interface BranchComparisonSelectorProps {
  branches: readonly string[];
  defaultBranches?: Readonly<Record<string, string>>;
  primaryRemote?: string | null;
  currentBranch: string | null;
  base: string | null;
  onSelect: (ref: string) => void;
  automatic?: boolean;
  onSelectAutomatic?: () => void;
  mobile?: boolean;
  chain?: readonly BranchComparisonChainEntry[];
  onOpenChain?: () => void;
  providerId?: string | null;
  changeRequestTerm?: ChangeRequestTerm;
}

export function BranchComparisonSelector({ branches, defaultBranches, primaryRemote, currentBranch, base, onSelect, automatic = false, onSelectAutomatic, mobile = false, chain = [], onOpenChain, providerId, changeRequestTerm: providedTerm }: BranchComparisonSelectorProps) {
  const { t } = useI18n();
  const providerTerm = useChangeRequestTerm(providerId);
  const changeRequestTerm = providedTerm ?? providerTerm;
  const tabletLayout = useTabletLayout();
  const useSheet = mobile && !tabletLayout.enabled;
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const label = base ? branchRefLabel(base) : t('gitView.pr.field.baseBranch');
  const primaryDefault = primaryRemote && defaultBranches?.[primaryRemote] ? `remotes/${primaryRemote}/${defaultBranches[primaryRemote]}` : null;
  const chainSourceLabel = (source: BranchComparisonChainSource): string => {
    switch (source) {
      case 'chosen': return t('gitView.branch.baseSource.chosen');
      case 'pull-request': return changeRequestTerm === 'mergeRequest'
        ? t('gitView.branch.baseSource.pullRequest.mr')
        : changeRequestTerm === 'change'
          ? t('gitView.branch.baseSource.pullRequest.change')
          : t('gitView.branch.baseSource.pullRequest');
      case 'restacked-parent': return t('gitView.branch.baseSource.restackedParent');
      case 'nearer-stack-layer': return t('gitView.branch.baseSource.nearerStackLayer');
      case 'recorded-parent': return t('gitView.branch.baseSource.recordedParent');
      case 'created-from': return t('gitView.branch.baseSource.createdFrom');
      case 'default': return t('gitView.branch.baseSource.default');
    }
  };
  const isBare = !search.trim();
  const chainItems = chain.map((entry) => ({
    ...entry,
    pickerRef: entry.ref.startsWith('refs/')
      ? entry.ref
      : primaryRemote && entry.ref.startsWith(`${primaryRemote}/`)
        ? `refs/remotes/${entry.ref}`
        : `refs/heads/${entry.ref}`,
  }));
  const chainSelected = (entry: BranchComparisonChainEntry & { pickerRef: string }) => entry.ref === base || entry.pickerRef === base || (entry.ref.startsWith('refs/remotes/') && entry.ref.slice('refs/remotes/'.length) === base);
  const chainRefs = new Set(isBare ? chainItems.map((entry) => entry.pickerRef) : []);
  const branchRows = [...new Set(branches)]
    .filter((name) => name !== currentBranch)
    .sort((a, b) => Number(b === primaryDefault) - Number(a === primaryDefault) || (a < b ? -1 : a > b ? 1 : 0))
    .map((name) => ({
      ref: name.startsWith('remotes/') ? `refs/${name}` : `refs/heads/${name}`,
      label: branchRefLabel(name),
    }))
    .filter(({ ref }) => !(isBare && chainRefs.has(ref)));

  const changeOpen = (nextOpen: boolean) => {
    if (nextOpen) onOpenChain?.();
    setOpen(nextOpen);
    if (!nextOpen) setSearch('');
  };
  const trigger = (
    <Button
      variant="outline"
      className={cn(dropdownTriggerVariants({ size: mobile ? 'mobile' : 'default' }), 'min-w-0 max-w-48')}
      data-mobile-comparison-trigger={mobile || undefined}
      aria-label={t('gitView.pr.field.baseBranch')}
      aria-haspopup={useSheet ? 'dialog' : undefined}
      aria-expanded={useSheet ? open : undefined}
      disabled={!currentBranch}
      onClick={useSheet ? () => changeOpen(true) : undefined}
    >
      <Icon name="git-branch" className="size-3.5" />
      <span className="truncate">{label}</span>
      <Icon name="arrow-down-s" className="size-3.5" />
    </Button>
  );
  const picker = (
    <Command shouldFilter={false} onKeyDown={(event) => {
      if (event.key !== 'Escape') event.stopPropagation();
    }}>
      <CommandInput
        autoFocus={!useSheet}
        value={search}
        onValueChange={setSearch}
        placeholder={t('gitView.branch.searchPlaceholder')}
        aria-label={t('gitView.branch.searchPlaceholder')}
      />
      <CommandList className={mobile ? 'max-h-[min(45dvh,24rem)]' : undefined}>
        <CommandEmpty>{t('gitView.branch.empty')}</CommandEmpty>
        {onSelectAutomatic && !search.trim() && (
          <CommandGroup>
            <CommandItem value="automatic" className={mobile ? 'min-h-11' : undefined} onSelect={() => {
              onSelectAutomatic();
              changeOpen(false);
            }}>
              <span className="min-w-0 flex-1 truncate">{t('gitView.branch.comparisonBaseAutomatic')}</span>
              {automatic && <Icon name="check" className="size-3.5" />}
            </CommandItem>
          </CommandGroup>
        )}
        {open && isBare && chainItems.length > 0 && (
          <CommandGroup heading={t('gitView.branch.baseChainHeading')}>
            {[...chainItems].sort((a, b) => branchBaseChainRank(a.source) - branchBaseChainRank(b.source) || (a.pickerRef < b.pickerRef ? -1 : a.pickerRef > b.pickerRef ? 1 : 0)).map((entry) => (
              <CommandItem key={`chain-${entry.pickerRef}`} value={entry.pickerRef} className={mobile ? 'min-h-11' : undefined} onSelect={() => {
                onSelect(entry.pickerRef);
                changeOpen(false);
              }}>
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <span dir="ltr" className="oc-ui-start-align min-w-0 truncate" title={entry.pickerRef}>{branchRefLabel(entry.pickerRef)}</span>
                  <span className="shrink-0 typography-micro text-muted-foreground">{chainSourceLabel(entry.source)}</span>
                </span>
                {chainSelected(entry) && <Icon name="check" className="size-3.5" />}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandGroup>
          {open && rankByQuery(branchRows, search, (branch) => [branch.label]).map((branch) => (
            <CommandItem key={branch.ref} value={branch.ref} className={mobile ? 'min-h-11' : undefined} onSelect={() => {
              onSelect(branch.ref);
              changeOpen(false);
            }}>
              <span dir="ltr" className="oc-ui-start-align min-w-0 flex-1 truncate" title={branch.ref}>{branch.label}</span>
              {!automatic && (branch.ref === base || branch.label === base) && <Icon name="check" className="size-3.5" />}
            </CommandItem>
          ))}
        </CommandGroup>
      </CommandList>
    </Command>
  );
  if (useSheet) {
    return <>
      {trigger}
      <MobileOverlayPanel open={open} title={t('gitView.pr.field.baseBranch')} onClose={() => changeOpen(false)}>
        {picker}
      </MobileOverlayPanel>
    </>;
  }
  return (
    <DropdownMenu open={open} onOpenChange={changeOpen}>
      <HoverTooltip label={base ? t('contextTooltips.diff.branchCompared', { branch: label }) : t('contextTooltips.diff.branchChoose')} side="bottom">
        <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      </HoverTooltip>
      <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-2rem)] p-0">
        {picker}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
