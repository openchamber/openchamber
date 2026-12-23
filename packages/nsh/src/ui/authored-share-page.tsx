import { signal, Text, View } from "nsh";

import type { JsonValue } from "@/lib/opencode/model";
import type { SharePlanStep } from "@/share-document/page";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { Icon } from "./icon";
import type { IconName } from "./icon";
import { MarkdownContent } from "./markdown-renderer";
import { Textarea } from "./textarea";

export type ShareSend = ((data: JsonValue, summary: string) => Promise<void>) | null;

export type PlanComments = Readonly<Record<string, string>>;

export type SharedAnswer = { data: JsonValue; summary: string };

export type PlanCommentEntry = { stepId: string; text: string };

export type AuthoredAnswers = {
  maxReplyLength: number;
  messageAnswer: (reply: string) => SharedAnswer | null;
  sentReply: (sent: JsonValue | null) => string | null;
  planAnswer: (steps: readonly SharePlanStep[], comments: PlanComments) => { data: { comments: PlanCommentEntry[] }; summary: string };
  sentComments: (sent: JsonValue | null) => PlanCommentEntry[] | null;
};

export type MessageSharePageProps = {
  title: string;
  text: string;
  sent: JsonValue | null;
  send: ShareSend;
  answers?: AuthoredAnswers;
  testID?: string;
};

export type PlanSharePageProps = {
  title: string;
  steps: SharePlanStep[];
  sent: JsonValue | null;
  send: ShareSend;
  answers?: AuthoredAnswers;
  testID?: string;
};

const PLAN_COMMENT_MAX_LENGTH = 2_000;
const UI_LABEL = "text-[13.5px] leading-[20px]";
const SMALL = "text-[14px] leading-[20px]";

const part = (testID: string | undefined, name: string) => (testID ? `${testID}-${name}` : undefined);

function PageTitle(props: { title: string; testID?: string }) {
  return () =>
    props.title.trim() ? (
      <Text testID={props.testID} role="header" class="text-start text-[18px] leading-[28px] font-semibold text-foreground">
        {props.title}
      </Text>
    ) : null;
}

function sending(send: () => ShareSend) {
  const busy = signal(false);
  const error = signal<string | null>(null);
  const run = async (answer: SharedAnswer) => {
    const deliver = send();
    if (!deliver) return;
    busy.set(true);
    error.set(null);
    try {
      await deliver(answer.data, answer.summary);
    } catch (failure) {
      error.set(failure instanceof Error && failure.message ? failure.message : t("chat.uiBlock.sendFailed"));
    } finally {
      busy.set(false);
    }
  };
  return { busy, error, run };
}

function SendRow(props: {
  disabled: boolean;
  busy: boolean;
  error: string | null;
  onSend: () => void;
  label: string;
  icon?: IconName;
  testID?: string;
}) {
  return (
    <View class="items-start gap-1.5">
      <Button testID={props.testID} disabled={props.disabled || props.busy} onPress={props.onSend}>
        <Icon name={props.icon ?? "send-plane"} class="size-4" />
        <Text>{props.label}</Text>
      </Button>
      <Text
        testID={part(props.testID, "status")}
        accessibilityLiveRegion="polite"
        class={cx("min-h-5 text-status-error", SMALL)}
      >
        {props.error ?? ""}
      </Text>
    </View>
  );
}

function SentLine(props: { testID?: string }) {
  return (
    <View testID={props.testID} class={cx("flex-row items-center gap-1.5 text-status-success", SMALL)}>
      <Icon name="checkbox-circle" class="size-4" />
      <Text>{t("chat.uiBlock.sent")}</Text>
    </View>
  );
}

export function MessageSharePage(props: MessageSharePageProps) {
  const reply = signal("");
  const send = () => (props.answers ? props.send : null);
  const state = sending(send);
  const sentReply = () => props.answers?.sentReply(props.sent) ?? null;
  const answer = () => props.answers?.messageAnswer(reply()) ?? null;

  return (
    <View testID={props.testID} class="gap-4">
      <PageTitle testID={part(props.testID, "title")} title={props.title} />
      <View testID={part(props.testID, "text")}><MarkdownContent content={props.text} mode="static" settled directory="" /></View>
      {() => {
        const shown = sentReply();
        if (shown !== null) {
          return (
            <View testID={part(props.testID, "reply")} class="gap-2 rounded-xl bg-oc-tile px-4 py-3">
              <Text role="header" class={cx("text-muted-foreground", UI_LABEL)}>{t("shareDocument.message.replyLabel")}</Text>
              <Text class="whitespace-pre-wrap text-start text-foreground">{shown}</Text>
              <SentLine testID={part(props.testID, "sent")} />
            </View>
          );
        }
        if (!send()) return null;
        return (
          <View testID={part(props.testID, "form")} class="gap-2">
            <View class="gap-1.5">
              <Text class={cx("text-foreground", UI_LABEL)}>{t("shareDocument.message.replyLabel")}</Text>
              <Textarea
                testID={part(props.testID, "field")}
                value={reply()}
                fieldMinHeight={94}
                accessibilityLabel={t("shareDocument.message.replyLabel")}
                disabled={state.busy()}
                onChange={(next) => reply.set(next.slice(0, props.answers?.maxReplyLength ?? next.length))}
              />
            </View>
            <SendRow
              testID={part(props.testID, "send")}
              disabled={!answer()}
              busy={state.busy()}
              error={state.error()}
              label={t("chat.uiBlock.send")}
              onSend={() => {
                const ready = answer();
                if (ready) void state.run(ready);
              }}
            />
          </View>
        );
      }}
    </View>
  );
}

function PlanStep(props: {
  step: SharePlanStep;
  number: number;
  comment: string;
  editable: boolean;
  onComment: (text: string) => void;
  testID?: string;
}) {
  const open = signal(false);
  return (
    <View testID={props.testID} class="gap-1.5 rounded-xl bg-oc-tile px-4 py-3">
      <View class="min-w-0 flex-row gap-2">
        <Text class="shrink-0 font-medium tabular-nums text-muted-foreground">{`${props.number}.`}</Text>
        <Text class="min-w-0 flex-1 text-start font-medium text-foreground">{props.step.title}</Text>
      </View>
      {props.step.detail ? (
        <View testID={part(props.testID, "detail")}><MarkdownContent content={props.step.detail} mode="static" settled directory="" className="text-muted-foreground" /></View>
      ) : null}
      {() => {
        if (props.editable && (open() || props.comment)) {
          return (
            <Textarea
              testID={part(props.testID, "comment")}
              value={props.comment}
              accessibilityLabel={t("shareDocument.plan.commentLabel", { number: props.number })}
              onChange={(next) => props.onComment(next.slice(0, PLAN_COMMENT_MAX_LENGTH))}
            />
          );
        }
        if (props.editable) {
          return (
            <View class="flex-row">
              <Button testID={part(props.testID, "add")} variant="ghost" size="xs" class="text-muted-foreground" onPress={() => open.set(true)}>
                <Icon name="add" class="size-3.5" />
                <Text>{t("shareDocument.plan.addComment")}</Text>
              </Button>
            </View>
          );
        }
        return props.comment ? (
          <Text testID={part(props.testID, "sent-comment")} class="whitespace-pre-wrap border-s-2 border-interactive-border ps-3 text-start text-foreground">
            {props.comment}
          </Text>
        ) : null;
      }}
    </View>
  );
}

export function PlanSharePage(props: PlanSharePageProps) {
  const comments = signal<PlanComments>({});
  const send = () => (props.answers ? props.send : null);
  const state = sending(send);
  const sentComments = () => props.answers?.sentComments(props.sent) ?? null;
  const shown = (): PlanComments => {
    const sent = sentComments();
    return sent ? Object.fromEntries(sent.map(({ stepId, text }) => [stepId, text])) : comments();
  };
  const editable = () => sentComments() === null && send() !== null;
  const answer = () => props.answers?.planAnswer(props.steps, comments()) ?? null;
  const approves = () => (answer()?.data.comments.length ?? 0) === 0;

  return (
    <View testID={props.testID} class="gap-4">
      <PageTitle testID={part(props.testID, "title")} title={props.title} />
      {editable() ? <Text testID={part(props.testID, "hint")} class={cx("text-muted-foreground", SMALL)}>{t("shareDocument.plan.hint")}</Text> : null}
      <View testID={part(props.testID, "steps")} class="gap-2">
        {props.steps.map((step, index) => (
          <PlanStep
            testID={part(props.testID, `step-${step.id}`)}
            step={step}
            number={index + 1}
            comment={shown()[step.id] ?? ""}
            editable={editable() && !state.busy()}
            onComment={(text) => comments.set({ ...comments(), [step.id]: text })}
          />
        ))}
      </View>
      {sentComments()?.length === 0 ? (
        <Text testID={part(props.testID, "approved")} class={cx("text-foreground", SMALL)}>{t("shareDocument.plan.looksGood")}</Text>
      ) : null}
      {() => {
        if (sentComments() !== null) return <SentLine testID={part(props.testID, "sent")} />;
        if (!editable()) return null;
        return (
          <SendRow
            testID={part(props.testID, "send")}
            disabled={false}
            busy={state.busy()}
            error={state.error()}
            label={approves() ? t("shareDocument.plan.looksGood") : t("shareDocument.plan.sendFeedback")}
            icon={approves() ? "check" : "send-plane"}
            onSend={() => {
              const ready = answer();
              if (ready) void state.run(ready);
            }}
          />
        );
      }}
    </View>
  );
}
