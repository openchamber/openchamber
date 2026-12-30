import React, { memo } from 'react';

import { Icon } from '@/components/icon/Icon';
import { ActivityItem } from './composer/ui/SessionActivity';
import { useSessionActivity } from './composer/ui/activityDisclosure';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import { useExtensionWaitsStore, type ExtensionWait } from '@/sync/extension-waits';
import { stopExtensionWaits } from '@/sync/extension-waits-sync';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { textAroundWaitSubject, timerMinutesLeft, waitOrigin, waitSubject } from './waitPresentation';

const NO_WAITS: readonly ExtensionWait[] = [];

const STOP_BUTTON_CLASS = 'typography-meta shrink-0';

const isRunningTimer = (wait: ExtensionWait | undefined) => wait?.source === 'timer' && wait.status === 'waiting';

const WaitText = ({ wait, now, more = 0 }: { wait: ExtensionWait; now: number; more?: number }) => {
  const { t } = useI18n();
  const inCard = useSessionActivity();
  const subject = waitSubject(wait, t);
  const { before, after } = textAroundWaitSubject(t);
  const quiet = inCard ? 'sr-only' : undefined;
  const origin = waitOrigin(wait);
  const minutesLeft = wait.status === 'waiting' ? timerMinutesLeft(wait, now) : undefined;
  return (
    <span className="min-w-0 flex-1 truncate text-start typography-meta text-foreground" title={[subject, origin].filter(Boolean).join(' · ')}>
      <span className={quiet}>{before}</span><bdi>{subject}</bdi><span className={quiet}>{after}</span>
      {origin ? <span className="text-muted-foreground"> · {origin}</span> : null}
      {minutesLeft !== undefined ? <span className="text-muted-foreground"> · {t('chat.waits.remaining', { minutes: minutesLeft })}</span> : null}
      {wait.status === 'waking' ? <span className="text-muted-foreground"> · {t('chat.extensionWait.status.waking')}</span> : null}
      {more > 0 ? <span className="text-muted-foreground"> · +{more}</span> : null}
    </span>
  );
};

export const ExtensionWaitStrip = memo(({ sessionId }: { sessionId: string | null }) => {
  const { t } = useI18n();
  const waits = useExtensionWaitsStore(React.useCallback((state) => (sessionId ? state.bySession.get(sessionId) ?? NO_WAITS : NO_WAITS), [sessionId]));
  const [openFor, setOpenFor] = React.useState<string | null>(null);
  const [heldList, setHeldList] = React.useState<readonly ExtensionWait[] | null>(null);
  const listId = React.useId();
  const shown = waits.find((wait) => wait.status === 'waking') ?? waits[0];
  const others = waits.filter((wait) => wait !== shown);
  const activity = useSessionActivity();
  const expanded = sessionId !== null && (activity || openFor === sessionId) && others.length > 0;
  if (openFor !== null && !expanded) setOpenFor(null);
  const arrived = heldList === null ? NO_WAITS : waits.filter((wait) => !heldList.some((held) => held.waitId === wait.waitId)).reverse();
  if (heldList !== null && !expanded) setHeldList(null);
  else if (heldList !== null && arrived.length > 0) setHeldList([...arrived, ...heldList]);

  const now = useMinuteTickerNow(isRunningTimer(shown) || (expanded && waits.some(isRunningTimer)));

  if (!shown) return null;

  const stop = (waitId?: string) => {
    void stopExtensionWaits(shown.sessionID, waitId).catch((error) => {
      console.warn('[extension-waits] failed to stop waiting', error);
      toast.error(t('chat.extensionWait.toast.stopFailed'));
    });
  };

  const stopButton = (
    <Button key={others.length > 0 ? 'all' : shown.waitId} type="button" variant="ghost" size="sm"
      onClick={() => stop(others.length > 0 ? undefined : shown.waitId)}
      onMouseDown={(event) => event.preventDefault()} className={STOP_BUTTON_CLASS}>
      {t(others.length > 0 ? 'chat.extensionWait.actions.stopAll' : 'chat.extensionWait.actions.stop')}
    </Button>
  );
  return (
    <ActivityItem kind="wait" icon="timer" color="var(--status-info)" groupAction={stopButton}
      title={waits.length > 1 ? t('sessions.sidebar.session.status.waitingOnExtension') : undefined}
      label={shown.status === 'waking' ? t('chat.extensionWait.status.waking') : t('chat.extensionWait.title', { title: waitSubject(shown, t) })}
      count={waits.length}>
    <div role="status" className="border-b border-edge">
      {(!activity || !others.length) && <div className="flex oc-composer-row min-w-0 items-center gap-2 ps-3 pe-1.5">
        {others.length === 0 ? (
          <>
            <Icon name="timer" className="size-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
            <WaitText wait={shown} now={now} />
          </>
        ) : (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setOpenFor(expanded ? null : sessionId)}
            onMouseDown={(event) => event.preventDefault()}
            aria-expanded={expanded}
            aria-controls={expanded ? listId : undefined}
            className="typography-meta min-w-0 flex-1 shrink justify-start gap-2 px-0 font-normal normal-case has-[>svg]:px-0"
          >
            <Icon name="timer" className="size-3.5 shrink-0" aria-hidden="true" />
            <WaitText wait={shown} now={now} more={others.length} />
            <Icon name={expanded ? 'arrow-up-s' : 'arrow-down-s'} className="size-4 shrink-0" aria-hidden="true" />
          </Button>
        )}
        {stopButton}
      </div>}
      {expanded ? (
        <div
          id={listId}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') setHeldList(waits);
          }}
          onPointerLeave={(event) => {
            if (event.pointerType !== 'touch') setHeldList(null);
          }}
        >
          {(heldList === null ? waits : [...arrived, ...heldList]).map(({ waitId }) => {
            const wait = waits.find((entry) => entry.waitId === waitId);
            if (!wait) return <div key={waitId} aria-hidden="true" className="oc-composer-row" />;
            return (
              <div key={waitId} className="flex oc-composer-row min-w-0 items-center gap-2 ps-3 pe-1.5">
                <Icon name="timer" className="size-3.5 flex-shrink-0 text-muted-foreground" aria-hidden="true" />
                <WaitText wait={wait} now={now} />
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => stop(waitId)}
                  onMouseDown={(event) => event.preventDefault()}
                  className={STOP_BUTTON_CLASS}
                >
                  {t('chat.extensionWait.actions.stop')}
                </Button>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
    </ActivityItem>
  );
});

ExtensionWaitStrip.displayName = 'ExtensionWaitStrip';
