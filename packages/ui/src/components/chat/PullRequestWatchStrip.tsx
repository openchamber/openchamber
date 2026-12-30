import React, { memo } from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ActivityItem } from './composer/ui/SessionActivity';
import { useSessionActivity } from './composer/ui/activityDisclosure';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useRevealWhileOpen } from '@/hooks/useRevealWhileOpen';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { changeRequestCopy } from '@/lib/source-control/changeRequestCopy';
import { cn } from '@/lib/utils';
import { changeRequestReferenceOfUrl, changeRequestTermOfUrl, useRepositoryUrlMatcher, type RepositoryUrlMatcher } from '@/lib/source-control/repositoryUrlMatcher';
import { usePrWatchStore, type PrWatch } from '@/sync/pr-watch';
import { stopPrWatch } from '@/sync/pr-watch-sync';

const STATUS_LABEL = {
  pending: 'chat.prWatch.status.pending',
  passed: 'chat.prWatch.status.passed',
  failed: 'chat.prWatch.status.failed',
  waking: 'chat.prWatch.status.waking',
} satisfies Partial<Record<PrWatch['status'], I18nKey>>;

const CARD_STATUS_LABEL = {
  ...STATUS_LABEL,
  open: 'chat.prWatch.status.open',
  unknown: 'chat.prWatch.status.unknown',
} satisfies Record<PrWatch['status'], I18nKey>;

const STATUS_ICON = {
  pending: 'time',
  passed: 'checkbox-circle',
  failed: 'close-circle',
  waking: 'time',
  open: 'git-pull-request',
  unknown: 'git-pull-request',
} satisfies Record<PrWatch['status'], IconName>;

const STATUS_COLOR = {
  pending: 'var(--status-info-text)',
  passed: 'var(--status-success-text)',
  failed: 'var(--status-error-text)',
  waking: 'var(--status-info-text)',
  open: 'var(--muted-foreground)',
  unknown: 'var(--muted-foreground)',
} satisfies Record<PrWatch['status'], string>;

const hasStatusLabel = (status: PrWatch['status']): status is keyof typeof STATUS_LABEL => status in STATUS_LABEL;

const NO_WATCHES: readonly PrWatch[] = [];

const STOP_BUTTON_CLASS = 'typography-meta shrink-0';

const StopButton: React.FC<React.PropsWithChildren<{ onStop: () => void; label?: string; className?: string }>> = ({ onStop, label, className, children }) => {
  const { t } = useI18n();
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onStop}
          onMouseDown={(event) => event.preventDefault()}
          aria-label={label}
          className={cn(STOP_BUTTON_CLASS, className)}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.prWatchStop')}</TooltipContent>
    </Tooltip>
  );
};

const WatchRow: React.FC<{ watch: PrWatch; urls: RepositoryUrlMatcher; onStop: (watch: PrWatch) => void }> = ({ watch, urls, onStop }) => {
  const { t } = useI18n();
  return (
    <div className="flex oc-composer-row min-w-0 items-center gap-2 ps-3 pe-1.5">
      <Icon name="git-pull-request" className="size-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
      <span className="min-w-0 flex-1 truncate typography-meta text-foreground" title={watch.title || undefined}>
        {t(changeRequestCopy('chat.prWatch.title', changeRequestTermOfUrl(watch.url, urls)), { number: watch.number })}
        {hasStatusLabel(watch.status) ? <span className="text-muted-foreground"> · {t(STATUS_LABEL[watch.status])}</span> : null}
      </span>
      <StopButton onStop={() => onStop(watch)}>{t('chat.prWatch.actions.stop')}</StopButton>
    </div>
  );
};

const CardWatchRow: React.FC<{ watch: PrWatch; urls: RepositoryUrlMatcher; onStop: (watch: PrWatch) => void }> = ({ watch, urls, onStop }) => {
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
  const row = useRevealWhileOpen<HTMLDivElement>(open, true);
  const reference = changeRequestReferenceOfUrl(watch.url, watch.number, urls);
  const title = watch.title.trim();
  const status = t(CARD_STATUS_LABEL[watch.status]);
  const stopLabel = t('chat.prWatch.actions.stopOne', { reference });
  const lead = (
    <>
      <span className="flex h-[1lh] shrink-0 items-center">
        <Icon name={STATUS_ICON[watch.status]} className="size-3.5" style={{ color: STATUS_COLOR[watch.status] }} aria-hidden="true" />
      </span>
      <span dir="ltr" className="shrink-0 text-muted-foreground">{reference}</span>
    </>
  );

  return (
    <div ref={row} className="@container flex oc-composer-row min-w-0 gap-2">
      {title ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => setOpen((value) => !value)}
          onMouseDown={(event) => event.preventDefault()}
          aria-expanded={open}
          className="typography-meta min-w-0 flex-1 shrink justify-start gap-2 whitespace-normal px-0 text-start font-normal normal-case"
        >
          {lead}
          <span className="min-w-0 flex-1 @lg:flex @lg:gap-3">
            <span dir="auto" title={open ? undefined : `${title}\n${status}`} className={cn('block oc-ui-start-align text-foreground @lg:min-w-0 @lg:flex-1', open ? 'wrap-anywhere' : 'truncate')}>{title}</span>
            <span className={cn('text-muted-foreground @lg:shrink-0', open ? 'block' : 'sr-only @lg:not-sr-only')}>{status}</span>
          </span>
          <span className="oc-watch-touch flex h-[1lh] shrink-0 items-center text-muted-foreground">
            <Icon name="arrow-right-s" className={cn('size-3.5', open ? 'rotate-90' : 'rtl:rotate-180')} aria-hidden="true" />
          </span>
        </Button>
      ) : (
        <div className="flex min-w-0 flex-1 gap-2 typography-meta text-foreground">
          {lead}
          <span className="min-w-0 flex-1">{status}</span>
        </div>
      )}
      <StopButton onStop={() => onStop(watch)} label={stopLabel} className="oc-watch-stop">
        <Icon name="close" className="size-4" aria-hidden="true" />
      </StopButton>
      {title && open ? (
        <div className="oc-watch-touch flex basis-full justify-end">
          <StopButton onStop={() => onStop(watch)} label={stopLabel}>{t('chat.prWatch.actions.stop')}</StopButton>
        </div>
      ) : null}
    </div>
  );
};

export const PullRequestWatchStrip = memo(({ sessionId }: { sessionId: string | null }) => {
  const { t } = useI18n();
  const urls = useRepositoryUrlMatcher();
  const watches = usePrWatchStore(React.useCallback((state) => (sessionId ? state.bySession.get(sessionId) : undefined) ?? NO_WATCHES, [sessionId]));
  const [expanded, setExpanded] = React.useState(false);
  const listId = React.useId();
  const activity = useSessionActivity();

  if (!sessionId || watches.length === 0) return null;

  const stop = (url?: string) => {
    void stopPrWatch(sessionId, url).catch((error) => {
      console.warn('[pr-watch] failed to stop watching', error);
      toast.error(t('chat.prWatch.toast.stopFailed'));
    });
  };
  const stopOne = (watch: PrWatch) => stop(watch.url);
  const terms = watches.map((watch) => changeRequestTermOfUrl(watch.url, urls));
  const countTerm = terms.every((term) => term === terms[0]) ? terms[0] : 'change';
  const row = (watch: PrWatch) => <WatchRow key={watch.url} watch={watch} urls={urls} onStop={stopOne} />;
  if (activity) return (
    <ActivityItem kind="watch" icon="git-pull-request" color="var(--status-info)" grouped={watches.length > 1}
      groupAction={<Button type="button" variant="ghost" size="sm" onClick={() => stop()}>{t('chat.prWatch.actions.stopAll')}</Button>}
      label={watches.length === 1 ? t(changeRequestCopy('chat.prWatch.title', countTerm), { number: watches[0].number })
        : t(changeRequestCopy('chat.prWatch.count', countTerm), { count: watches.length })}>
      {watches.map((watch) => <CardWatchRow key={watch.url} watch={watch} urls={urls} onStop={stopOne} />)}
    </ActivityItem>
  );

  if (watches.length === 1) {
    return <div role="status" className="border-b border-edge">{row(watches[0])}</div>;
  }

  return (
    <div role="status" className="border-b border-edge">
      <div className="flex oc-composer-row items-center gap-2 ps-3 pe-1.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((value) => !value)}
              onMouseDown={(event) => event.preventDefault()}
              aria-expanded={expanded}
              aria-controls={expanded ? listId : undefined}
              className="min-w-0 flex-1 shrink justify-start gap-2 px-0 typography-meta font-normal normal-case has-[>svg]:px-0"
            >
              <Icon name="git-pull-request" className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-start">
                {t(changeRequestCopy('chat.prWatch.count', countTerm), { count: watches.length })}
              </span>
              <Icon name={expanded ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t(expanded ? 'contextTooltips.chat.prWatchesHide' : 'contextTooltips.chat.prWatchesShow')}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => stop()}
              onMouseDown={(event) => event.preventDefault()}
              className={STOP_BUTTON_CLASS}
            >
              {t('chat.prWatch.actions.stopAll')}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{t('contextTooltips.chat.prWatchStopAll')}</TooltipContent>
        </Tooltip>
      </div>
      {expanded ? <div id={listId}>{watches.map(row)}</div> : null}
    </div>
  );
});

PullRequestWatchStrip.displayName = 'PullRequestWatchStrip';
