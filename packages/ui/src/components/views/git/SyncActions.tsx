import React from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Icon } from "@/components/icon/Icon";
import { Spinner } from "@/components/ui/spinner";
import type { GitRemote } from '@/lib/gitApi';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { ButtonTooltip } from '@/components/ui/action-toolbar';

type SyncAction = 'fetch' | 'pull' | 'sync' | 'publish' | null;

interface SyncActionsProps {
  syncAction: SyncAction;
  remotes: GitRemote[];
  onFetch: (remote: GitRemote) => void;
  onPull: (remote: GitRemote) => void;
  onSync: (remote: GitRemote) => void;
  onPublish: () => void;
  onChooseSyncTargets: () => void;
  currentBranch?: string;
  hasTracking?: boolean;
  onRemoveRemote?: (remote: GitRemote) => void;
  disabled: boolean;
  removingRemoteName?: string | null;
  iconOnly?: boolean;
  aheadCount?: number;
  behindCount?: number;
  trackingRemoteName?: string;
  trackingBranch?: string | null;
  hasUncommittedChanges?: boolean;
  choosesPushDestination?: boolean;
}

export const SyncActions: React.FC<SyncActionsProps> = ({
  syncAction,
  remotes = [],
  onFetch,
  onPull,
  onSync,
  onPublish,
  onChooseSyncTargets,
  currentBranch,
  hasTracking = false,
  onRemoveRemote,
  disabled,
  removingRemoteName = null,
  aheadCount = 0,
  behindCount = 0,
  trackingRemoteName,
  hasUncommittedChanges = false,
  choosesPushDestination = false,
}) => {
  const { t } = useI18n();
  const isRemovingRemote = Boolean(removingRemoteName);
  const trackingRemote = trackingRemoteName
    ? remotes.find((remote) => remote.name === trackingRemoteName)
    : undefined;
  const blocksRebaseSync = behindCount > 0 && hasUncommittedChanges;
  const detached = !currentBranch || currentBranch === 'HEAD';
  const publish = !hasTracking;
  const isPrimaryDisabled = disabled || syncAction !== null || isRemovingRemote || detached || (!publish && blocksRebaseSync);
  const isDropdownDisabled = disabled || syncAction !== null || isRemovingRemote || remotes.length === 0;
  const isPullDisabled = !trackingRemote || hasUncommittedChanges;
  const isPushDisabled = detached || (hasTracking && aheadCount === 0);
  const hasKnownSyncWork = aheadCount > 0 || behindCount > 0;
  const fetchesOrPulls = syncAction === 'fetch' || syncAction === 'pull';
  const publishLabel = t(choosesPushDestination ? 'gitView.publish.pushTo' : 'gitView.publish.title');
  const primaryWord = publish ? publishLabel : t('gitView.sync.sync');
  const primaryCounts = detached ? '' : [
    behindCount > 0 ? `↓${behindCount}` : null,
    aheadCount > 0 ? `↑${aheadCount}` : null,
  ].filter(Boolean).join(' ');
  const tooltipLabel = detached ? t('gitView.publish.detached') : publish ? publishLabel : blocksRebaseSync
    ? t('gitView.sync.commitOrStashTooltip')
    : trackingRemote
    ? hasKnownSyncWork
      ? t('gitView.sync.syncChangesTooltip', { ahead: aheadCount, behind: behindCount })
      : t('gitView.sync.syncChanges')
    : t('gitView.sync.noRemoteTooltip');

  const handleSync = () => {
    if (publish) { onPublish(); return; }
    if (!trackingRemote) {
      onChooseSyncTargets();
      return;
    }
    onSync(trackingRemote);
  };

  return (
    <div className="inline-flex items-center gap-px">
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex" tabIndex={blocksRebaseSync || detached ? 0 : undefined}>
            <Button
              variant="secondary"
              size="sm"
              onClick={handleSync}
              disabled={isPrimaryDisabled}
              aria-busy={syncAction === 'sync' || syncAction === 'publish'}
              className="rounded-e-none"
              aria-label={publish ? publishLabel : t('gitView.sync.syncChanges')}
            >
              {syncAction === 'sync' || syncAction === 'publish' ? (
                <Spinner className="size-4" />
              ) : (
                <Icon name="refresh" className="size-4" />
              )}
              {primaryCounts ? (
                <span className="sync-actions__text whitespace-nowrap tabular-nums">
                  <span className="sync-actions__label">{primaryWord}</span> {primaryCounts}
                </span>
              ) : (
                <span className="sync-actions__text sync-actions__label whitespace-nowrap">{primaryWord}</span>
              )}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent sideOffset={8}>{tooltipLabel}</TooltipContent>
      </Tooltip>

      <DropdownMenu>
        <ButtonTooltip label={t('gitView.sync.moreActionsAria')} side="bottom">
          <DropdownMenuTrigger asChild>
            <Button
              variant="secondary"
              size="sm"
              className="w-6 rounded-s-none px-0 text-muted-foreground hover:text-foreground has-[>svg]:px-0"
              disabled={isDropdownDisabled}
              aria-busy={fetchesOrPulls}
              aria-label={t('gitView.sync.moreActionsAria')}
            >
              <Icon name={fetchesOrPulls ? 'loader-4' : 'arrow-down-s'} className={cn('size-4', fetchesOrPulls && 'animate-spin')} />
            </Button>
          </DropdownMenuTrigger>
        </ButtonTooltip>
        <DropdownMenuContent align="end" className="w-[min(360px,calc(100vw-2rem))] max-h-[min(320px,var(--available-height))] overflow-y-auto">
          <DropdownMenuItem disabled={isPushDisabled} onSelect={onPublish}>
            <Icon name="arrow-up" className="size-4 text-muted-foreground" />
            {hasTracking ? t('gitView.sync.push') : publishLabel}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={isPullDisabled}
            onSelect={() => {
              if (trackingRemote) onPull(trackingRemote);
            }}
          >
            <Icon name="arrow-down" className="size-4 text-muted-foreground" />
            {t('gitView.sync.pullRebase')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {remotes.map((remote) => (
            <DropdownMenuItem
              key={remote.name}
              onSelect={() => onFetch(remote)}
            >
              <div className="flex w-full items-center gap-2">
                <Icon name="download" className="size-4 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-col">
                    <span className="typography-ui-label text-foreground">
                      {t('gitView.sync.fetchFromRemote', { name: remote.name })}
                    </span>
                    <span className="typography-meta text-muted-foreground truncate">
                      {remote.fetchUrl}
                    </span>
                  </div>
                </div>
                {onRemoveRemote && remote.name !== trackingRemoteName ? (
                  // external: https://developer.mozilla.org/en-US/docs/Web/CSS/pointer-events#none The disabled button passes pointer events to this wrapper; stop them before the fetch item.
                  <span className="inline-flex" onClick={(event) => event.stopPropagation()} onMouseUp={(event) => event.stopPropagation()}>
                    <ButtonTooltip sideOffset={8} label={t('gitView.header.removeRemoteTitle', { name: remote.name })}>
                      <Button
                        type="button"
                        variant="destructive"
                        size="xs"
                        className="w-6 px-0 has-[>svg]:px-0"
                        disabled={syncAction !== null || isRemovingRemote}
                        onPointerDown={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                        }}
                        onClick={(event) => {
                          event.preventDefault();
                          event.stopPropagation();
                          onRemoveRemote(remote);
                        }}
                        aria-label={t('gitView.header.removeRemoteAria', { name: remote.name })}
                      >
                        {removingRemoteName === remote.name ? (
                          <Spinner className="size-3.5" />
                        ) : (
                          <Icon name="close" className="size-3.5" />
                        )}
                      </Button>
                    </ButtonTooltip>
                  </span>
                ) : null}
              </div>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
};
