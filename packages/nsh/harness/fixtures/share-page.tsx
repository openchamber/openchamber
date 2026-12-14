import { host, keymap, Storage, View } from "nsh";

import type { JsonValue } from "@/lib/opencode/model";
import type { SharePlanStep } from "@/share-document/page";

import { t } from "../../src/lib/i18n";
import { SharePage } from "../../src/ui/share-page";
import type { Locale } from "../../src/lib/i18n";
import type { AuthoredAnswers, PlanCommentEntry, PlanComments } from "../../src/ui/authored-share-page";
import { sharePageStateOf } from "../../src/ui/share-page.states";

const record = (value: JsonValue | null): Record<string, JsonValue> | null =>
  value !== null && value === Object(value) && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;

const answers: AuthoredAnswers = {
  maxReplyLength: 8_000,
  messageAnswer: (reply: string) => {
    const text = reply.trim();
    return text ? { data: { reply: text }, summary: text } : null;
  },
  sentReply: (sent: JsonValue | null) => {
    const reply = record(sent)?.reply;
    return reply === String(reply) ? String(reply) : null;
  },
  planAnswer: (steps: readonly SharePlanStep[], comments: PlanComments) => {
    const commented = steps.flatMap((step, index) => {
      const text = comments[step.id]?.trim();
      return text ? [{ stepId: step.id, text, number: index + 1 }] : [];
    });
    const [first] = commented;
    const summary = !first ? t("shareDocument.plan.looksGood")
      : commented.length === 1 ? t("shareDocument.plan.summaryOne", { step: first.number, excerpt: first.text })
        : t("shareDocument.plan.summaryMany", { count: commented.length, steps: commented.map(({ number }) => number).join(", "), excerpt: first.text });
    return { data: { comments: commented.map(({ stepId, text }) => ({ stepId, text })) }, summary };
  },
  sentComments: (sent: JsonValue | null) => {
    const list = record(sent)?.comments;
    if (!Array.isArray(list)) return null;
    return list.flatMap((entry): PlanCommentEntry[] => {
      const fields = record(entry);
      const stepId = fields?.stepId;
      const text = fields?.text;
      return stepId === String(stepId) && text === String(text) ? [{ stepId: String(stepId), text: String(text) }] : [];
    });
  },
};

export function SharePageFixture() {
  const state = sharePageStateOf(String(host.params.state ?? ""));
  const localeListeners = new Set<(locale: Locale) => void>();
  const answerListeners = new Set<(answer: JsonValue) => void>();
  keymap.bind("ctrl+l", () => { for (const listener of localeListeners) listener("uk"); }, { when: "always", overFocused: true });
  keymap.bind("ctrl+r", () => { for (const listener of answerListeners) listener({ reply: "Answer from the viewer." }); }, { when: "always", overFocused: true });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width }}>
      <SharePage
        testID={state.id}
        page={state.page}
        initialLocale={state.locale}
        answers={answers}
        subscribeLocale={(listener) => {
          localeListeners.add(listener);
          return () => { localeListeners.delete(listener); };
        }}
        subscribeAnswer={(listener) => {
          answerListeners.add(listener);
          if (state.sent !== undefined) listener(state.sent);
          return () => { answerListeners.delete(listener); };
        }}
        submit={async (data, summary) => {
          if (state.failure) throw new Error("Send failed.");
          await Storage.setItem("share-answer", JSON.stringify({ data, summary }));
        }}
      />
    </View>
  );
}
