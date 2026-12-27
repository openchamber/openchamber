import React from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { Button } from '@/components/ui/button';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Spinner } from '@/components/ui/spinner';
import { useElementSize } from '@/hooks/useElementSize';
import { useLeadBoard } from '@/hooks/useLeadBoard';
import { waitingSessionIds } from '@/hooks/useNeedsYou';
import { LeadPageValues, useLeadPages, usePageValue } from '@/hooks/useLeadPages';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { LeadBoard, type BoardNeeds } from './LeadBoard';
import { LeadBrief } from './LeadBrief';
import { LeadFooter } from './LeadFooter';
import type { SquadPage } from './LeadPool';
import { LeadResults } from './LeadResults';
import { LeadSection } from './LeadSection';
import { useLeadDate } from './useLeadDate';
import { directionLabel, leadPresentation } from './leadPresentation';
import { useDirection, type DirectionPreview, type OverviewState } from './useOverview';

type Selection = 'overview' | 'brief' | { id: string } | SquadPage;
const PAGE_ROWS = 20;
const CLAMP_PX = 104;

function Directions({ directions, select, intro }: { directions: DirectionPreview[]; select: (next: Selection) => void; intro: string }) {
  const { t } = useI18n();
  const [limit, setLimit] = usePageValue('directions:limit', PAGE_ROWS);
  const rows = [...directions].sort((left, right) => Number(left.state === 'closed') - Number(right.state === 'closed'));
  return <>
    {rows.slice(0, limit).map((item) => {
      const label = directionLabel(item);
      const line = item.line.trim();
      const closed = item.state === 'closed';
      return <button type="button" key={item.id} data-lead-direction={item.id} onClick={() => select({ id: item.id })}
        className="flex min-h-8 w-full min-w-0 items-start gap-2 rounded-md px-2 py-1.5 text-start typography-meta text-foreground/80 transition-colors hover:bg-interactive-hover hover:text-foreground pointer-coarse:min-h-11">
        <Icon name={closed ? 'checkbox-circle' : 'record-circle'} aria-hidden="true" className={cn('mt-0.5 size-4 shrink-0', closed ? 'text-status-success' : 'text-status-info')} />
        <span className="min-w-0 flex-1">
          <bdi className="line-clamp-2 oc-ui-start-align" title={label}>{label}</bdi>
          {line && line !== label && line !== intro ? <bdi className="line-clamp-2 oc-ui-start-align text-muted-foreground">{line}</bdi> : null}
        </span>
        <Icon name="arrow-right-s" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      </button>;
    })}
    {rows.length > limit ? <Button variant="ghost" size="sm" className="ms-6 pointer-coarse:min-h-9" onClick={() => setLimit(limit + PAGE_ROWS)}>{t('inlineComment.actions.showMore')}</Button> : null}
  </>;
}

function PageLink({ icon, title, count, onClick, ...rest }: { icon: IconName; title: string; count?: number; onClick: () => void; 'data-lead-brief'?: string; 'data-lead-squads'?: string }) {
  const { locale } = useI18n();
  return <button type="button" {...rest} onClick={onClick}
    className="group/lead-link flex min-h-[2.55rem] w-full items-center gap-2 rounded-md px-2 text-start typography-meta text-[var(--oc-text-intermediate)] transition-colors hover:text-foreground focus-visible:text-foreground pointer-coarse:min-h-11">
    <Icon name={icon} className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
    <span className="font-medium">{title}</span>
    {count ? <bdi className="oc-tile-inset rounded-full px-1.5 py-0.5 typography-micro tabular-nums text-muted-foreground">{count.toLocaleString(locale)}</bdi> : null}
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
  const { current, visit, select, back, scroll } = useLeadPages<Selection>('overview', overviewTitle);
  const { selection } = current;
  const { data } = overview;
  const directions = data?.directions ?? [];
  const pools = data?.pools ?? [];
  const section = selection === 'overview' || selection === 'brief' ? undefined : selection;
  const squads = section && 'squads' in section ? section : undefined;
  const direction = section && 'id' in section ? directions.find((item) => item.id === section.id) : undefined;
  const { detail, failed } = useDirection(sessionId, directory, direction?.id, data);
  const brief = selection === 'brief';
  const overall = !direction && !brief && !squads;
  const available = !isVSCodeRuntime();
  const waiting = React.useMemo(() => waitingSessionIds(sessionId, needs), [sessionId, needs]);
  const board = useLeadBoard({ sessionId, directory, digestAt, sent, waiting, active: available && overall });
  const scopeKey = squads ? 'squads' : direction ? `direction:${direction.id}` : brief ? 'brief' : 'overview';
  const presentation = leadPresentation(data, news);
  const intro = presentation.summary || presentation.fallback;
  const refreshing = overview.busy === 'refresh' || (data?.refresh.running && !overview.failed);
  const summary = intro ? <section data-lead-intro="" className="space-y-1.5 px-2">
    <h3 className="flex items-center gap-2 typography-meta font-medium text-[var(--oc-text-intermediate)]">
      {t(presentation.summary ? 'chat.questionCard.summaryTab' : presentation.at ? 'gitView.stashes.latestLabel' : 'lead.results')}
      {refreshing ? <Spinner className="size-3.5 text-muted-foreground" /> : null}
      {presentation.at ? <time className="ms-auto shrink-0 typography-micro font-normal tabular-nums text-muted-foreground" dateTime={new Date(presentation.at).toISOString()}>
        {date(presentation.at)}
      </time> : null}
    </h3>
    <Clamped><SimpleMarkdownRenderer content={intro} className="typography-meta text-foreground [&_p]:my-0 [&_p]:leading-relaxed" enableFileReferences={false} /></Clamped>
  </section> : null;
  const shown = direction && failed ? { ...overview, failed: true, data: detail ? data : undefined }
    : overall && board.failed ? { ...overview, failed: false, data: data && { ...data, stale: false } } : overview;
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {!overall ? <div className="shrink-0 px-2 pt-1">
        <Button size="sm" variant="ghost" data-squad-back={squads ? '' : undefined} className="max-w-full pointer-coarse:min-h-9" onClick={back}>
          <Icon name="arrow-left" className="size-4 shrink-0" /><bdi className="truncate">{current.back}</bdi>
        </Button>
      </div> : null}
      <ScrollableOverlay ref={scroll} key={squads?.entry ? `pool:${squads.entry.poolId}` : `${scopeKey}:${current.key}`} outerClassName="min-h-0 flex-1" className="px-3 py-3 [overflow-wrap:anywhere]" disableHorizontal>
        <LeadPageValues.Provider value={current.values}>
          <div data-lead-page="" className={cn('@container space-y-4', !squads?.entry && 'mx-auto max-w-3xl')}>
            {overall ? <LeadBoard state={board} needs={needs} needsYou={needsYou} summary={summary} sessionId={sessionId} directory={directory} onNavigate={onNavigate}
              openTask={({ poolId, key }) => visit({ squads: true, entry: { poolId, view: 'tasks', key } }, overviewTitle)} /> : null}
            {overall ? suggestions : null}
            {brief ? <LeadBrief key={sessionId} sessionId={sessionId} directory={directory} /> : null}
            {direction && !detail && !failed ? <Spinner className="size-4" /> : null}
            {!brief && (!direction || detail || failed) ? <LeadResults sessionId={sessionId} directory={directory} overview={shown}
              direction={detail} presentation={presentation} onNavigate={onNavigate} squads={squads}
              showSquads={(page, from) => visit(page, from || (direction ? directionLabel(direction) : overviewTitle))}>
              {overall ? <>
                {pools.length ? <PageLink icon="group" title={t('lead.squad.title')} count={pools.length} data-lead-squads="" onClick={() => select({ squads: true })} /> : null}
                {available ? <PageLink icon="file-text" title={t('lead.brief')} data-lead-brief="" onClick={() => select('brief')} /> : null}
                {directions.length ? <LeadSection kind="directions" count={directions.length}>{() => <Directions directions={directions} select={select} intro={intro} />}</LeadSection> : null}
              </> : null}
            </LeadResults> : null}
          </div>
        </LeadPageValues.Provider>
      </ScrollableOverlay>
      {overall ? send : null}
      {direction?.stats ? <LeadFooter key={`footer:${scopeKey}`} stats={direction.stats} /> : null}
    </div>
  );
}
