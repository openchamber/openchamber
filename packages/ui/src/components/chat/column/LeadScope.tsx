import React from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ResizableSidebarColumn } from '@/components/ui/ResizableSidebarColumn';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useElementSize } from '@/hooks/useElementSize';
import { useLeadBoard } from '@/hooks/useLeadBoard';
import { useSquadQueue } from '@/hooks/usePoolDetails';
import { useWidthAtLeast } from '@/hooks/useWidthAtLeast';
import { waitingSessionIds } from '@/hooks/useNeedsYou';
import { LeadPageValues, useLeadPages, usePageValue } from '@/hooks/useLeadPages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import { LeadBoard, LeadTotal, type BoardNeeds } from './LeadBoard';
import { LeadBrief } from './LeadBrief';
import type { SquadPage } from './LeadPool';
import { LeadResults } from './LeadResults';
import { openLeadLink } from './openLeadSession';
import { LeadSidebar } from './LeadSidebar';
import { useLeadDate } from './useLeadDate';
import { leadPresentation } from './leadPresentation';
import type { OverviewState } from './useOverview';

type Selection = 'overview' | 'brief' | SquadPage;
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

export function LeadScope(props: React.ComponentProps<typeof LeadPages>) {
  return <LeadPages key={JSON.stringify([props.directory, props.sessionId])} {...props} />;
}

function LeadPages({ overview, sessionId, directory, onNavigate, needs, digestAt, sent, needsYou, suggestions, send, news, summaryTab }: {
  directory: string; sessionId: string; onNavigate?: () => void;
  summaryTab: boolean;
  overview: OverviewState; news: { text: string; at: number }[];
  needs: BoardNeeds; digestAt?: number; sent: number;
  needsYou: React.ReactNode; suggestions: React.ReactNode; send: React.ReactNode;
}) {
  const { t } = useI18n();
  const date = useLeadDate();
  const overviewTitle = t(summaryTab ? 'chat.questionCard.summaryTab' : 'overview.title');
  const [measure, roomy] = useWidthAtLeast<HTMLDivElement>(680, 640);
  const mobile = useUIStore((state) => state.isMobile);
  const wide = roomy && !mobile;
  const [width, setWidth] = React.useState(SIDEBAR_PX);
  const { current, visit, replace, select, back, scroll } = useLeadPages<Selection>('overview', overviewTitle);
  const { selection } = current;
  const { data } = overview;
  const pools = data?.pools ?? NO_SQUADS;
  const brief = selection === 'brief';
  const overall = selection === 'overview';
  const squads = brief || overall ? undefined : selection;
  const entry = squads?.entry;
  const queue = useSquadQueue({ sessionId, directory, poolId: entry?.poolId, selectedKey: entry?.key,
    revision: pools.find(({ poolId }) => poolId === entry?.poolId)?.revision });
  const available = !isVSCodeRuntime();
  const waiting = React.useMemo(() => waitingSessionIds(sessionId, needs), [sessionId, needs]);
  const board = useLeadBoard({ sessionId, directory, digestAt, sent, waiting, active: available && overall });
  const scopeKey = brief ? 'brief' : 'overview';
  const presentation = leadPresentation(data, news);
  const intro = presentation.summary || presentation.fallback;
  const refreshing = overview.busy === 'refresh' || (data?.refresh.running && !overview.failed);
  const summary = intro ? <section data-lead-intro="" className="space-y-1.5 px-2">
    <h3 className="flex items-center gap-2 typography-meta font-medium text-[var(--oc-text-intermediate)]">
      {t(presentation.summary ? 'chat.questionCard.summaryTab' : 'gitView.stashes.latestLabel')}
      {refreshing ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
      {presentation.at ? <time className="ms-auto shrink-0 typography-micro font-normal tabular-nums text-muted-foreground" dateTime={new Date(presentation.at).toISOString()}>
        {date(presentation.at)}
      </time> : null}
    </h3>
    <Clamped><SimpleMarkdownRenderer content={intro} className="typography-meta text-foreground [&_p]:my-0 [&_p]:leading-relaxed" enableFileReferences={false} /></Clamped>
  </section> : null;
  const shown = overall && board.failed ? { ...overview, failed: false, data: data && { ...data, stale: false } } : overview;
  return (
    <div ref={measure} onClickCapture={(event) => openLeadLink(event, onNavigate)} className="flex min-h-0 min-w-0 flex-1">
      {wide ? <ResizableSidebarColumn width={width} onWidthChange={setWidth} clamp={clampSidebar} defaultWidth={SIDEBAR_PX}
        minWidth={200} minContentWidth={400} label={t('walkthrough.toc.resize')}
        className="shadow-[inset_-0.5px_0_0_0_var(--oc-edge-strong)] rtl:shadow-[inset_0.5px_0_0_0_var(--oc-edge-strong)]">
        <LeadSidebar title={overviewTitle} page={selection} pools={pools} queue={queue} brief={available} select={select} />
      </ResizableSidebarColumn> : null}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!overall && !wide ? <div className="shrink-0 px-2 pt-1">
        <Button size="sm" variant="ghost" data-squad-back={squads ? '' : undefined} className="max-w-full pointer-coarse:min-h-9" onClick={back}>
          <Icon name="arrow-left" className="size-4 shrink-0" /><bdi className="truncate">{current.back}</bdi>
        </Button>
      </div> : null}
      <ScrollableOverlay ref={scroll} key={squads ? `pool:${squads.entry.poolId}` : `${scopeKey}:${current.key}`} outerClassName="min-h-0 flex-1" className="px-3 py-3 [overflow-wrap:anywhere]" disableHorizontal>
        <LeadPageValues.Provider value={current.values}>
          <div data-lead-page="" className="@container mx-auto max-w-3xl space-y-4">
            {overall ? <LeadBoard state={board} needs={needs} needsYou={needsYou} summary={summary} squads={pools} sessionId={sessionId} directory={directory} onNavigate={onNavigate}
              openSquad={(poolId) => visit({ squads: true, entry: { poolId, view: 'tasks' } }, overviewTitle)}
              openTask={({ poolId, key }) => visit({ squads: true, entry: { poolId, view: 'tasks', key } }, overviewTitle)} /> : null}
            {overall ? suggestions : null}
            {brief ? <LeadBrief key={sessionId} sessionId={sessionId} directory={directory} /> : null}
            {!brief ? <LeadResults sessionId={sessionId} directory={directory} overview={shown}
              presentation={presentation} onNavigate={onNavigate} squads={squads} queue={queue} replaceSquads={replace}
              showSquads={(page, from) => visit(page, from || overviewTitle)}>
              {overall && available && !wide ? <PageLink icon="file-text" title={t('lead.brief')} data-lead-brief="" onClick={() => select('brief')} /> : null}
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
