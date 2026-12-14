import { View } from "nsh";

import type { JsonValue } from "@/lib/opencode/model";

import { t } from "../../src/lib/i18n";
import { MessageSharePage, PlanSharePage } from "../../src/ui/authored-share-page";
import type { AuthoredAnswers, PlanCommentEntry } from "../../src/ui/authored-share-page";
import { authoredSharePageStates, SHARE_SEND_FAILURE } from "../../src/ui/authored-share-page.states";
import { probe } from "../probe";

const record = (value: JsonValue | null): Record<string, JsonValue> | null =>
  value !== null && value === Object(value) && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : null;

const EXCERPT_LENGTH = 200;

const answerExcerpt = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  const characters = Array.from(flat);
  return characters.length > EXCERPT_LENGTH ? `${characters.slice(0, EXCERPT_LENGTH - 1).join("").trimEnd()}…` : flat;
};

const answers: AuthoredAnswers = {
  maxReplyLength: 8_000,
  messageAnswer: (reply) => {
    const text = reply.trim();
    return text ? { data: { reply: text }, summary: answerExcerpt(text) } : null;
  },
  sentReply: (sent) => {
    const reply = record(sent)?.reply;
    return reply === String(reply) ? String(reply) : null;
  },
  planAnswer: (steps, comments) => {
    const commented = steps.flatMap((step, index) => {
      const text = comments[step.id]?.trim();
      return text ? [{ stepId: step.id, text, number: index + 1 }] : [];
    });
    const [first] = commented;
    const summary = !first ? t("shareDocument.plan.looksGood")
      : commented.length === 1 ? t("shareDocument.plan.summaryOne", { step: first.number, excerpt: answerExcerpt(first.text) })
        : t("shareDocument.plan.summaryMany", { count: commented.length, steps: commented.map(({ number }) => number).join(", "), excerpt: answerExcerpt(first.text) });
    return { data: { comments: commented.map(({ stepId, text }) => ({ stepId, text })) }, summary };
  },
  sentComments: (sent) => {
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

export function AuthoredSharePageFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {authoredSharePageStates.map((state) => {
        const send = state.canSend
          ? async (_data: JsonValue, summary: string) => {
            probe(`${state.id}:send:${summary}`)();
            if (state.sendResult === "fail") throw new Error(SHARE_SEND_FAILURE);
            if (state.sendResult === "pending") await new Promise<void>(() => undefined);
          }
          : null;
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            {state.page === "message" ? (
              <MessageSharePage testID={state.id} title={state.title} text={state.text ?? ""} sent={state.sent} send={send} answers={answers} />
            ) : (
              <PlanSharePage testID={state.id} title={state.title} steps={state.steps ?? []} sent={state.sent} send={send} answers={answers} />
            )}
          </View>
        );
      })}
    </View>
  );
}
