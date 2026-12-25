import { cleanup, Image, signal, Text, View } from "nsh";

import { hasRightToLeftText } from "@/lib/i18n/textDirection";
import { openWorkflowQuestions, workflowQuestionPageId } from "@/lib/workflows/model";
import type { WorkflowQuestion, WorkflowRun } from "@/lib/workflows/model";

import { t } from "../lib/i18n";
import { Button } from "./button";
import { cx } from "./class-names";
import { FOCUS_FILL } from "./focus";
import { icons } from "./icons";
import { Icon } from "./icon";
import { Input } from "./input/input";
import { Radio } from "./radio";
import { toast } from "./toast";

export type WorkflowQuestionBlockProps = {
  run: WorkflowRun;
  answerWorkflowQuestion?: (run: WorkflowRun, answer: { key: string; choice: string | null; note: string }) => Promise<void>;
  testID?: string;
};

type QuestionFormProps = WorkflowQuestionBlockProps & { question: WorkflowQuestion };

const META = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";

function QuestionForm(props: QuestionFormProps) {
  const choice = signal<string | null>(null);
  const note = signal("");
  const sending = signal(false);
  const choices = () => props.question.choices ?? [];
  const ready = () => !sending() && (note().trim().length > 0 || (choices().length > 0 && choice() !== null));
  const inputLabel = () => choices().length > 0 ? t("chat.workflow.question.note") : t("chat.workflow.question.answer");
  const id = (part?: string) => props.testID ? `${props.testID}-${props.question.key}${part ? `-${part}` : ""}` : undefined;
  let mounted = true;
  cleanup(() => { mounted = false; });

  const send = async () => {
    if (!ready()) return;
    const answer = props.answerWorkflowQuestion;
    if (!answer) {
      toast.error(t("chat.workflow.question.failed"));
      return;
    }
    sending.set(true);
    try {
      await answer(props.run, { key: props.question.key, choice: choice(), note: note().trim() });
    } catch (error) {
      if (!mounted) return;
      toast.error(t("chat.workflow.question.failed"), { description: error instanceof Error ? error.message : undefined });
      sending.set(false);
    }
  };

  const select = (option: string | null) => {
    if (!sending()) choice.set(option);
  };

  const headingDirection = () => {
    const first = props.question.question.match(/\p{L}/u)?.[0];
    return first ? hasRightToLeftText(first) ? "rtl" : "ltr" : undefined;
  };

  return (
    <View
      nativeID={workflowQuestionPageId(props.run, props.question.key)}
      testID={id()}
      class="mt-2 w-full flex-col gap-1.5 rounded-lg bg-tile-inset px-2.5 py-2"
    >
      <View class="flex-row items-start gap-1.5" style={{ direction: headingDirection() }}>
        <Image src={icons.question} accessibilityElementsHidden class="mt-0.5 size-3.5 shrink-0 text-status-warning tint-current" />
        <Text class={`${META} min-w-0 shrink whitespace-pre-wrap break-words font-medium text-foreground`} style={{ writingDirection: "auto" }}>
          {props.question.question}
        </Text>
      </View>
      {choices().length > 0 ? (
        <View role="group" accessibilityLabel={props.question.question} testID={id("choices")} class="flex-col gap-0.5">
          <Each of={choices()} key={(option) => option}>
            {(option, index) => {
              const selected = () => choice() === option();
              return (
                <View
                  testID={id(`choice-${index()}`)}
                  role="button"
                  accessibilityLabel={option()}
                  accessibilityState={{ pressed: selected(), disabled: sending() }}
                  disabled={sending()}
                  onPress={() => select(selected() ? null : option())}
                  class={cx(
                    "max-[1025px]:pointer-coarse:min-h-9 w-full flex-row items-center gap-2 rounded px-1.5 py-1 text-start transition-colors hover:bg-interactive-hover/30",
                    FOCUS_FILL,
                    selected() && "bg-interactive-selection/20",
                  )}
                >
                  <Radio
                    testID={id(`radio-${index()}`)}
                    accessibilityLabel={option()}
                    checked={selected()}
                    disabled={sending()}
                    deselectable
                    onChange={() => select(selected() ? null : option())}
                  />
                  <Text
                    class={cx(`${META} min-w-0 shrink break-words`, selected() ? "font-medium text-foreground" : "text-foreground/80")}
                    style={{ writingDirection: "auto" }}
                  >
                    {option()}
                  </Text>
                </View>
              );
            }}
          </Each>
        </View>
      ) : null}
      <Input
        testID={id("input")}
        value={note()}
        disabled={sending()}
        label={inputLabel()}
        placeholder={inputLabel()}
        onChange={(value) => {
          if (!sending()) note.set(value);
        }}
        onSubmit={() => { void send(); }}
      />
      <View class="items-start">
        <Button
          testID={id("send")}
          size="sm"
          class={`px-2 ${FOCUS_FILL}`}
          disabled={!ready()}
          accessibilityLabel={t("chat.workflow.question.send")}
          onPress={() => { void send(); }}
        >
          <Icon name="send-plane" class="size-3.5 shrink-0" accessibilityElementsHidden />
          <Text>{t("chat.workflow.question.send")}</Text>
        </Button>
      </View>
    </View>
  );
}

export function WorkflowQuestionBlock(props: WorkflowQuestionBlockProps) {
  return (
    <Each of={openWorkflowQuestions(props.run)} key={(question) => workflowQuestionPageId(props.run, question.key)}>
      {(question) => (
        <QuestionForm run={props.run} question={question()} answerWorkflowQuestion={props.answerWorkflowQuestion} testID={props.testID} />
      )}
    </Each>
  );
}
