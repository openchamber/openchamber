import React from 'react';
import { Popover } from '@base-ui/react/popover';

import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { Icon } from '@/components/icon/Icon';
import { toast } from '@/components/ui';
import { Button } from '@/components/ui/button';
import { dropdownMenuPopupClass } from '@/components/ui/dropdown-menu.styles';
import { GlassRedrawGuard } from '@/components/ui/glass-redraw-guard';
import { useMinuteTickerNow } from '@/hooks/useDurationTicker';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { answeredQuestionKey, getLeadDigest, type LeadQuestion, type LeadReply } from '@/lib/sessionLead';
import { cn } from '@/lib/utils';
import { useSession } from '@/sync/live-session-hooks';
import { dismissLeadSuggestions, sendLeadReply } from '@/sync/session-lead';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { EMPTY_DIGEST_DRAFT, isDecided, keepDigestItems, sendsOnLastChoice, type DigestDraft, type QuestionDraft } from './leadDigestDraft';
import { AnsweredQuestionCard, LeadQuestionCard } from './LeadQuestionCard';
import { useLeadReplies } from './leadReplies';
import { LeadTrackRow } from './LeadTrackRow';
import { countTrackStates, useLeadChildren, type LeadChild, type TrackState } from './leadTracks';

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

const STATE_SUMMARY_KEYS = {
  asksYou: 'chat.leadDigest.summary.asksYou',
  working: 'chat.leadDigest.summary.working',
  waiting: 'chat.leadDigest.summary.waiting',
  needsLead: 'chat.leadDigest.summary.needsLead',
  failed: 'chat.leadDigest.summary.failed',
  done: 'chat.leadDigest.summary.done',
} satisfies Record<TrackState['kind'], I18nKey>;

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
    <li className="flex items-start gap-2" data-lead-suggestion="">
      <div className="min-w-0 flex-1 py-0.5"><ItemText text={item} /></div>
      {sent !== undefined ? (
        <span className="shrink-0 py-0.5 typography-micro text-muted-foreground">{t(sent ? 'chat.leadDigest.accepted' : 'chat.leadDigest.declined')}</span>
      ) : (
        <div className="flex shrink-0 items-center gap-1">
          <Button size="xs" variant={draft === true ? 'default' : 'chip'} aria-pressed={draft === true} disabled={disabled} onClick={() => onDecide(true)}>
            {t('chat.leadDigest.accept')}
          </Button>
          <Button size="xs" variant={draft === false ? 'default' : 'chip'} aria-pressed={draft === false} disabled={disabled} onClick={() => onDecide(false)}>
            {t('chat.leadDigest.decline')}
          </Button>
        </div>
      )}
    </li>
  );
};

export const LeadDigestRow: React.FC<{ sessionId: string | null; directory: string | undefined }> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const session = useSession(sessionId, directory);
  const digest = React.useMemo(() => getLeadDigest(session), [session]);
  const now = useMinuteTickerNow(digest !== null);
  const replies = useLeadReplies(sessionId ?? '', directory, digest?.updatedAt ?? Number.POSITIVE_INFINITY);
  const childIds = React.useMemo(() => (
    digest ? [...digest.tracks, ...digest.questions].flatMap((item) => (item.sessionId ? [item.sessionId] : [])) : []
  ), [digest]);
  const childrenById = useLeadChildren(childIds);
  const popupRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = React.useState(false);
  const [sending, setSending] = React.useState(false);
  const [stored, setStored] = React.useState<DigestDraft>(EMPTY_DIGEST_DRAFT);
  const [sentCards, setSentCards] = React.useState<readonly SentCard[]>([]);
  const sendingRef = React.useRef(false);
  const openRef = React.useRef(false);
  const changeOpen = (next: boolean, details: Popover.Root.ChangeEventDetails) => {
    if (!next && (details.reason === 'outside-press' || details.reason === 'focus-out')) return;
    if (!next) {
      close();
      return;
    }
    openRef.current = true;
    setOpen(true);
  };
  const close = () => {
    openRef.current = false;
    setOpen(false);
    setSentCards([]);
  };
  if (!digest || !sessionId || !directory) return null;

  const current = sending ? stored : keepDigestItems(stored, digest.questions, digest.suggestions);
  if (current !== stored) setStored(current);
  const draft: Draft = current;
  const setDraft = (next: Draft) => setStored({ ...current, ...next });
  const sentSuggestions = merged(replies.suggestions, current.sentSuggestions);

  const openQuestions = digest.questions.filter((item) => (
    !current.sentAnswers.has(answeredQuestionKey(item)) && !replies.answered.has(answeredQuestionKey(item)) && !replies.answered.has(item.id) && !replies.answered.has(item.title)
  ));
  const openSuggestions = digest.suggestions.filter((item) => !sentSuggestions.has(item));
  const news = digest.news.filter((item) => replies.lastOwnAt === null || item.at > replies.lastOwnAt);
  if (openQuestions.length + digest.suggestions.length + digest.tracks.length + news.length === 0) return null;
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
    if (sendingRef.current || toSend.answers.length + toSend.suggestions.length === 0) return;
    const finishes = toSend.answers.length === openQuestions.length && toSend.suggestions.length === openSuggestions.length;
    const answeredCards = openQuestions.filter((item) => toSend.answers.some(({ id }) => id === item.id));
    const answeredKeys = answeredCards.map(answeredQuestionKey);
    sendingRef.current = true;
    setSending(true);
    void sendLeadReply(sessionId, directory, toSend).then(() => {
      setStored((latest) => ({
        ...latest,
        sentAnswers: new Set([...latest.sentAnswers, ...answeredKeys]),
        sentSuggestions: new Map([...latest.sentSuggestions, ...toSend.suggestions.map(({ item, accepted }) => [item, accepted] as const)]),
      }));
      if (openRef.current) setSentCards((latest) => [...latest, ...answeredCards.map((item) => {
        const answer = next.answers.get(answeredQuestionKey(item));
        return { item, draft: { note: answer?.note ?? '', pick: answer?.pick, noteOnly: answer?.pick === undefined } };
      })]);
      if (finishes) close();
      const declined = toSend.suggestions.filter((entry) => !entry.accepted).map((entry) => entry.item);
      if (declined.length > 0) {
        void dismissLeadSuggestions(sessionId, directory, declined).catch(() => toast.error(t('chat.leadDigest.dismissFailed')));
      }
    }, () => toast.error(t('chat.leadDigest.sendFailed'))).finally(() => {
      sendingRef.current = false;
      setSending(false);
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
    close();
    useSessionUIStore.getState().setCurrentSession(child.session.id, child.session.directory ?? null);
  };

  const waiting = openQuestions.length;
  const stateSummary = countTrackStates(digest.tracks.map((track) => (track.sessionId ? childrenById.get(track.sessionId)?.state : null)))
    .map(({ kind, count }) => t(STATE_SUMMARY_KEYS[kind], { count }))
    .join(', ');
  const [firstTrack] = digest.tracks;
  const firstLine = firstTrack ? [firstTrack.title, firstTrack.line].filter(Boolean).join(': ') : undefined;
  const summary = stateSummary || (firstLine ?? news[0]?.text ?? openQuestions[0]?.title ?? digest.suggestions[0] ?? '').replace(/`/g, '');
  return (
    <Popover.Root open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        data-lead-digest=""
        className="group/digest relative z-20 flex h-7 w-full min-w-0 shrink-0 items-center gap-1.5 px-4 text-start typography-meta text-muted-foreground hover:text-foreground focus-visible:outline-none"
      >
        <Icon name="arrow-right-s" className="size-3.5 shrink-0 transition-transform group-data-[popup-open]/digest:rotate-90 rtl:group-data-[popup-open]/digest:-rotate-90" />
        {waiting > 0 ? (
          <span className="shrink-0 text-status-warning">
            {waiting === 1 ? t('chat.leadDigest.needsYouOne') : t('chat.leadDigest.needsYouMany', { count: waiting })}
          </span>
        ) : null}
        {waiting > 0 && summary ? <span aria-hidden="true" className="shrink-0 text-muted-foreground/50">·</span> : null}
        <span dir="auto" className="min-w-0 flex-1 truncate text-foreground">{summary}</span>
        <span className="shrink-0 tabular-nums">{relativeTime(t, digest.updatedAt, now)}</span>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner side="bottom" align="center" sideOffset={2} className="z-50">
          <Popover.Popup
            ref={popupRef}
            initialFocus={popupRef}
            className={cn(dropdownMenuPopupClass, 'oc-lead-digest-popover data-[starting-style]:scale-[0.98] data-[ending-style]:scale-[0.98] [&:not([data-ending-style])]:duration-150 flex max-h-[min(60vh,var(--available-height))] w-[calc(var(--anchor-width)-1.5rem)] flex-col focus-visible:outline-none')}
          >
            <div className="min-h-0 space-y-3 overflow-y-auto px-4 py-3">
              {openQuestions.length + sentCards.length > 0 ? (
                <section className="flex flex-col gap-1.5">
                  <SectionTitle waiting={openQuestions.length > 0}>{t('chat.leadDigest.needsYou')}</SectionTitle>
                  <ul className="flex flex-col gap-2">
                    {openQuestions.map((item) => {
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
                          draft={draft.answers.get(key)}
                          disabled={sending}
                          onPick={(option) => pick(key, option)}
                          onNote={(note) => writeNote(key, { note })}
                          onOpenNote={() => writeNote(key, { noteOpen: true })}
                          onAnswerWithNote={() => answerWithNote(key)}
                        />
                      );
                    })}
                    {sentCards.map(({ item, draft: answer }) => (
                      <AnsweredQuestionCard key={answeredQuestionKey(item)} item={item} draft={answer} disabled />
                    ))}
                  </ul>
                </section>
              ) : null}
              {digest.suggestions.length > 0 ? (
                <section className="flex flex-col gap-1">
                  <SectionTitle>{t('chat.leadDigest.suggestions')}</SectionTitle>
                  <ul className="flex flex-col gap-1.5">
                    {digest.suggestions.map((item) => (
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
              {digest.tracks.length > 0 ? (
                <section className="flex flex-col gap-1">
                  <SectionTitle>{t('chat.leadDigest.now')}</SectionTitle>
                  <ul className="-mx-2 flex flex-col">
                    {digest.tracks.map((track) => (
                      <LeadTrackRow
                        key={track.id}
                        track={track}
                        child={track.sessionId ? childrenById.get(track.sessionId) : undefined}
                        now={now}
                        onOpen={openChild}
                      />
                    ))}
                  </ul>
                </section>
              ) : null}
              {news.length > 0 ? (
                <section className="flex flex-col gap-1">
                  <SectionTitle>{t('chat.leadDigest.news')}</SectionTitle>
                  <SimpleMarkdownRenderer
                    content={news.map((item) => `- ${item.text}`).join('\n')}
                    className="typography-meta text-foreground [&_ul]:my-0 [&_ul]:ps-4"
                    enableFileReferences={false}
                  />
                </section>
              ) : null}
            </div>
            {openQuestions.length + openSuggestions.length > 0 ? (
              <div className="flex shrink-0 justify-end border-t border-[var(--interactive-border)] px-4 py-2">
                <Button size="xs" disabled={staged === 0 || sending} onClick={() => send(draft)}>
                  {t('chat.leadDigest.send')}
                </Button>
              </div>
            ) : null}
            <GlassRedrawGuard />
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
};
