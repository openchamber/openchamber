import React from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ResizableSidebarColumn } from '@/components/ui/ResizableSidebarColumn';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useElementSize } from '@/hooks/useElementSize';
import { useTeamWork } from './useTeamWork';
import { useSquadQueue } from '@/hooks/usePoolDetails';
import { useWidthAtLeast } from '@/hooks/useWidthAtLeast';
import { useLeadNavigation } from '@/hooks/useLeadNavigation';
import { LeadPageValues, useLeadPages, usePageValue } from '@/hooks/useLeadPages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { locationOf } from '@/lib/locations/location';
import { useNodeMark } from '@/lib/locations/nodes-store';
import { useSpaceNameOf } from '@/lib/spaces/space-mark';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { LeadBoard, LeadTotal } from './LeadBoard';
import type { BoardNeeds } from './overviewWork';
import { LeadBrief } from './LeadBrief';
import type { SubagentRow } from '../work-status/useSubagentRows';
import { LeadReview } from './LeadReview';
import { LeadResults } from './LeadResults';
import { openLeadLink } from './openLeadSession';
import { LeadSidebar, type LeadPage } from './LeadSidebar';
import { useLeadDate } from './useLeadDate';
import type { OverviewState } from './useOverview';

const CLAMP_PX = 104;
const SIDEBAR_PX = 244;
const clampSidebar = (value: number) => Math.max(200, Math.min(360, value));
const NO_SQUADS: NonNullable<OverviewState['data']>['pools'] = [];

function PageLink({ icon, title, onClick, ...rest }: { icon: IconName; title: string; onClick: () => void; 'data-lead-brief'?: string }) {
  return <button type="button" {...rest} onClick={onClick}
    className="group/lead-link flex min-h-[2.55rem] w-full items-center gap-2 rounded-md px-2 text-start typography-meta text-[var(--oc-text-intermediate)] transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11">
    <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span className="font-medium">{title}</span>
    <Icon name="arrow-right-s" aria-hidden="true" className="ms-auto size-4 shrink-0 text-muted-foreground transition-colors group-hover/lead-link:text-foreground" />
  </button>;
}

function Clamped({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [open, setOpen] = usePageValue('summary');
  const [content, size] = useElementSize<HTMLDivElement>();
  const long = (size?.height ?? 0) > CLAMP_PX * 1.25;
  const folded = long && !open;
  return <>
    <div className={cn(folded && 'overflow-clip [mask-image:linear-gradient(to_bottom,#000_70%,transparent)]')} style={folded ? { maxHeight: CLAMP_PX } : undefined}>
      <div ref={content}>{children}</div>
    </div>
    {long ? <Button variant="link" size="xs" aria-expanded={!folded} className="h-auto min-h-6 px-0 pointer-coarse:min-h-9" onClick={() => setOpen(open ? 0 : 1)}>
      {t(folded ? 'inlineComment.actions.showMore' : 'inlineComment.actions.showLess')}
    </Button> : null}
  </>;
}

function SummarySettings({ directory }: { directory: string }) {
  const { t } = useI18n();
  const location = locationOf(directory);
  const machine = useNodeMark(location.kind === 'node' ? location.nodeId : null);
  const space = useSpaceNameOf(directory);
  if (location.kind !== 'local') {
    const name = location.kind === 'node' ? machine?.name || location.nodeId : space || location.spaceId;
    return <span className="break-words">{t('chat.leadDigest.summary.remoteSettings', { machine: `\u2068${name}\u2069` })}</span>;
  }
  return <Button variant="link" size="xs" className="h-auto min-h-6 px-0 pointer-coarse:min-h-9"
    onClick={() => useUIStore.getState().openSettingsAt('sessions', 'sessions.small-model')}>
    {t('settings.openchamber.visual.goal.checker.smallModelLink')}
  </Button>;
}

export function LeadScope(props: React.ComponentProps<typeof LeadPages>) {
  return <LeadPages key={JSON.stringify([props.directory, props.sessionId])} {...props} />;
}

function LeadPages({ overview, sessionId, directory, onNavigate, needs, digestAt, sent, needsYou, suggestions, send, summaryTab, subagents }: {
  subagents?: SubagentRow[];
  directory: string; sessionId: string; onNavigate?: () => void;
  summaryTab: boolean;
  overview: OverviewState;
  needs: BoardNeeds; digestAt?: number; sent: number;
  needsYou: ((origins: ReadonlyMap<string, string>) => React.ReactNode) | null; suggestions: React.ReactNode; send: React.ReactNode;
}) {
  const { t } = useI18n();
  const date = useLeadDate();
  const overviewTitle = t(summaryTab ? 'chat.questionCard.summaryTab' : 'overview.title');
  const [measure, roomy] = useWidthAtLeast<HTMLDivElement>(680, 640);
  const mobile = useUIStore((state) => state.isMobile);
  const wide = roomy && !mobile;
  const [width, setWidth] = React.useState(SIDEBAR_PX);
  const { current, visit, replace, select, back, scroll } = useLeadPages<LeadPage>('overview', overviewTitle);
  const { selection } = current;
  const { data } = overview;
  const pools = data?.pools ?? NO_SQUADS;
  const brief = selection === 'brief';
  const overall = selection === 'overview';
  const review = selection === 'review';
  const squads = brief || overall || review ? undefined : selection;
  const entry = squads?.entry;
  const queue = useSquadQueue({ sessionId, directory, poolId: entry?.poolId, selectedKey: entry?.key,
    revision: pools.find(({ poolId }) => poolId === entry?.poolId)?.revision });
  const available = !isVSCodeRuntime();
  const showReview = available && Boolean(data?.strategy.enabled || data?.strategy.lastReviewAt != null);
  const { board, work } = useTeamWork({ sessionId, directory, digestAt, sent, needs, pools, subagents, active: available && overall });
  useLeadNavigation(sessionId, !!data || overview.failed, select);
  const scopeKey = review ? 'review' : brief ? 'brief' : 'overview';
  const intro = data?.summary.trim();
  const refreshing = overview.busy === 'refresh' || (data?.refresh.running && !overview.failed);
  const error = available && data?.refresh.needed && !data.refresh.running && !refreshing ? data.refresh.error : null;
  const reason = error === 'unavailable' ? data?.refresh.reason : null;
  const modelHint = reason === 'not-configured' ? t('chat.leadDigest.summary.noModel')
    : reason === 'no-response' ? t('chat.leadDigest.summary.noResponse') : null;
  const summary = intro || error ? <section data-lead-intro="" className="space-y-1.5 px-2">
    <h3 className="flex items-center gap-2 typography-meta font-medium text-[var(--oc-text-intermediate)]">
      {t('chat.questionCard.summaryTab')}
      {refreshing ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
      {data?.summaryAt ? <time className="ms-auto shrink-0 typography-micro font-normal tabular-nums text-muted-foreground" dateTime={new Date(data.summaryAt).toISOString()}>
        {data.summaryOutdated ? `${t('walkthrough.stop.staleShort')} · ` : null}{date(data.summaryAt)}
      </time> : null}
    </h3>
    {intro ? <Clamped><SimpleMarkdownRenderer content={intro} className="typography-meta text-foreground [&_p]:my-0 [&_p]:leading-relaxed" enableFileReferences={false} /></Clamped> : null}
    {error ? <div role="status" className="typography-meta text-muted-foreground">
      {intro ? t('chat.leadDigest.summary.updateFailed') : modelHint ?? t('chat.leadDigest.summary.failed')}
      {intro && modelHint ? ` ${modelHint}` : null}
      {error === 'unavailable' ? <> <SummarySettings directory={directory} /></> : null}
    </div> : null}
  </section> : null;
  const shown = overall && board.failed ? { ...overview, failed: false, data: data && { ...data, stale: false } } : overview;
  return (
    <div ref={measure} onClickCapture={(event) => openLeadLink(event, onNavigate)} className="flex min-h-0 min-w-0 flex-1">
      {wide ? <ResizableSidebarColumn width={width} onWidthChange={setWidth} clamp={clampSidebar} defaultWidth={SIDEBAR_PX}
        minWidth={200} minContentWidth={400} label={t('walkthrough.toc.resize')}
        className="shadow-[inset_-0.5px_0_0_0_var(--oc-edge-strong)] rtl:shadow-[inset_0.5px_0_0_0_var(--oc-edge-strong)]">
        <LeadSidebar title={overviewTitle} page={selection} work={work} queue={queue} brief={available} review={showReview} select={select} />
      </ResizableSidebarColumn> : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!overall && !wide ? <div className="shrink-0 px-2 pt-1">
        <Button size="sm" variant="ghost" data-squad-back={squads ? '' : undefined} className="max-w-full pointer-coarse:min-h-9" onClick={back}>
          <Icon name="arrow-left" className="size-4 shrink-0" /><bdi className="truncate">{current.back}</bdi>
        </Button>
      </div> : null}
      <ScrollableOverlay ref={scroll} key={squads ? `pool:${squads.entry.poolId}` : `${scopeKey}:${current.key}`} outerClassName="min-h-0 flex-1" className="px-3 py-3 [overflow-wrap:anywhere]" disableHorizontal>
        <LeadPageValues.Provider value={current.values}>
          <div ref={overall ? overview.summaryRef : undefined} data-lead-page="" className="@container mx-auto max-w-3xl space-y-4">
            {overall ? <LeadBoard state={board} needs={needs} needsYou={needsYou?.(work.origins)} summary={summary} work={work} sessionId={sessionId} directory={directory} onNavigate={onNavigate}
              openSquad={(poolId) => visit({ squads: true, entry: { poolId, view: 'tasks' } }, overviewTitle)}
              openTask={({ poolId, key }) => visit({ squads: true, entry: { poolId, view: 'tasks', key } }, overviewTitle)} /> : null}
            {overall ? suggestions : null}
            {brief ? <LeadBrief key={sessionId} sessionId={sessionId} directory={directory} /> : null}
            {review && available && data ? <LeadReview sessionId={sessionId} directory={directory} strategy={data.strategy} onNavigate={onNavigate} /> : null}
            {!brief && !review ? <LeadResults sessionId={sessionId} directory={directory} overview={shown}
              onNavigate={onNavigate} squads={squads} queue={queue} replaceSquads={replace}
              showSquads={(page, from) => visit(page, from || overviewTitle)}>
              {overall && available && !wide ? <PageLink icon="file-text" title={t('lead.brief')} data-lead-brief="" onClick={() => select('brief')} /> : null}
              {overall && showReview && !wide ? <PageLink icon="compass-3" title={t('lead.review')} data-lead-review="" onClick={() => select('review')} /> : null}
            </LeadResults> : null}
            {overall && board.data ? <LeadTotal spend={board.data.spend} /> : null}
          </div>
        </LeadPageValues.Provider>
      </ScrollableOverlay>
      {overall ? send : null}
      </div>
    </div>
  );
}
