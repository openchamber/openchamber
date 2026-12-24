import { computed, signal, Text, View } from "nsh";

import { isDecided, sendsOnLastChoice, type DigestDraft, type QuestionDraft } from "@/components/chat/column/leadDigestDraft";
import type { LeadChild } from "@/components/chat/column/leadTracks";
import type { OverviewState } from "@/components/chat/column/useOverview";
import { useMinuteTickerNow } from "@/hooks/useDurationTicker";
import { saveDraft } from "@/hooks/useLeadOverview";
import { answeredQuestionKey, type LeadQuestion, type LeadReply } from "@/lib/sessionLead";
import { dismissLeadSuggestions, sendLeadReply } from "@/sync/session-lead";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../../lib/i18n";
import { ChildOpensHere } from "../surfaces/open-child";
import { memo, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { getRuntimeKey } from "../../state/runtime-switch";
import { Button } from "../../ui/button";
import { cx } from "../../ui/class-names";
import { AnsweredQuestionCard, LeadQuestionCard } from "../../ui/lead-question-card";
import { LEAD_META, LEAD_MICRO } from "../../ui/lead-section";
import { LeadTrackRow } from "../../ui/lead-track-row";
import { SimpleMarkdownRenderer } from "../../ui/markdown-renderer";
import { toast } from "../../ui/toast";
import { leadChildren, type LeadDigestState, type LeadTarget } from "./lead-digest";
import { LeadScope } from "./lead-scope";

const MINUTE_MS = 60_000;

type Draft = Pick<DigestDraft, "answers" | "suggestions">;
type SentCard = { item: LeadQuestion; draft: QuestionDraft };

const relativeTime = (at: number, now: number): string => {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE_MS);
  if (minutes < 1) return t("common.relative.justNow");
  if (minutes < 60) return t("common.relative.minutesAgoShort", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("common.relative.hoursAgoShort", { count: hours });
  return t("common.relative.daysAgoShort", { count: Math.floor(hours / 24) });
};

const withEntry = <V,>(map: ReadonlyMap<string, V>, key: string, value: V | undefined): Map<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  return next;
};

function SectionTitle(props: { waiting?: boolean; text: string }) {
  return <Text role="header" class={cx(LEAD_MICRO, "font-medium", props.waiting ? "text-status-warning" : "text-muted-foreground")}>{props.text}</Text>;
}

function SuggestionItem(props: { item: string; sent: boolean | undefined; draft: boolean | undefined; disabled: boolean; onDecide: (accepted: boolean) => void; testID?: string }) {
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  return (
    <View testID={props.testID} class="flex-row flex-wrap items-start gap-2">
      <View class="min-w-0 shrink grow basis-40 py-0.5">
        <SimpleMarkdownRenderer content={props.item} className={cx(LEAD_META, "text-foreground")} enableFileReferences={false} />
      </View>
      <If when={props.sent === undefined} else={(
        <Text class={cx(LEAD_MICRO, "shrink-0 py-0.5 text-muted-foreground")}>{t(props.sent ? "chat.leadDigest.accepted" : "chat.leadDigest.declined")}</Text>
      )}>
        <View class="shrink-0 flex-row items-center gap-1">
          <Button testID={id("accept")} size="xs" variant={props.draft === true ? "default" : "chip"} pressed={props.draft === true} disabled={props.disabled}
            onPress={() => props.onDecide(true)} label={t("chat.leadDigest.accept")} />
          <Button testID={id("decline")} size="xs" variant={props.draft === false ? "default" : "chip"} pressed={props.draft === false} disabled={props.disabled}
            onPress={() => props.onDecide(false)} label={t("chat.leadDigest.decline")} />
        </View>
      </If>
    </View>
  );
}

export function LeadOverview(props: LeadTarget & {
  state: LeadDigestState;
  overview: OverviewState;
  summaryTab: boolean;
  onNavigate?: () => void;
  testID?: string;
}) {
  const { sessionId, directory, owner, state } = props;
  const id = (part: string) => (props.testID ? `${props.testID}-${part}` : undefined);
  const { digest, replies, repliesKnown, openQuestions } = state;
  const opensHere = ChildOpensHere();
  const draft = () => state.draft().current;
  const sending = () => state.draft().sending;
  const now = useHook(() => useMinuteTickerNow(true));
  const sentCards = signal<readonly SentCard[]>([]);
  const answeredDigestAt = signal(0);
  const tracks = memo(() => {
    const directions = new Set(props.overview.data?.directions?.map((direction) => direction.id));
    return digest()?.tracks.filter((track) => !directions.has(track.id)) ?? [];
  });
  const childrenById = leadChildren(memo(
    () => [...new Set([...tracks(), ...digest()?.questions ?? []].flatMap((item) => (item.sessionId ? [item.sessionId] : [])))],
    (previous, next) => previous.length === next.length && previous.every((value, index) => value === next[index]),
  ));
  const childOf = (childId: string | undefined) => (childId ? childrenById().get(childId) : undefined);

  const suggestions = () => digest()?.suggestions ?? [];
  const sentSuggestions = computed(() => new Map([...replies().suggestions, ...draft().sentSuggestions]));
  const openSuggestions = () => suggestions().filter((item) => !sentSuggestions().has(item));
  const news = memo(() => {
    const seenAt = Math.max(replies().lastOwnAt ?? 0, answeredDigestAt());
    return digest()?.news.filter((item) => item.at > seenAt) ?? [];
  });

  const replyOf = (next: Draft): LeadReply => ({
    answers: openQuestions().flatMap((item) => {
      const entry = next.answers.get(answeredQuestionKey(item));
      const note = entry?.note.trim();
      if (!entry?.pick && !note) return [];
      const answer: LeadReply["answers"][number] = { id: item.id, at: item.at, question: item.title };
      if (entry?.pick) answer.answer = entry.pick;
      if (note) answer.note = note;
      return [answer];
    }),
    suggestions: openSuggestions().flatMap((item) => {
      const accepted = next.suggestions.get(item);
      return accepted === undefined ? [] : [{ item, accepted }];
    }),
  });
  const staged = computed(() => {
    const reply = replyOf(draft());
    return reply.answers.length + reply.suggestions.length;
  });

  const setDraft = (next: Draft) => saveDraft(owner, { ...draft(), ...next }, false);
  const send = (next: Draft) => {
    const toSend = replyOf(next);
    if (state.draft().isSending() || toSend.answers.length + toSend.suggestions.length === 0) return;
    const answered = openQuestions().filter((item) => toSend.answers.some((answer) => answer.id === item.id));
    const latest = { ...draft(), ...next };
    saveDraft(owner, latest, true);
    const runtime = getRuntimeKey();
    const digestAt = digest()?.updatedAt ?? 0;
    void sendLeadReply(sessionId, directory, toSend).then(() => {
      answeredDigestAt.set(digestAt);
      saveDraft(owner, {
        ...latest,
        sentAnswers: new Set([...latest.sentAnswers, ...answered.map(answeredQuestionKey)]),
        sentSuggestions: new Map([...latest.sentSuggestions, ...toSend.suggestions.map(({ item, accepted }) => [item, accepted] as const)]),
      }, false);
      sentCards.set([...sentCards(), ...answered.map((item) => {
        const answer = next.answers.get(answeredQuestionKey(item));
        return { item, draft: { note: answer?.note ?? "", pick: answer?.pick, noteOnly: answer?.pick === undefined } };
      })]);
      const declined = toSend.suggestions.filter((entry) => !entry.accepted).map((entry) => entry.item);
      if (declined.length > 0 && runtime === getRuntimeKey()) {
        void dismissLeadSuggestions(sessionId, directory, declined).catch(() => toast.error(t("chat.leadDigest.dismissFailed")));
      }
    }, () => {
      saveDraft(owner, latest, false);
      toast.error(t("chat.leadDigest.sendFailed"));
    });
  };
  const decide = (next: Draft) => {
    setDraft(next);
    if (sendsOnLastChoice(next, openQuestions().map(answeredQuestionKey), openSuggestions())) send(next);
  };
  const noteOf = (key: string) => draft().answers.get(key)?.note ?? "";
  const pick = (key: string, option: string) => decide({ ...draft(), answers: withEntry(draft().answers, key, { note: noteOf(key), pick: option }) });
  const answerWithNote = (key: string) => {
    const note = noteOf(key);
    if (note.trim()) decide({ ...draft(), answers: withEntry(draft().answers, key, { note, noteOnly: true }) });
  };
  const reopen = (key: string) => setDraft({ ...draft(), answers: withEntry(draft().answers, key, { note: noteOf(key), noteOpen: noteOf(key) !== "" }) });
  const writeNote = (key: string, change: { note?: string; noteOpen?: boolean }) =>
    setDraft({ ...draft(), answers: withEntry(draft().answers, key, { note: "", ...draft().answers.get(key), ...change }) });
  const judge = (item: string, accepted: boolean) =>
    decide({ ...draft(), suggestions: withEntry(draft().suggestions, item, draft().suggestions.get(item) === accepted ? undefined : accepted) });
  const openChild = (child: LeadChild) => {
    props.onNavigate?.();
    if (opensHere) opensHere(child.session.id);
    else void snapshot(useSessionUIStore).setCurrentSession(child.session.id, child.session.directory ?? null);
  };

  const card = (item: LeadQuestion) => {
    const key = answeredQuestionKey(item);
    const answer = () => draft().answers.get(key);
    return (
      <If when={isDecided(answer()) ? answer() : undefined} else={(
        <LeadQuestionCard
          item={item}
          origin={childOf(item.sessionId)?.session.title}
          age={relativeTime(item.at, now())}
          draft={answer()}
          disabled={sending()}
          onPick={(option) => pick(key, option)}
          onNote={(note) => writeNote(key, { note })}
          onOpenNote={() => writeNote(key, { noteOpen: true })}
          onAnswerWithNote={() => answerWithNote(key)}
        />
      )}>
        {(decided) => <AnsweredQuestionCard item={item} draft={decided()} disabled={sending()} onChange={() => reopen(key)} />}
      </If>
    );
  };
  const questions = () => (
    <>
      <If when={openQuestions().length + sentCards().length > 0}>
        <View testID={id("questions")} class="gap-1.5">
          <SectionTitle waiting={openQuestions().length > 0} text={t("chat.leadDigest.needsYou")} />
          <View class="gap-2">
            <Each of={openQuestions()} key={answeredQuestionKey}>{(item) => card(item())}</Each>
            <Each of={sentCards()} key={(sent) => answeredQuestionKey(sent.item)}>
              {(sent) => <AnsweredQuestionCard item={sent().item} draft={sent().draft} disabled />}
            </Each>
          </View>
        </View>
      </If>
      <If when={suggestions().length > 0}>
        <View testID={id("suggestions")} class="gap-1">
          <SectionTitle text={t("chat.leadDigest.suggestions")} />
          <View class="gap-1.5">
            <Each of={suggestions()}>
              {(item, index) => (
                <SuggestionItem testID={id(`suggestion-${index()}`)} item={item()} sent={sentSuggestions().get(item())} draft={draft().suggestions.get(item())}
                  disabled={sending() || !repliesKnown()} onDecide={(accepted) => judge(item(), accepted)} />
              )}
            </Each>
          </View>
        </View>
      </If>
    </>
  );
  const sendBar = () => (
    <If when={staged() > 0 || sending()}>
      <View class="shrink-0 flex-row justify-end border-t border-interactive-border px-4 py-2">
        <Button testID={id("send")} size="sm" disabled={staged() === 0 || sending()} onPress={() => send(draft())} label={t("chat.leadDigest.send")} />
      </View>
    </If>
  );

  return (
    <LeadScope testID={props.testID} sessionId={sessionId} directory={directory} overview={props.overview} onNavigate={props.onNavigate}
      count={openQuestions().length} news={news()} summaryTab={props.summaryTab} questions={questions} send={sendBar}>
      {() => (
        <If when={tracks().length > 0}>
          <View testID={id("tracks")} class="gap-1">
            <SectionTitle text={t("chat.leadDigest.now")} />
            <View class="-mx-2">
              <Each of={tracks()} key={(track) => track.id}>
                {(track) => <LeadTrackRow track={track()} child={childOf(track().sessionId)} now={now()} onOpen={openChild} />}
              </Each>
            </View>
          </View>
        </If>
      )}
    </LeadScope>
  );
}
