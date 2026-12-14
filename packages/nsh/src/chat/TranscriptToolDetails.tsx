import { computed, Text, View } from "nsh";
import { ToolOutput, Transcript as NativeTranscript } from "openchamber-native";
import { isQuestionTool, isSubagentTool, isTodoWriteTool, todoWriteItems } from "@/lib/opencode/tools";
import { formatToolInput } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { askedQuestions } from "../lib/question-input";
import { FormMarkdown } from "../ui/form-markdown";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import { ToolTodoList } from "../ui/tool-todo-list";
import { readToolState } from "./activity-summary";
import type { Row } from "./rows";
import { toolOutputLanguage } from "./tool-output-language";

const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const PROSE = "text-[12.5px] leading-[20px]";

function QuestionBody(props: { partId: string }) {
  const questions = computed(() => askedQuestions(readToolState(NativeTranscript.toolState, props.partId).input));
  return (
    <View class="gap-2">
      {questions().map((question) => (
        <View class="gap-0.5">
          {question.header ? <Text class={`${MICRO} text-muted-foreground`}>{question.header}</Text> : null}
          <FormMarkdown content={question.question} size="meta" className="text-foreground" />
          {question.options.length > 0 ? (
            <View class="mt-0.5 flex-col items-start gap-1">
              {question.options.map((option) => (
                <View class="max-w-full rounded-[6px] bg-tile-inset px-1.5 py-0.5">
                  <Text class={`${MICRO} text-muted-foreground`}>{option.label}</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>
      ))}
    </View>
  );
}

export function TranscriptToolDetails(props: { row: Extract<Row, { kind: "tool" }> }) {
  const state = computed(() => readToolState(NativeTranscript.toolState, props.row.partId));
  return () => {
    const { partId, status, tool, target, script } = props.row;
    if (status === "error") {
      return (
        <View class="gap-1">
          <Text class={`${META} font-medium text-muted-foreground`}>{t("chat.toolPart.error")}</Text>
          <Text class={`${META} rounded-xl bg-status-error-background p-2 text-status-error select-text whitespace-pre-wrap break-words`}>
            {NativeTranscript.copyableToolOutput(partId)}
          </Text>
        </View>
      );
    }
    if (isQuestionTool(tool) && status !== "completed") return <QuestionBody partId={partId} />;
    if (isTodoWriteTool(tool) && status === "completed") {
      const items = todoWriteItems(state().input);
      if (items?.length) return <ToolTodoList items={items} />;
    }
    if (isSubagentTool(tool)) {
      const prompt = state().input?.prompt;
      const report = NativeTranscript.copyableToolOutput(partId)?.trim();
      // A background launch receipt is control text, not a report from the child.
      const launchReceipt = state().metadata?.status === "running"
        && report?.startsWith("The subagent is working in the background (sessionID:");
      return (
        <ToolScrollableSection maxHeightClass="max-h-60" disableHorizontal>
          <View class="gap-2">
            {typeof prompt === "string" && prompt.trim()
              ? <Text class={`${PROSE} select-text whitespace-pre-wrap break-words text-muted-foreground`}>{prompt}</Text>
              : null}
            {report && !launchReceipt
              ? <FormMarkdown content={report} size="meta" />
              : <Text class={`${META} text-muted-foreground`}>{t("chat.toolPart.noOutputProduced")}</Text>}
          </View>
        </ToolScrollableSection>
      );
    }
    const search = tool === "grep" || tool === "glob";
    const input = search ? state().input : undefined;
    return (
      <View class="gap-1">
        {input ? (
          <Text class="font-mono text-[12px] leading-[18px] text-muted-foreground select-text whitespace-pre-wrap break-words">
            {formatToolInput(input, tool)}
          </Text>
        ) : null}
        <ToolOutput partId={partId} language={toolOutputLanguage(tool, target)} plainSurface={search} />
        {script?.truncation ? (
          <Text class={`${META} mt-1 text-muted-foreground`}>
            {`${t("chat.toolPart.outputTruncated")}${script.truncation.outputPath ? ` — ${script.truncation.outputPath}` : ""}`}
          </Text>
        ) : null}
      </View>
    );
  };
}
