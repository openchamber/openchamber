import { signal, Text, untracked, View } from "nsh";
import type { JSX } from "nsh";
import { Popover } from "nsh/base";

import type { DigestDraft, QuestionDraft } from "@/components/chat/column/leadDigestDraft";
import type { LeadChild, TrackState } from "@/components/chat/column/leadTracks";
import { answeredQuestionKey, getLeadDigest, type LeadQuestion, type LeadReply } from "@/lib/sessionLead";
import type { Session } from "@/lib/opencode/model";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { memo, snapshot } from "../state/bind";
import { Button } from "./button";
import { cx } from "./class-names";
import { DROPDOWN_MENU_POPUP_CLASS, DROPDOWN_MENU_POPUP_ENDING_CLASS, DROPDOWN_MENU_POPUP_STARTING_CLASS } from "./dropdown-menu/dropdown-menu";
import { Icon } from "./icon";
import { AnsweredQuestionCard, LeadQuestionCard } from "./lead-question-card";
import { LeadTrackRow } from "./lead-track-row";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";

const MINUTE_MS = 60_000;
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";

const STATE_SUMMARY_KEYS = {
  asksYou: "chat.leadDigest.summary.asksYou",
  working: "chat.leadDigest.summary.working",
  waiting: "chat.leadDigest.summary.waiting",
  needsLead: "chat.leadDigest.summary.needsLead",
  failed: "chat.leadDigest.summary.failed",
  done: "chat.leadDigest.summary.done",
} as const;

const relativeTime = (at: number, now: number): string => {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE_MS);
  if (minutes < 1) return t("common.relative.justNow");
  if (minutes < 60) return t("common.relative.minutesAgoShort", { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t("common.relative.hoursAgoShort", { count: hours });
  return t("common.relative.daysAgoShort", { count: Math.floor(hours / 24) });
};

export type LeadReplies = { answered: ReadonlySet<string>; suggestions: ReadonlyMap<string, boolean>; lastOwnAt: number | null };

export type LeadDigestDraftRules = {
  empty: DigestDraft;
  isDecided: (draft: QuestionDraft | undefined) => boolean;
  keepDigestItems: (draft: DigestDraft, questions: readonly LeadQuestion[], suggestions: readonly string[]) => DigestDraft;
  sendsOnLastChoice: (draft: Pick<DigestDraft, "answers" | "suggestions">, questionKeys: readonly string[], suggestions: readonly string[]) => boolean;
};

export type LeadDigestRowProps = {
  sessionId: string | null;
  directory: string | undefined;
  session?: Session | null;
  now?: number;
  replies?: LeadReplies;
  childrenById?: ReadonlyMap<string, LeadChild>;
  draftRules?: LeadDigestDraftRules;
  countTrackStates?: (states: readonly (TrackState | null | undefined)[]) => Array<{ kind: TrackState["kind"]; count: number }>;
  sendLeadReply?: (sessionId: string, directory: string, reply: LeadReply) => Promise<void>;
  dismissLeadSuggestions?: (sessionId: string, directory: string, items: string[]) => Promise<void>;
  testID?: string;
};

type Draft = Pick<DigestDraft, "answers" | "suggestions">;
type SentCard = { item: LeadQuestion; draft: QuestionDraft };

const NO_REPLIES: LeadReplies = { answered: new Set(), suggestions: new Map(), lastOwnAt: null };
const NO_CHILDREN: ReadonlyMap<string, LeadChild> = new Map();
const FALLBACK_RULES: LeadDigestDraftRules = {
  empty: { answers: new Map(), suggestions: new Map(), sentAnswers: new Set(), sentSuggestions: new Map() },
  isDecided: () => false,
  keepDigestItems: (draft) => draft,
  sendsOnLastChoice: () => false,
};

const withEntry = <V,>(map: ReadonlyMap<string, V>, key: string, value: V | undefined): Map<string, V> => {
  const next = new Map(map);
  if (value === undefined) next.delete(key);
  else next.set(key, value);
  return next;
};

const merged = <V,>(left: ReadonlyMap<string, V>, right: ReadonlyMap<string, V>) => (right.size === 0 ? left : new Map([...left, ...right]));

function SectionTitle(props: { waiting?: boolean; children: string }) {
  return <Text role="header" class={cx(MICRO, "font-medium", props.waiting ? "text-status-warning" : "text-muted-foreground")}>{props.children}</Text>;
}

function ItemText(props: { text: string }) {
  return <SimpleMarkdownRenderer content={props.text} className={`${META} text-foreground`} enableFileReferences={false} />;
}

function SuggestionItem(props: {
  item: string;
  sent: boolean | undefined;
  draft: boolean | undefined;
  disabled: boolean;
  onDecide: (accepted: boolean) => void;
  testID?: string;
}) {
  return (
    <View testID={props.testID} class="flex-row items-start gap-2">
      <View class="min-w-0 flex-1 py-0.5"><ItemText text={props.item} /></View>
      {props.sent !== undefined ? (
        <Text class={cx("shrink-0 py-0.5 text-muted-foreground", MICRO)}>{t(props.sent ? "chat.leadDigest.accepted" : "chat.leadDigest.declined")}</Text>
      ) : (
        <View class="shrink-0 flex-row items-center gap-1">
          <Button
            testID={props.testID ? `${props.testID}-accept` : undefined}
            size="xs"
            variant={props.draft === true ? "default" : "chip"}
            pressed={props.draft === true}
            disabled={props.disabled}
            onPress={() => props.onDecide(true)}
            label={t("chat.leadDigest.accept")}
          />
          <Button
            testID={props.testID ? `${props.testID}-decline` : undefined}
            size="xs"
            variant={props.draft === false ? "default" : "chip"}
            pressed={props.draft === false}
            disabled={props.disabled}
            onPress={() => props.onDecide(false)}
            label={t("chat.leadDigest.decline")}
          />
        </View>
      )}
    </View>
  );
}

export function LeadDigestRow(props: LeadDigestRowProps) {
  const rules = () => props.draftRules ?? FALLBACK_RULES;
  const open = signal(false);
  const sending = signal(false);
  const stored = signal<DigestDraft>(rules().empty);
  const sentCards = signal<readonly SentCard[]>([]);
  let sendingNow = false;
  const part = (suffix: string) => (props.testID ? `${props.testID}-${suffix}` : undefined);
  const close = () => {
    open.set(false);
    sentCards.set([]);
  };

  const digestOf = memo(() => getLeadDigest(props.session ?? null));
  const hasItems = memo(() => {
    const digest = digestOf();
    if (!digest) return false;
    const replies = props.replies ?? NO_REPLIES;
    const draft = sending() ? stored() : rules().keepDigestItems(stored(), digest.questions, digest.suggestions);
    const questions = digest.questions.filter((item) => (
      !draft.sentAnswers.has(answeredQuestionKey(item)) && !replies.answered.has(answeredQuestionKey(item)) && !replies.answered.has(item.id) && !replies.answered.has(item.title)
    ));
    const news = digest.news.filter((item) => replies.lastOwnAt === null || item.at > replies.lastOwnAt);
    return questions.length + digest.suggestions.length + digest.tracks.length + news.length > 0;
  });

  return () => {
    const digest = digestOf();
    const sessionId = props.sessionId;
    const directory = props.directory;
    if (!digest || !sessionId || !directory || !hasItems()) return null;
    return untracked(() => render(digest, sessionId, directory));
  };

  function render(digest: NonNullable<ReturnType<typeof getLeadDigest>>, sessionId: string, directory: string): JSX.Element {
    const now = props.now ?? Date.now();
    const replies = props.replies ?? NO_REPLIES;
    const children = props.childrenById ?? NO_CHILDREN;

    const current = () => (sending() ? stored() : rules().keepDigestItems(stored(), digest.questions, digest.suggestions));
    const draft = (): Draft => current();
    const setDraft = (next: Draft) => stored.set({ ...current(), ...next });
    const sentSuggestions = () => merged(replies.suggestions, current().sentSuggestions);
    const openQuestions = () =>
      digest.questions.filter((item) => (
        !current().sentAnswers.has(answeredQuestionKey(item)) && !replies.answered.has(answeredQuestionKey(item)) && !replies.answered.has(item.id) && !replies.answered.has(item.title)
      ));
    const openSuggestions = () => digest.suggestions.filter((item) => !sentSuggestions().has(item));
    const news = digest.news.filter((item) => replies.lastOwnAt === null || item.at > replies.lastOwnAt);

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

    const send = (next: Draft) => {
      const toSend = replyOf(next);
      if (sendingNow || toSend.answers.length + toSend.suggestions.length === 0 || !props.sendLeadReply) return;
      const finishes = toSend.answers.length === openQuestions().length && toSend.suggestions.length === openSuggestions().length;
      const answeredCards = openQuestions().filter((item) => toSend.answers.some(({ id }) => id === item.id));
      const answeredKeys = answeredCards.map(answeredQuestionKey);
      sendingNow = true;
      sending.set(true);
      void props.sendLeadReply(sessionId, directory, toSend).then(() => {
        const latest = stored();
        stored.set({
          ...latest,
          sentAnswers: new Set([...latest.sentAnswers, ...answeredKeys]),
          sentSuggestions: new Map([...latest.sentSuggestions, ...toSend.suggestions.map(({ item, accepted }) => [item, accepted] as const)]),
        });
        if (open()) {
          sentCards.set([...sentCards(), ...answeredCards.map((item) => {
            const answer = next.answers.get(answeredQuestionKey(item));
            return { item, draft: { note: answer?.note ?? "", pick: answer?.pick, noteOnly: answer?.pick === undefined } };
          })]);
        }
        if (finishes) close();
        const declined = toSend.suggestions.filter((entry) => !entry.accepted).map((entry) => entry.item);
        if (declined.length > 0) {
          void props.dismissLeadSuggestions?.(sessionId, directory, declined).catch(() => toast.error(t("chat.leadDigest.dismissFailed")));
        }
      }, () => toast.error(t("chat.leadDigest.sendFailed"))).finally(() => {
        sendingNow = false;
        sending.set(false);
      });
    };
    const decide = (next: Draft) => {
      setDraft(next);
      if (rules().sendsOnLastChoice(next, openQuestions().map(answeredQuestionKey), openSuggestions())) send(next);
    };
    const pick = (key: string, option: string) => {
      const previous = draft().answers.get(key);
      decide({ ...draft(), answers: withEntry(draft().answers, key, { note: previous?.note ?? "", pick: option }) });
    };
    const answerWithNote = (key: string) => {
      const note = draft().answers.get(key)?.note ?? "";
      if (note.trim()) decide({ ...draft(), answers: withEntry(draft().answers, key, { note, noteOnly: true }) });
    };
    const reopen = (key: string) => {
      const note = draft().answers.get(key)?.note ?? "";
      setDraft({ ...draft(), answers: withEntry(draft().answers, key, { note, noteOpen: note !== "" }) });
    };
    const writeNote = (key: string, change: { note?: string; noteOpen?: boolean }) =>
      setDraft({ ...draft(), answers: withEntry(draft().answers, key, { note: "", ...draft().answers.get(key), ...change }) });
    const judge = (item: string, accepted: boolean) =>
      decide({ ...draft(), suggestions: withEntry(draft().suggestions, item, draft().suggestions.get(item) === accepted ? undefined : accepted) });
    const openChild = (child: LeadChild) => {
      close();
      snapshot(useSessionUIStore).setCurrentSession(child.session.id, child.session.directory ?? null);
    };

    const waiting = () => openQuestions().length;
    const stateSummary = (props.countTrackStates?.(digest.tracks.map((track) => (track.sessionId ? children.get(track.sessionId)?.state : null))) ?? [])
      .map(({ kind, count }) => t(STATE_SUMMARY_KEYS[kind], { count }))
      .join(", ");
    const firstTrack = digest.tracks[0];
    const firstLine = firstTrack ? [firstTrack.title, firstTrack.line].filter(Boolean).join(": ") : undefined;
    const summary = (stateSummary || (firstLine ?? news[0]?.text ?? openQuestions()[0]?.title ?? digest.suggestions[0] ?? "")).replace(/`/g, "");
    const staged = () => {
      const reply = replyOf(draft());
      return reply.answers.length + reply.suggestions.length;
    };

    const trigger: JSX.Element = (
      <View
        testID={props.testID}
        role="button"
        accessibilityState={{ expanded: open() }}
        class={cx("relative z-20 h-7 w-full min-w-0 shrink-0 flex-row items-center gap-1.5 px-4 text-muted-foreground hover:text-foreground", META)}
        onPress={() => (open() ? close() : open.set(true))}
      >
        <Icon name="arrow-right-s" class={cx("size-3.5 shrink-0 transition-transform", open() && "rotate-90 rtl:-rotate-90")} />
        {waiting() > 0 ? (
          <Text class="shrink-0 text-status-warning">
            {waiting() === 1 ? t("chat.leadDigest.needsYouOne") : t("chat.leadDigest.needsYouMany", { count: waiting() })}
          </Text>
        ) : null}
        {waiting() > 0 && summary ? <Text class="shrink-0 text-muted-foreground/50" accessibilityElementsHidden>·</Text> : null}
        <Text testID={part("summary")} class="min-w-0 flex-1 truncate whitespace-nowrap text-foreground" style={{ writingDirection: "auto" }}>{summary}</Text>
        <Text testID={part("age")} class="shrink-0 tabular-nums">{relativeTime(digest.updatedAt, now)}</Text>
      </View>
    );

    return (
      <Popover
        open={open()}
        onOpenChange={({ open: next, reason }) => {
          if (!next && reason === "backdropPress") return;
          if (!next) close();
          else open.set(true);
        }}
        closeOnPressOutside={false}
        placement="bottom"
        align="center"
        offset={2}
        popupClass={`${DROPDOWN_MENU_POPUP_CLASS} max-h-[60vh] w-[calc(100%-1.5rem)] flex-col`}
        popupStartingClass={DROPDOWN_MENU_POPUP_STARTING_CLASS}
        popupEndingClass={DROPDOWN_MENU_POPUP_ENDING_CLASS}
        trigger={trigger}
      >
        <View testID={part("popup")} class="min-h-0 flex-col">
          <ScrollableOverlay outerClass="min-h-0" fillContainer={false}>
            <View class="flex-col gap-3 px-4 py-3">
              {openQuestions().length + sentCards().length > 0 ? (
                <View testID={part("questions")} class="flex-col gap-1.5">
                  <SectionTitle waiting={openQuestions().length > 0}>{t("chat.leadDigest.needsYou")}</SectionTitle>
                  <View class="flex-col gap-2">
                    {openQuestions().map((item) => {
                      const key = answeredQuestionKey(item);
                      const answer = draft().answers.get(key);
                      if (answer && rules().isDecided(answer)) {
                        return <AnsweredQuestionCard item={item} draft={answer} disabled={sending()} onChange={() => reopen(key)} />;
                      }
                      return (
                        <LeadQuestionCard
                          item={item}
                          origin={item.sessionId ? children.get(item.sessionId)?.session.title : undefined}
                          age={relativeTime(item.at, now)}
                          draft={draft().answers.get(key)}
                          disabled={sending()}
                          onPick={(option: string) => pick(key, option)}
                          onNote={(note: string) => writeNote(key, { note })}
                          onOpenNote={() => writeNote(key, { noteOpen: true })}
                          onAnswerWithNote={() => answerWithNote(key)}
                        />
                      );
                    })}
                    {sentCards().map(({ item, draft: answer }) => <AnsweredQuestionCard item={item} draft={answer} disabled />)}
                  </View>
                </View>
              ) : null}
              {digest.suggestions.length > 0 ? (
                <View testID={part("suggestions")} class="flex-col gap-1">
                  <SectionTitle>{t("chat.leadDigest.suggestions")}</SectionTitle>
                  <View class="flex-col gap-1.5">
                    {digest.suggestions.map((item, index) => (
                      <SuggestionItem
                        testID={part(`suggestion-${index}`)}
                        item={item}
                        sent={sentSuggestions().get(item)}
                        draft={draft().suggestions.get(item)}
                        disabled={sending()}
                        onDecide={(accepted) => judge(item, accepted)}
                      />
                    ))}
                  </View>
                </View>
              ) : null}
              {digest.tracks.length > 0 ? (
                <View testID={part("tracks")} class="flex-col gap-1">
                  <SectionTitle>{t("chat.leadDigest.now")}</SectionTitle>
                  <View class="-mx-2 flex-col">
                    {digest.tracks.map((track) => (
                      <LeadTrackRow track={track} child={track.sessionId ? children.get(track.sessionId) : undefined} now={now} onOpen={openChild} />
                    ))}
                  </View>
                </View>
              ) : null}
              {news.length > 0 ? (
                <View testID={part("news")} class="flex-col gap-1">
                  <SectionTitle>{t("chat.leadDigest.news")}</SectionTitle>
                  <SimpleMarkdownRenderer content={news.map((item) => `- ${item.text}`).join("\n")} className={`${META} text-foreground`} enableFileReferences={false} />
                </View>
              ) : null}
            </View>
          </ScrollableOverlay>
          {openQuestions().length + openSuggestions().length > 0 ? (
            <View class="shrink-0 flex-row justify-end border-t border-interactive-border px-4 py-2">
              <Button testID={part("send")} size="xs" disabled={staged() === 0 || sending()} onPress={() => send(draft())} label={t("chat.leadDigest.send")} />
            </View>
          ) : null}
        </View>
      </Popover>
    );
  }
}
