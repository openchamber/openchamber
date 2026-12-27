import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { MobileOverlayPanel } from '@/components/ui/MobileOverlayPanel';
import { PICKER_SECTION_HEADER_CLASS } from '@/components/ui/MobileSheetList';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { ExtensionWait } from '@/sync/extension-waits';
import { MediaRow, ShellRow } from './BackgroundShellsStrip';
import { useSessionTreeImages, useSessionTreeShells, useShellList } from './useBackgroundJobs';
import { useSessionWaits, useStopWaits } from './useSessionWaits';
import { timerMinutesLeft, waitOrigin, waitSubject } from './waitPresentation';

const isWaking = (wait: ExtensionWait) => wait.status === 'waking';

const useWaitsLabel = (waits: readonly ExtensionWait[]): string => {
  const { t } = useI18n();
  if (waits.length === 0) return '';
  const label = `${t('sessions.sidebar.session.status.waitingOnExtension')}: ${waits.length}`;
  return waits.some(isWaking) ? `${label}, ${t('chat.extensionWait.status.waking')}` : label;
};

const Count: React.FC<{ icon: React.ComponentProps<typeof Icon>['name']; count: number; numberClassName: string; active?: boolean }> = ({ icon, count, numberClassName, active = false }) => (
  <span aria-hidden="true" className={cn('flex items-center gap-1', active && 'text-status-info')}>
    <Icon name={icon} className="size-[15px] shrink-0" />
    <span className={numberClassName}>{count}</span>
  </span>
);

export const BackgroundWorkCounts: React.FC<{
  sessionId: string | null;
  onOpen: () => void;
  besideDraft: boolean;
}> = ({ sessionId, onOpen, besideDraft }) => {
  const { t } = useI18n();
  const waits = useSessionWaits(sessionId);
  const shells = useSessionTreeShells(sessionId ?? '');
  const media = useSessionTreeImages(sessionId ?? '');
  const waitsLabel = useWaitsLabel(waits);
  const jobs = shells.length + media.length;
  if (waits.length + jobs === 0) return null;

  const label = [
    waitsLabel,
    jobs > 0 ? t(media.length === 0 ? 'chat.backgroundShells.count' : 'chat.backgroundWork.count', { count: jobs }) : null,
  ].filter(Boolean).join(', ');
  const jobIcon = shells.length > 0 ? 'terminal-box' : media.some((job) => job.kind === 'video') ? 'file-video' : 'image';
  const both = waits.length > 0 && jobs > 0;
  const tight = both && besideDraft;
  const numberClassName = cn(
    tight && 'in-data-[mobile-composer-pill]:hidden',
    both ? '@max-[5.5rem]/background-work:hidden @max-[19rem]/composer-row:hidden' : '@max-[3.5rem]/background-work:hidden',
  );

  return (
    <button
      type="button"
      data-background-work=""
      aria-haspopup="dialog"
      aria-label={label}
      onClick={onOpen}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDownCapture={(event) => {
        if (event.pointerType === 'touch') event.preventDefault();
      }}
      className={cn(
        'flex h-9 min-w-9 shrink-0 items-center justify-center rounded-lg px-1.5 typography-meta tabular-nums text-[var(--oc-text-intermediate)] touch-manipulation transition-colors hover:text-foreground focus-visible:text-foreground active:text-foreground',
        both && 'gap-2.5 @max-[5.5rem]/background-work:gap-1.5 @max-[5.5rem]/background-work:px-0.5 @max-[19rem]/composer-row:gap-1.5 @max-[19rem]/composer-row:px-0.5',
        tight && 'in-data-[mobile-composer-pill]:gap-1.5 in-data-[mobile-composer-pill]:px-0.5',
        both ? '@max-[44px]/background-work:hidden' : '@max-[36px]/background-work:hidden',
      )}
    >
      {waits.length > 0 ? <Count icon="timer" count={waits.length} numberClassName={numberClassName} active={waits.some(isWaking)} /> : null}
      {jobs > 0 ? <Count icon={jobIcon} count={jobs} numberClassName={numberClassName} /> : null}
    </button>
  );
};

const Group: React.FC<{ title: string; action?: React.ReactNode; children: React.ReactNode }> = ({ title, action, children }) => (
  <div role="group" aria-label={title} className="pt-2 first:pt-0">
    <div className={cn(PICKER_SECTION_HEADER_CLASS, 'min-h-9 justify-between py-0 pe-1.5')}>
      <span className="min-w-0 truncate">{title}</span>
      {action}
    </div>
    {children}
  </div>
);

const WaitRow: React.FC<{ wait: ExtensionWait; now: number; onStop: () => void }> = ({ wait, now, onStop }) => {
  const { t } = useI18n();
  const waking = isWaking(wait);
  const subject = waitSubject(wait, t);
  const minutesLeft = waking ? undefined : timerMinutesLeft(wait, now);
  const details = [
    waitOrigin(wait),
    minutesLeft === undefined ? undefined : t('chat.waits.remaining', { minutes: minutesLeft }),
    waking ? t('chat.extensionWait.status.waking') : undefined,
  ].filter(Boolean).join(' · ');
  return (
    <div className="flex min-h-11 items-center gap-2 ps-2 pe-1.5">
      <Icon name="timer" className={cn('size-3.5 shrink-0', waking ? 'text-status-info' : 'text-muted-foreground')} aria-hidden="true" />
      <span dir="auto" className="line-clamp-2 min-w-0 flex-1 oc-ui-start-align break-words typography-meta text-foreground">
        {subject}
        {details ? <span className="text-muted-foreground"> · {details}</span> : null}
      </span>
      <Button type="button" variant="ghost" size="sm" className="shrink-0 typography-meta" onClick={onStop} aria-label={t('chat.backgroundShells.stopAria', { command: subject })}>
        {t('chat.backgroundShells.stop')}
      </Button>
    </div>
  );
};

export const BackgroundWorkSheet: React.FC<{
  sessionId: string;
  directory: string | undefined;
  openings: number;
}> = ({ sessionId, directory, openings }) => {
  const { t } = useI18n();
  const waits = useSessionWaits(sessionId);
  const waitsLabel = useWaitsLabel(waits);
  const stopWaits = useStopWaits(sessionId);
  const { shells, stoppingAll, stopAll, rowProps } = useShellList(sessionId, directory);
  const media = useSessionTreeImages(sessionId);
  const [closedOpening, setClosedOpening] = React.useState(openings);
  const empty = waits.length + shells.length + media.length === 0;
  const open = openings !== closedOpening && !empty;
  if (openings !== closedOpening && empty) setClosedOpening(openings);
  const now = useMinuteTickerNow(open && waits.some((wait) => wait.source === 'timer'));

  return (
    <>
      <span role="status" className="sr-only">{waitsLabel}</span>
      {open ? (
        <MobileOverlayPanel open title={t('chat.backgroundWork.aria')} onClose={() => setClosedOpening(openings)}>
          {waits.length > 0 ? (
            <Group
              title={t('sessions.sidebar.session.status.waitingOnExtension')}
              action={waits.length > 1 ? (
                <Button type="button" variant="ghost" size="sm" className="shrink-0 typography-meta" onClick={() => stopWaits()}>
                  {t('chat.extensionWait.actions.stopAll')}
                </Button>
              ) : null}
            >
              {waits.map((wait) => <WaitRow key={wait.waitId} wait={wait} now={now} onStop={() => stopWaits(wait.waitId)} />)}
            </Group>
          ) : null}
          {shells.length > 0 ? (
            <Group
              title={t('chat.backgroundShells.aria')}
              action={shells.length > 1 ? (
                <Button type="button" variant="destructive" size="sm" className="shrink-0 typography-meta" disabled={stoppingAll} aria-busy={stoppingAll} onClick={stopAll}>
                  <ButtonFeedback state={stoppingAll ? 'pending' : null}>{t('chat.backgroundShells.stopAll')}</ButtonFeedback>
                </Button>
              ) : null}
            >
              {shells.map((shell) => <ShellRow key={shell.id} {...rowProps(shell)} inSheet />)}
            </Group>
          ) : null}
          {media.length > 0 ? (
            <Group title={t('chat.video.media')}>
              <div className="@container/jobs">
                {media.map((job) => <MediaRow key={job.id} job={job} directory={directory} fromSubagent={job.sessionID !== sessionId} inSheet />)}
              </div>
            </Group>
          ) : null}
        </MobileOverlayPanel>
      ) : null}
    </>
  );
};
