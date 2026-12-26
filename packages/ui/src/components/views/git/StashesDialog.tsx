import { rankByQuery } from '@/lib/search/fuzzySearch';
import React from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui';
import { Icon } from "@/components/icon/Icon";
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { GitStashEntry } from '@/lib/api/types';
import type { GitStashHashActions } from '@/lib/api/gitStash';
import { applyGitStash, countGitStashFiles, dropGitStash, listGitStashes, popGitStash, stashGitChanges } from '@/lib/gitApi';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { captureGitActionRuntime, type InVisit } from './gitActionRuntime';
import { ROW_ACTION_CLASS } from './rowAction';

interface StashesDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  directory: string | null;
  hasUncommittedChanges: boolean;
  hasStagedChanges?: boolean;
  uncommittedFileCount: number;
  onChanged?: (change?: { affectsIndex?: boolean }) => void | Promise<void>;
}

const STASH_COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const hasStashHash = (stash: GitStashEntry) => STASH_COMMIT_HASH.test(stash.hash);

type StashOperation = 'create' | `apply:${string}` | `pop:${string}` | `drop:${string}` | null;

export const StashesDialog: React.FC<StashesDialogProps> = ({
  open,
  onOpenChange,
  directory,
  hasUncommittedChanges,
  hasStagedChanges = false,
  uncommittedFileCount,
  onChanged,
}) => {
  const { t } = useI18n();
  const { git } = useRuntimeAPIs();
  const { confirm, dialog: confirmDialog } = useConfirmDialog();
  const [stashes, setStashes] = React.useState<GitStashEntry[]>([]);
  const [hashActions, setHashActions] = React.useState<GitStashHashActions>({ available: true });
  const [isLoading, setIsLoading] = React.useState(false);
  const [query, setQuery] = React.useState('');
  const [message, setMessage] = React.useState('');
  const [operation, setOperation] = React.useState<StashOperation>(null);
  const [fileCounts, setFileCounts] = React.useState<Record<string, number>>({});

  const load = React.useCallback(async (inVisit: InVisit = (step) => step) => {
    if (!directory) return;
    setIsLoading(true);
    try {
      const result = await inVisit(listGitStashes(directory));
      setStashes(result.stashes);
      setHashActions(result.hashActions ?? { available: true });
      setFileCounts({});
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.stashes.toast.loadFailed'));
    } finally {
      setIsLoading(false);
    }
  }, [directory, t]);

  React.useEffect(() => {
    if (open) void load();
  }, [load, open]);

  React.useEffect(() => {
    if (!open || !directory || stashes.length === 0) return;
    let cancelled = false;
    const refs = stashes.map((stash) => stash.ref);
    void countGitStashFiles(directory, refs).then((result) => {
      if (!cancelled) setFileCounts(result.counts);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [directory, open, stashes]);

  const filtered = React.useMemo(
    () => rankByQuery(stashes, query, (stash) => [stash.message, stash.ref, stash.relativeTime]),
    [query, stashes],
  );

  const refreshAfterChange = React.useCallback(async (change?: { affectsIndex?: boolean }, inVisit?: InVisit) => {
    await load(inVisit);
    await onChanged?.(change);
  }, [load, onChanged]);

  const handleCreate = async () => {
    if (!directory || operation) return;
    setOperation('create');
    const { inVisit } = captureGitActionRuntime(directory, git);
    try {
      const result = await inVisit(stashGitChanges(directory, { message: message.trim() || undefined }));
      if (result.created) {
        toast.success(t('gitView.stashes.toast.created'));
        setMessage('');
      } else {
        toast.info(t('gitView.stashes.toast.noChanges'));
      }
      await refreshAfterChange({ affectsIndex: Boolean(result.created && hasStagedChanges) }, inVisit);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('gitView.stashes.toast.createFailed'));
    } finally {
      setOperation(null);
    }
  };

  const runStashAction = async (stash: GitStashEntry, kind: 'apply' | 'pop' | 'drop') => {
    if (!directory || operation || !hasStashHash(stash)) return;
    if (kind !== 'apply' && !hashActions.available) return;
    const { inVisit, isCurrentVisit } = captureGitActionRuntime(directory, git);
    if (kind === 'drop') {
      const name = stash.message || t('gitView.stashes.untitled');
      const confirmed = await confirm({
        title: t('gitView.stashes.actions.drop'),
        message: t('gitView.stashes.confirm.drop', { name }),
        object: name,
        action: t('gitView.stashes.actions.drop'),
        destructive: true,
      });
      if (!confirmed || !isCurrentVisit()) return;
    }
    setOperation(`${kind}:${stash.ref}`);
    try {
      if (kind === 'apply') await inVisit(applyGitStash(directory, { ref: stash.hash }));
      if (kind === 'pop') await inVisit(popGitStash(directory, { ref: stash.hash }));
      if (kind === 'drop') await inVisit(dropGitStash(directory, { ref: stash.hash }));
      const successKey = kind === 'apply' ? 'gitView.stashes.toast.applySuccess' : kind === 'pop' ? 'gitView.stashes.toast.popSuccess' : 'gitView.stashes.toast.dropSuccess';
      toast.success(t(successKey));
      await refreshAfterChange({ affectsIndex: kind !== 'drop' }, inVisit);
    } catch (error) {
      const failedKey = kind === 'apply' ? 'gitView.stashes.toast.applyFailed' : kind === 'pop' ? 'gitView.stashes.toast.popFailed' : 'gitView.stashes.toast.dropFailed';
      toast.error(error instanceof Error ? error.message : t(failedKey));
      await refreshAfterChange({ affectsIndex: kind !== 'drop' }, inVisit);
    } finally {
      setOperation(null);
    }
  };

  const isOperating = operation !== null;
  const hashActionsNoteId = 'stash-hash-actions-note';
  const hashActionsReason = hashActions.available ? null
    : hashActions.reason === 'multiple-stashes'
      ? t('gitView.stashes.hashActions.multipleStashes')
      : hashActions.reason === 'git-too-old'
        ? t('gitView.stashes.hashActions.gitTooOld', { version: hashActions.version ?? '' })
        : t('gitView.stashes.hashActions.gitVersionUnknown');

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[70vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>{t('gitView.stashes.title')}</DialogTitle>
          <DialogDescription>{t('gitView.stashes.description')}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-1.5">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={message}
              onChange={(event) => setMessage(event.target.value)}
              placeholder={t('gitView.stashes.messagePlaceholder')}
              disabled={isOperating || !hasUncommittedChanges}
              className="flex-1"
            />
            <Button onClick={handleCreate} disabled={!hasUncommittedChanges || isOperating || !directory} aria-busy={operation === 'create'}>
              <ButtonFeedback state={operation === 'create' ? 'pending' : null}>
                <Icon name="inbox-archive" className="size-4" />
                {t('gitView.stashes.actions.stashCurrentWithCount', { count: uncommittedFileCount })}
              </ButtonFeedback>
            </Button>
          </div>
          <p className="typography-micro text-muted-foreground">{t('gitView.stashes.includeUntrackedHint')}</p>
        </div>

        <div className="relative">
          <Icon name="search" className="absolute inset-s-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('gitView.stashes.searchPlaceholder')} className="ps-8" />
        </div>

        {hashActionsReason && stashes.length > 0 ? (
          <p id={hashActionsNoteId} role="note" className="typography-micro text-muted-foreground">{hashActionsReason}</p>
        ) : null}

        <ScrollableOverlay outerClassName="flex-1 min-h-0" disableHorizontal>
          {isLoading ? (
            <div className="flex items-center justify-center py-10 text-muted-foreground"><Icon name="loader-4" className="size-5 animate-spin" /></div>
          ) : filtered.length === 0 ? (
            <div className="py-8 text-center text-muted-foreground">{query ? t('gitView.stashes.empty.search') : t('gitView.stashes.empty.list')}</div>
          ) : filtered.map((stash, index) => (
            <div key={stash.ref} className="group -mx-2 flex items-center gap-2 rounded-md px-2 py-1.5 transition-colors hover:bg-interactive-hover">
              <div className="min-w-0 flex-1">
                <p dir={stash.message ? 'auto' : undefined} className="oc-ui-start-align typography-ui-label truncate text-foreground">{stash.message || t('gitView.stashes.untitled')}</p>
                <p className="typography-micro truncate text-muted-foreground">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span>{index === 0 && !query.trim() ? t('gitView.stashes.latestLabel') : t('gitView.stashes.itemNumber', { number: index + 1 })}</span>
                    </TooltipTrigger>
                    <TooltipContent sideOffset={6}>{stash.ref}</TooltipContent>
                  </Tooltip>
                  {' · '}{stash.relativeTime} · {typeof fileCounts[stash.ref] === 'number' ? t('gitView.stashes.fileCount', { count: fileCounts[stash.ref] }) : t('gitView.stashes.fileCountLoading')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:has-[:focus-visible]:opacity-100 sm:has-[[aria-busy=true]]:opacity-100">
                <StashIconButton label={t('gitView.stashes.actions.apply')} loading={operation === `apply:${stash.ref}`} onClick={() => runStashAction(stash, 'apply')} disabled={isOperating || !hasStashHash(stash)}><Icon name="inbox-unarchive" className="size-3.5" /></StashIconButton>
                <StashIconButton label={t('gitView.stashes.actions.pop')} loading={operation === `pop:${stash.ref}`} onClick={() => runStashAction(stash, 'pop')} disabled={isOperating || !hasStashHash(stash) || !hashActions.available} describedBy={hashActionsReason ? hashActionsNoteId : undefined}><Icon name="inbox-unarchive-fill" className="size-3.5" /></StashIconButton>
                <StashIconButton label={t('gitView.stashes.actions.drop')} loading={operation === `drop:${stash.ref}`} onClick={() => runStashAction(stash, 'drop')} disabled={isOperating || !hasStashHash(stash) || !hashActions.available} destructive describedBy={hashActionsReason ? hashActionsNoteId : undefined}><Icon name="delete-bin" className="size-3.5" /></StashIconButton>
              </div>
            </div>
          ))}
        </ScrollableOverlay>
        {confirmDialog}
      </DialogContent>
    </Dialog>
  );
};

const StashIconButton: React.FC<{ label: string; loading: boolean; disabled: boolean; destructive?: boolean; describedBy?: string; onClick: () => void; children: React.ReactNode }> = ({ label, loading, disabled, destructive, describedBy, onClick, children }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" aria-label={label} aria-busy={loading || undefined} aria-describedby={describedBy} className={cn(ROW_ACTION_CLASS, 'size-6', destructive && 'text-[var(--error-text)] hover:text-[color-mix(in_srgb,var(--error-text)_78%,var(--foreground))]')} onClick={onClick} disabled={disabled}>
        {loading ? <Icon name="loader-4" className="size-3.5 animate-spin" /> : children}
      </button>
    </TooltipTrigger>
    <TooltipContent sideOffset={6}>{label}</TooltipContent>
  </Tooltip>
);
