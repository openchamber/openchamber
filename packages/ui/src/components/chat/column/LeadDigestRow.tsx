import React from 'react';
import { create } from 'zustand';

import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { toast } from '@/components/ui';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { PauseClock } from '@/components/ui/pause-clock';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { isVSCodeRuntime } from '@/lib/desktop';
import { MobileWorkspaceContext, openMobileWorkspace } from '@/lib/mobileWorkspaceTabs';
import { useLeaveWorkStatus } from '../work-status/leaveWorkStatus';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { shownContextModes } from '@/lib/workspace/zones';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { normalizeContextPanelDirectoryKey, useUIStore } from '@/stores/useUIStore';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { PanelViewHeader } from '@/components/layout/PanelViewHeader';
import { SubagentsPanel } from '../subagents/SubagentsPanel';
import { LeadSettings } from './LeadResults';
import { useOverview } from './useOverview';
import { LeadScope } from './LeadScope';
import { useLeadView } from '@/hooks/useLeadView';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { answeredQuestionKey, getLeadDigest, type LeadQuestion, type LeadReply } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';
import { useLeadSessionSelector, useSessionSelector } from '@/sync/live-session-hooks';
import { useSessionRecordDemand } from '@/sync/use-sync';
import type { Session } from '@/lib/opencode/model';
import { dismissLeadSuggestions, sendLeadReply } from '@/sync/session-lead';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { isDecided, sendsOnLastChoice, type DigestDraft, type QuestionDraft } from './leadDigestDraft';
import { saveDraft, useLeadDraft, useLeadVisible, useVisibleDigest } from '@/hooks/useLeadOverview';
import { AnsweredQuestionCard, LeadQuestionCard } from './LeadQuestionCard';
import { useLeadReplies } from './leadReplies';
import { LeadTrackRow } from './LeadTrackRow';
import { useLeadChildren, type LeadChild } from './leadTracks';
import { CHAT_STRIP_BUTTON_CLASS, chatStripClass } from './chatStrip';
import { useShownSession } from './useShownSession';

type Translate = ReturnType<typeof useI18n>['t'];

const MINUTE_MS = 60_000;

const relativeTime = (t: Translate, at: number, now: number): string => {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE_MS);
  if (minutes < 1) return t('common.relative.justNow');
  if (minutes < 60) return t('common.relative.minutesAgoShort', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('common.relative.hoursAgoShort', { count: hours });
  return t('common.relative.daysAgoShort', { count: Math.floor(hours / 24) });
};

const SectionTitle: React.FC<{ waiting?: boolean; children: React.ReactNode }> = ({ waiting = false, children }) => (
  <h3 className={cn('typography-micro font-medium', waiting ? 'text-status-warning' : 'text-muted-foreground')}>{children}</h3>
);

const ItemText: React.FC<{ text: string }> = ({ text }) => (
  <SimpleMarkdownRenderer content={text} className="typography-meta text-foreground [&_p]:my-0" enableFileReferences={false} />
);

type Draft = Pick<DigestDraft, 'answers' | 'suggestions'>;
type SentCard = { item: LeadQuestion; draft: QuestionDraft };

const withEntry = <V,>(map: ReadonlyMap<string, V>, key: string, value: V | undefined): Map<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  return next;
};

const merged = <V,>(left: ReadonlyMap<string, V>, right: ReadonlyMap<string, V>) => (right.size === 0 ? left : new Map([...left, ...right]));

const SuggestionItem: React.FC<{
  item: string;
  sent: boolean | undefined;
  draft: boolean | undefined;
  disabled: boolean;
  onDecide: (accepted: boolean) => void;
}> = ({ item, sent, draft, disabled, onDecide }) => {
  const { t } = useI18n();
  return (
    <li className="flex flex-wrap items-start gap-2" data-lead-suggestion="">
      <div className="min-w-0 flex-[1_1_10rem] py-0.5"><ItemText text={item} /></div>
      {sent !== undefined ? (
        <span className="shrink-0 py-0.5 typography-micro text-muted-foreground">{t(sent ? 'chat.leadDigest.accepted' : 'chat.leadDigest.declined')}</span>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant="chip" aria-pressed={draft === true} disabled={disabled} onClick={() => onDecide(true)}>
            {t('chat.leadDigest.accept')}
          </Button>
          <Button size="xs" variant="chip" aria-pressed={draft === false} disabled={disabled} onClick={() => onDecide(false)}>
            {t('chat.leadDigest.decline')}
          </Button>
        </div>
      )}
    </li>
  );
};

const useAgentsKey = create<string | null>(() => null);

type Digest = ReturnType<typeof getLeadDigest>;
const digestByMetadata = new WeakMap<NonNullable<Session['metadata']>, Digest>();
function digestSelector() {
  let previous: Digest = null;
  return (session: Session | undefined) => {
    const metadata = session?.metadata;
    if (!metadata) return undefined;
    if (!digestByMetadata.has(metadata)) {
      const next = getLeadDigest({ metadata });
      const unchanged = previous && next && previous.updatedAt === next.updatedAt && JSON.stringify(previous) === JSON.stringify(next);
      digestByMetadata.set(metadata, unchanged ? previous : next);
    }
    previous = digestByMetadata.get(metadata) ?? null;
    return previous;
  };
}

function useDigest(sessionId: string, directory: string, owner: string, active = true) {
  const selectDigest = React.useMemo(digestSelector, []);
  const live = useLeadSessionSelector(active ? sessionId : null, directory, selectDigest);
  const listed = useGlobalSessionsStore((state) => !active || live !== undefined ? undefined : selectDigest(state.entityById.get(sessionId)));
  const resolved = live === undefined ? listed : live;
  const digest = resolved ?? null;
  const replies = useLeadReplies(active ? sessionId : '', directory, digest?.updatedAt ?? Number.POSITIVE_INFINITY);
  const { current, sending, isSending } = useLeadDraft(owner, active ? resolved : undefined);
  const openQuestions = digest?.questions.filter((item) => (
    !current.sentAnswers.has(answeredQuestionKey(item)) && !replies.answered.has(answeredQuestionKey(item)) && !replies.answered.has(item.id) && !replies.answered.has(item.title)
  )) ?? [];
  return useVisibleDigest(active, { digest, current, sending, isSending, replies, openQuestions });
}

type LeadProps = { sessionId: string; directory: string; owner: string };

export const LeadContextPanel = React.memo(function LeadContextPanel({ directory }: { directory: string | null }) {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const { key } = useLeadView(sessionId, directory ?? undefined);
  if (!key || !sessionId || !directory) return <SubagentsPanel directory={directory} />;
  return <div className="flex h-full min-h-0 flex-col"><LeadPanel key={key} owner={key} sessionId={sessionId} directory={directory} /></div>;
});

const LEAD_TABS = [
  { id: 'overview', icon: 'lead', labelKey: 'overview.title' },
  { id: 'agents', icon: 'ai-agent', labelKey: 'contextPanel.mode.subagents' },
] as const;
const DRAWER_TABS = [
  { id: 'overview', icon: 'stack', labelKey: 'chat.questionCard.summaryTab' },
  LEAD_TABS[1],
] as const;

const selectTitle = (session: Session | undefined) => session?.title;

function LeadPanel({ onNavigate, ...props }: LeadProps & { onNavigate?: () => void }) {
  const { t } = useI18n();
  const leaveWorkspace = useLeaveWorkStatus();
  const title = useSessionSelector(props.sessionId, props.directory, selectTitle);
  const agents = useAgentsKey((key) => key === props.owner);
  const visible = useLeadVisible();
  const state = useDigest(props.sessionId, props.directory, props.owner, visible && !agents);
  const overview = useOverview({
    ...props, agents, digestAt: state.digest?.updatedAt,
    sent: state.current.sentAnswers.size + state.current.sentSuggestions.size,
  });
  const tabs = (
    <PanelViewHeader tabs={leaveWorkspace ? DRAWER_TABS : LEAD_TABS} selected={agents ? 'agents' : 'overview'} label={t('sessions.sidebar.session.leadMark')}
      leading={!leaveWorkspace && title ? <span dir="auto" title={title} className="workflows-header__run-name hidden min-w-24 max-w-[40%] truncate typography-meta font-medium @min-[34rem]:block">{title}</span> : null}
      onSelect={(id) => useAgentsKey.setState(id === 'agents' ? props.owner : null)}>
      <LeadSettings overview={overview} />
    </PanelViewHeader>
  );
  return (
    <PauseClock paused={!visible}>
      {onNavigate ? <div className="flex min-w-0 shrink-0 ps-2 pe-12 py-2">{tabs}</div> : <ContextPanelHeaderToolbar>{tabs}</ContextPanelHeaderToolbar>}
      {agents ? <SubagentsPanel directory={props.directory} /> : <Overview {...props} summaryTab={!!leaveWorkspace} state={state} overview={overview} onNavigate={onNavigate ?? leaveWorkspace ?? undefined} />}
    </PauseClock>
  );
}

type PinsSlotRef = React.RefCallback<HTMLElement>;

export function LeadDigestRow({ sessionId, directory, compact, visible = true, pinsSlotRef }: { sessionId: string | null; directory: string | undefined; compact?: boolean; visible?: boolean; pinsSlotRef?: PinsSlotRef }) {
  const { key, activity, toggle } = useLeadView(sessionId, directory);
  return key && sessionId && directory
    ? <LeadEntry key={key} owner={key} sessionId={sessionId} directory={directory} compact={compact} visible={visible} activity={activity} toggle={toggle} pinsSlotRef={pinsSlotRef} />
    : null;
}

export function ShownLeadStrip({ directory: columnDirectory, ...props }: { directory: string | undefined; compact: boolean; visible: boolean; pinsSlotRef?: PinsSlotRef }) {
  const { session, early } = useShownSession();
  const directory = early ? session.directory ?? undefined : columnDirectory;
  return <LeadDigestRow key={session.sessionId ?? ''} {...props} sessionId={session.sessionId} directory={directory} />;
}

const stripButton = CHAT_STRIP_BUTTON_CLASS;

function LeadEntry({ compact, activity, toggle, visible, pinsSlotRef, ...props }: LeadProps & { compact?: boolean; visible: boolean; activity: boolean; toggle: () => void; pinsSlotRef?: PinsSlotRef }) {
  const { t } = useI18n();
  const { sessionId, directory, owner } = props;
  useSessionRecordDemand(sessionId, visible);
  const mobile = useUIStore((state) => state.isMobile);
  const detached = useContextWindowStore((state) => state.detached);
  const workspace = React.useContext(MobileWorkspaceContext);
  const standalone = workspace === undefined && (compact || mobile || detached || isVSCodeRuntime());
  const [dialog, setDialog] = React.useState(false);
  const { openQuestions } = useDigest(sessionId, directory, owner, visible && !dialog);
  const dir = normalizeContextPanelDirectoryKey(directory);
  const panelOpen = useUIStore((state) => !standalone && shownContextModes(state.contextPanelByDirectory[dir], state.contextSurfaceZones).has('subagents'));
  const agents = useAgentsKey((key) => key === owner);
  const open = standalone ? dialog : (workspace === undefined ? panelOpen : workspace === 'lead') && !agents;
  const openOverview = () => {
    useAgentsKey.setState(null);
    if (workspace !== undefined) openMobileWorkspace({ tab: 'lead' });
    else if (standalone) setDialog(true);
    else if (!panelOpen) useUIStore.getState().openContextSurface(dir, 'subagents');
  };
  const waiting = openQuestions.length;
  const needsYou = waiting === 1 ? t('chat.leadDigest.needsYouOne') : t('chat.leadDigest.needsYouMany', { count: waiting });
  return (
    <>
      <div data-chat-strip="" className={chatStripClass(mobile)}>
        <div className="flex h-full min-w-0 items-center gap-1">
          <button type="button" data-lead-digest="" aria-expanded={open} onClick={openOverview}
            className={cn(stripButton, 'flex items-center gap-1.5')}>
            <span className="truncate">{t('sessions.sidebar.run.menu.openOverview')}</span>
            {waiting > 0 ? <span className="shrink-0 typography-micro text-status-warning" title={needsYou}>
              <span aria-hidden="true">{waiting}</span><span className="sr-only">{needsYou}</span>
            </span> : null}
          </button>
          <span ref={pinsSlotRef} className="flex h-full shrink-0 items-center empty:hidden" />
        </div>
        <div className="flex h-full shrink-0 items-center whitespace-nowrap">
          <button type="button" data-lead-chat="" className={stripButton} aria-pressed={!activity} onClick={activity ? toggle : undefined}>
            {t('layout.mainTab.chat')}
          </button>
          <span aria-hidden="true" className="text-muted-foreground">/</span>
          <button type="button" data-lead-activity="" className={stripButton} aria-pressed={activity} onClick={!activity ? toggle : undefined}>
            {t('references.picker.preview.activity')}
          </button>
        </div>
      </div>
      {standalone ? <Dialog open={dialog} onOpenChange={setDialog}>
        <DialogContent className="h-[85dvh] gap-0 overflow-hidden p-0" initialFocus={false}>
          <DialogTitle className="sr-only">{t('overview.title')}</DialogTitle>
          {dialog ? <LeadPanel {...props} onNavigate={() => setDialog(false)} /> : null}
        </DialogContent>
      </Dialog> : null}
    </>
  );
}

function DigestItems({ items, children }: {
  items: readonly { sessionId?: string }[];
  children: (byId: ReadonlyMap<string, LeadChild>, now: number) => React.ReactNode;
}) {
  const visible = useLeadVisible();
  const byId = useLeadChildren(visible ? items.flatMap(item => item.sessionId ? [item.sessionId] : []) : []);
  const now = useMinuteTickerNow(visible && items.length > 0);
  return children(useVisibleDigest(visible, byId), now);
}

const Overview = ({ sessionId, directory, owner, onNavigate, state, overview, summaryTab }: LeadProps & {
  summaryTab: boolean;
  onNavigate?: () => void;
  state: ReturnType<typeof useDigest>;
  overview: ReturnType<typeof useOverview>;
}) => {
  const { t } = useI18n();
  const { digest, current, sending, isSending, replies, openQuestions } = state;
  const tracks = React.useMemo(() => {
    const directions = new Set(overview.data?.directions?.map(({ id }) => id));
    return digest?.tracks.filter((track) => !directions.has(track.id)) ?? [];
  }, [digest, overview.data?.directions]);
  const [sentCards, setSentCards] = React.useState<readonly SentCard[]>([]);
  const draft: Draft = current;
  const setDraft = (next: Draft) => saveDraft(owner, { ...current, ...next }, false);
  const sentSuggestions = merged(replies.suggestions, current.sentSuggestions);

  const suggestions = digest?.suggestions ?? [];
  const openSuggestions = suggestions.filter((item) => !sentSuggestions.has(item));
  const news = digest?.news.filter((item) => replies.lastOwnAt === null || item.at > replies.lastOwnAt) ?? [];
  const replyOf = (next: Draft): LeadReply => ({
    answers: openQuestions.flatMap((item) => {
      const { id, at, title } = item;
      const entry = next.answers.get(answeredQuestionKey(item));
      const note = entry?.note.trim();
      if (!entry?.pick && !note) return [];
      const answer: LeadReply['answers'][number] = { id, at, question: title };
      if (entry?.pick) answer.answer = entry.pick;
      if (note) answer.note = note;
      return [answer];
    }),
    suggestions: openSuggestions.flatMap((item) => {
      const accepted = next.suggestions.get(item);
      return accepted === undefined ? [] : [{ item, accepted }];
    }),
  });
  const reply = replyOf(draft);
  const staged = reply.answers.length + reply.suggestions.length;

  const send = (next: Draft) => {
    const toSend = replyOf(next);
    if (isSending() || toSend.answers.length + toSend.suggestions.length === 0) return;
    const answeredCards = openQuestions.filter((item) => toSend.answers.some(({ id }) => id === item.id));
    const answeredKeys = answeredCards.map(answeredQuestionKey);
    const latest = { ...current, ...next };
    saveDraft(owner, latest, true);
    const runtime = getRuntimeKey();
    void sendLeadReply(sessionId, directory, toSend).then(() => {
      saveDraft(owner, {
        ...latest,
        sentAnswers: new Set([...latest.sentAnswers, ...answeredKeys]),
        sentSuggestions: new Map([...latest.sentSuggestions, ...toSend.suggestions.map(({ item, accepted }) => [item, accepted] as const)]),
      }, false);
      setSentCards((latest) => [...latest, ...answeredCards.map((item) => {
        const answer = next.answers.get(answeredQuestionKey(item));
        return { item, draft: { note: answer?.note ?? '', pick: answer?.pick, noteOnly: answer?.pick === undefined } };
      })]);
      const declined = toSend.suggestions.filter((entry) => !entry.accepted).map((entry) => entry.item);
      if (declined.length > 0 && runtime === getRuntimeKey()) {
        void dismissLeadSuggestions(sessionId, directory, declined).catch(() => toast.error(t('chat.leadDigest.dismissFailed')));
      }
    }, () => {
      saveDraft(owner, latest, false);
      toast.error(t('chat.leadDigest.sendFailed'));
    });
  };
  const decide = (next: Draft) => {
    setDraft(next);
    if (sendsOnLastChoice(next, openQuestions.map(answeredQuestionKey), openSuggestions)) send(next);
  };
  const pick = (key: string, option: string) => {
    const previous = draft.answers.get(key);
    decide({ ...draft, answers: withEntry(draft.answers, key, { note: previous?.note ?? '', pick: option }) });
  };
  const answerWithNote = (key: string) => {
    const note = draft.answers.get(key)?.note ?? '';
    if (note.trim()) decide({ ...draft, answers: withEntry(draft.answers, key, { note, noteOnly: true }) });
  };
  const reopen = (key: string) => {
    const note = draft.answers.get(key)?.note ?? '';
    setDraft({ ...draft, answers: withEntry(draft.answers, key, { note, noteOpen: note !== '' }) });
  };
  const writeNote = (key: string, change: { note?: string; noteOpen?: boolean }) => setDraft({
    ...draft,
    answers: withEntry(draft.answers, key, { note: '', ...draft.answers.get(key), ...change }),
  });
  const judge = (item: string, accepted: boolean) => decide({
    ...draft,
    suggestions: withEntry(draft.suggestions, item, draft.suggestions.get(item) === accepted ? undefined : accepted),
  });
  const openChild = (child: LeadChild) => {
    onNavigate?.();
    useSessionUIStore.getState().setCurrentSession(child.session.id, child.session.directory ?? null);
  };

  const questions = (
    <>
        {openQuestions.length + sentCards.length > 0 ? (
          <section className="flex flex-col gap-1.5">
            <SectionTitle waiting={openQuestions.length > 0}>{t('chat.leadDigest.needsYou')}</SectionTitle>
            <ul className="flex flex-col gap-2">
              <DigestItems items={openQuestions}>{(childrenById, now) => openQuestions.map((item) => {
                const key = answeredQuestionKey(item);
                const answer = draft.answers.get(key);
                if (answer && isDecided(answer)) {
                  return <AnsweredQuestionCard key={key} item={item} draft={answer} disabled={sending} onChange={() => reopen(key)} />;
                }
                return (
                  <LeadQuestionCard
                    key={key}
                    item={item}
                    origin={item.sessionId ? childrenById.get(item.sessionId)?.session.title : undefined}
                    age={relativeTime(t, item.at, now)}
                    draft={answer}
                    disabled={sending}
                    onPick={(option) => pick(key, option)}
                    onNote={(note) => writeNote(key, { note })}
                    onOpenNote={() => writeNote(key, { noteOpen: true })}
                    onAnswerWithNote={() => answerWithNote(key)}
                  />
                );
              })}</DigestItems>
              {sentCards.map(({ item, draft: answer }) => (
                <AnsweredQuestionCard key={answeredQuestionKey(item)} item={item} draft={answer} disabled />
              ))}
            </ul>
          </section>
        ) : null}
        {suggestions.length > 0 ? (
          <section className="flex flex-col gap-1">
            <SectionTitle>{t('chat.leadDigest.suggestions')}</SectionTitle>
            <ul className="flex flex-col gap-1.5">
              {suggestions.map((item) => (
                <SuggestionItem
                  key={item}
                  item={item}
                  sent={sentSuggestions.get(item)}
                  draft={draft.suggestions.get(item)}
                  disabled={sending}
                  onDecide={(accepted) => judge(item, accepted)}
                />
              ))}
            </ul>
          </section>
        ) : null}
    </>
  );
  const sendButton = staged > 0 || sending ? (
    <div className="flex shrink-0 justify-end border-t border-[var(--interactive-border)] px-4 py-2">
      <Button size="sm" disabled={staged === 0 || sending} aria-busy={sending} onClick={() => send(draft)}>
        <ButtonFeedback state={sending ? 'pending' : null}>{t('chat.leadDigest.send')}</ButtonFeedback>
      </Button>
    </div>
  ) : null;
  return (
    <LeadScope sessionId={sessionId} directory={directory} overview={overview} onNavigate={onNavigate} count={openQuestions.length}
      questions={questions} send={sendButton} news={news} summaryTab={summaryTab}>
        {tracks.length > 0 ? (
          <section className="flex flex-col gap-1">
            <SectionTitle>{t('chat.leadDigest.now')}</SectionTitle>
            <ul className="-mx-2 flex flex-col">
              <DigestItems items={tracks}>{(childrenById, now) => tracks.map((track) => (
                <LeadTrackRow
                  key={track.id}
                  track={track}
                  child={track.sessionId ? childrenById.get(track.sessionId) : undefined}
                  now={now}
                  onOpen={openChild}
                />
              ))}</DigestItems>
            </ul>
          </section>
        ) : null}
    </LeadScope>
  );
};
