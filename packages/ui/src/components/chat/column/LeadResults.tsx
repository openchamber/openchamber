import React from 'react';
import { Popover } from '@base-ui/react/popover';
import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { Spinner } from '@/components/ui/spinner';
import { Switch } from '@/components/ui/switch';
import type { SquadQueue } from '@/hooks/usePoolDetails';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { openSessionLink } from '@/lib/router/openSessionFromRoute';
import type { OverviewState } from './useOverview';
import type { leadPresentation } from './leadPresentation';
import { LeadSources } from './LeadSources';
import { LeadPool, type SquadPage } from './LeadPool';
import { openLeadSession } from './openLeadSession';
import { LeadSection } from './LeadSection';
import { useLeadDate } from './useLeadDate';

export function LeadSettings({ overview }: { overview: OverviewState }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const hint = React.useId();
  const { data, busy, failed, reload, run, settingsOpen, setSettingsOpen } = overview;
  const label = t('sessions.sidebar.footer.actions.settings');
  return (
    <Popover.Root open={settingsOpen} onOpenChange={setSettingsOpen}>
      <ButtonTooltip label={label} side="bottom" className="shrink-0">
        <Popover.Trigger render={<Button type="button" size="sm" variant="ghost" aria-label={label} data-lead-settings="" className="oc-quiet-icon shrink-0" />}>
          <Icon name="settings-3" className="size-4" />
        </Popover.Trigger>
      </ButtonTooltip>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="end" sideOffset={6} collisionPadding={8} className="z-[120]">
          <Popover.Popup aria-label={label} className={cn(dropdownMenuPopupClass, 'w-72 max-w-[calc(100vw-1rem)] overflow-y-auto p-3 typography-meta')}>
            {data ? <>
              <label className="flex min-h-9 items-center justify-between gap-3 typography-ui-label">
                {t('lead.review')}
                <Switch checked={data.strategy.enabled} disabled={busy === 'strategy'} loading={busy === 'strategy'}
                  aria-describedby={hint} onCheckedChange={(enabled) => void run({ enabled })} />
              </label>
              <p id={hint} className="text-muted-foreground">{t('lead.reviewHint')}</p>
              {data.strategy.running ? <Spinner className="size-3.5" /> : data.strategy.lastReviewAt ? (
                <p className="mt-1 text-muted-foreground">{date(data.strategy.lastReviewAt)}</p>
              ) : null}
            </> : failed ? null : <Spinner className="size-3.5" />}
            {failed || data?.strategy.error ? <div role="status" className="flex items-center gap-2 text-muted-foreground">
              {t('lead.stale')}
              {failed ? <Button size="xs" variant="outline" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button> : null}
            </div> : null}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

export function LeadResults(props: { overview: OverviewState; sessionId: string; directory: string; presentation: ReturnType<typeof leadPresentation>; onNavigate?: () => void; children: React.ReactNode; squads?: SquadPage; queue: SquadQueue; replaceSquads: (page: SquadPage) => void; showSquads: (page: SquadPage, from?: string) => void }) {
  const { t } = useI18n();
  const date = useLeadDate();
  const { data, busy, failed, reload, run } = props.overview;
  const status = (state: string) => {
    switch (state) {
      case 'completed':
      case 'done': return t('chat.leadDigest.track.done');
      case 'running': return t('chat.leadDigest.track.working');
      case 'paused': return t('chat.goal.status.paused');
      case 'waiting': return t('chat.leadDigest.track.waiting');
      case 'needs-decision': return t('chat.leadDigest.track.needsLead');
      case 'error':
      case 'failed': return t('chat.leadDigest.track.failed');
      case 'stopped': return t('multirun.overview.status.stopped');
      case 'stopping': return t('lead.poolStopping');
      case 'queued': return t('chat.workflow.agent.queued');
      case 'blocked': return t('chat.goal.status.blocked');
      case 'cancelled': return t('chat.statusRow.todo.status.cancelled');
      default: return state;
    }
  };
  const open = (sessionId: string, messageId?: string, machineId?: string | null) => {
    if (sessionId === props.sessionId) {
      props.onNavigate?.();
      void openSessionLink(sessionId, messageId ?? null);
      return;
    }
    void openLeadSession(sessionId, machineId, props.onNavigate);
  };
  const { updates } = props.presentation;
  const before = data?.nextBefore;
  const stale = failed || data?.stale;
  return (
    <div className="space-y-4 typography-meta text-foreground" data-lead-results="">
      {stale ? <div role="status" className="flex flex-wrap items-center gap-2 text-muted-foreground">
        {t('lead.stale')}
        {failed || data?.stale ? <Button variant="outline" size="xs" onClick={reload}>{t('contextPanel.preview.actions.retry')}</Button> : null}
      </div> : null}
      {!data && busy ? <Spinner className="size-3.5" /> : null}
      {data && props.squads ? <LeadPool pools={data.pools} page={props.squads} queue={props.queue} replace={props.replaceSquads} navigate={props.showSquads} sessionId={props.sessionId} directory={props.directory}
        status={status} open={open} /> : null}
      {!props.squads ? <div>
        {props.children}
        {data?.decisions.length ? <LeadSection kind="decisions" count={data.decisions.length} more={!!before}>
          {() => <>
          <div className="pt-1">
            {data.decisions.map((item, index) => <article key={item.id} className="relative flex flex-col items-start gap-1 ps-8 pe-2 pb-4 last:pb-1">
              {index + 1 < data.decisions.length ? <span aria-hidden="true" className="absolute start-4 top-2.5 -bottom-2.5 w-px bg-[var(--interactive-border)]" /> : null}
              <span aria-hidden="true" className="absolute start-[0.84375rem] top-[0.4375rem] size-1.5 rounded-full bg-muted-foreground" />
              <h4 dir="auto" className="font-semibold oc-ui-start-align">{item.topic}</h4>
              <div className="typography-micro text-muted-foreground">
                {t(item.authority === 'user' ? 'review.card.you' : 'sessions.sidebar.session.leadMark')} · {date(item.at)}
                {item.supersededBy ? ` · ${t('lead.replaced')}` : null}
              </div>
              <p dir="auto" className="oc-ui-start-align">{item.decision}</p>
              {item.reason ? <p dir="auto" className="oc-ui-start-align text-muted-foreground">{item.reason}</p> : null}
              {item.note && item.note !== item.decision ? <p dir="auto" className="oc-ui-start-align">{item.note}</p> : null}
              {item.messageId ? <Button size="xs" variant="link" onClick={() => open(props.sessionId, item.messageId)}>{t('subagents.panel.openSession')}</Button> : null}
            </article>)}
          </div>
          {before ? <Button variant="outline" size="sm" disabled={!!busy} aria-busy={busy === 'older'} onClick={() => void run({ before })}>
            <ButtonFeedback state={busy === 'older' ? 'pending' : null}>{t('inlineComment.actions.showMore')}</ButtonFeedback>
          </Button> : null}
          </>}
        </LeadSection> : null}
        {data ? <LeadSources data={data} evidence={data.evidence} updates={updates} date={date} status={status} open={open} /> : null}
      </div> : null}
    </div>
  );
}
