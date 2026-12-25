import { computed, Text, View } from "nsh";
import type { JSX } from "nsh";
import { ToolOutput, Transcript as NativeTranscript } from "openchamber-native";
import { buildWritePreviewPatch } from "@/components/chat/message/parts/toolRow/toolChangeSummary";
import { parseOpenChamberEnvelope } from "@/components/chat/message/parts/openChamberToolEnvelope";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import type { ToolInput } from "@/lib/opencode/model";
import {
  isEditTool, isOpenChamberTool, isPatchTool, isQuestionTool, isShellTool, isSubagentTool, isTodoWriteTool, isWebSearchTool, isWriteTool, openChamberCallSummary, todoWriteItems,
} from "@/lib/opencode/tools";
import { parseWebSearchOutput, webSearchProviderOf } from "@/lib/opencode/websearch";
import { formatToolInput } from "@/lib/toolHelpers";

import { t } from "../lib/i18n";
import { askedQuestions, isJsonString } from "../lib/question-input";
import { questionAnswersForCall } from "../lib/question-output";
import { FormMarkdown } from "../ui/form-markdown";
import { SimpleMarkdownRenderer } from "../ui/markdown-renderer";
import { CHAT_LINE_HEIGHT } from "../ui/plain-diff-fallback";
import { DiffPreview } from "../ui/tool-row-diff-preview";
import { META_TEXT, TOOL_SURFACE_META_TEXT } from "../ui/tool-row-text";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import { ToolTodoList } from "../ui/tool-todo-list";
import { WebSearchResults } from "../ui/web-search-results";
import { readToolState } from "./activity-summary";
import type { Row } from "./rows";
import { ScriptBody } from "./ScriptBody";
import { scriptPart } from "./script-part";
import { StepResult } from "./StepResult";
import { subagentReport } from "./subagent-report";
import { useToolDiffMode } from "./tool-diff-rows";
import { toolOutputLanguage } from "./tool-output-language";

const META = META_TEXT;
const SCROLLED_META = TOOL_SURFACE_META_TEXT;
const MICRO = "text-[12px] leading-[17px]";
const PROSE = "text-[12.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[23px]";

function QuestionBody(props: { partId: string; completed: boolean }) {
  const state = computed(() => readToolState(NativeTranscript.toolState, props.partId));
  const answers = computed(() => props.completed
    ? questionAnswersForCall(state().metadata, state().input, NativeTranscript.copyableToolOutput(props.partId) ?? "", t("chat.htmlRender.unanswered")) ?? []
    : []);
  const questions = computed(() => askedQuestions(state().input));
  return () => {
    if (answers().length > 0) {
      return (
        <ToolScrollableSection maxHeightClass="max-h-[40vh]">
          <View class="gap-2">
            {answers().map(({ question, answer }) => (
              <View class="gap-0.5">
                <FormMarkdown content={question} size="micro" className="text-muted-foreground" />
                <Text class={`${SCROLLED_META} text-foreground whitespace-pre-wrap`}>{answer}</Text>
              </View>
            ))}
          </View>
        </ToolScrollableSection>
      );
    }
    if (questions().length === 0) return <Text class={`${META} text-muted-foreground`}>{t("chat.toolPart.awaitingResponse")}</Text>;
    return (
      <ToolScrollableSection maxHeightClass="max-h-[40vh]">
        <View class="gap-2">
          {questions().map((question) => (
            <View class="gap-0.5">
              {question.header ? <Text class={`${MICRO} text-muted-foreground`}>{question.header}</Text> : null}
              <FormMarkdown content={question.question} size="meta" className="text-foreground" />
              {question.options.length > 0 ? (
                <View class="flex-col items-start gap-1">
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
      </ToolScrollableSection>
    );
  };
}

function shownInput(tool: string, input: ToolInput | undefined): string {
  if (!input || Object.keys(input).length === 0) return "";
  if (isOpenChamberTool(tool) || isPatchTool(tool) || isEditTool(tool)) return "";
  return isJsonString(input.content) ? input.content : formatToolInput(input, tool);
}

const fileOf = (input: ToolInput | undefined): string | undefined =>
  [input?.filePath, input?.file_path, input?.path].find(isJsonString);

function CallInput(props: { text: string; tool: string; input: ToolInput | undefined }) {
  const mode = useToolDiffMode();
  const patch = isWriteTool(props.tool) ? buildWritePreviewPatch(fileOf(props.input), props.text) : undefined;
  return (
    <ToolScrollableSection maxHeightClass={patch ? "max-h-[50vh]" : "max-h-60"}>
      {patch ? <DiffPreview diff={patch} diffViewMode={mode()} plainLineHeight={CHAT_LINE_HEIGHT} /> : (
        <Text class="font-mono text-[12px] leading-[22px] text-muted-foreground select-text whitespace-pre-wrap break-words">
          {props.text}
        </Text>
      )}
    </ToolScrollableSection>
  );
}

function SubagentPrompt(props: { input: ToolInput | undefined }) {
  const prompt = props.input?.prompt;
  return isJsonString(prompt) && prompt.trim() ? (
    <ToolScrollableSection maxHeightClass="max-h-60">
      <Text class={`${PROSE} select-text whitespace-pre-wrap break-words text-muted-foreground`}>{prompt}</Text>
    </ToolScrollableSection>
  ) : null;
}

function CallError(props: { text: string | null | undefined }) {
  return (
    <>
      <Text class={`${META} font-medium text-muted-foreground`}>{t("chat.toolPart.error")}</Text>
      <Text class={`${META} rounded-xl bg-status-error-background p-2 text-status-error select-text whitespace-pre-wrap break-words`}>{props.text}</Text>
    </>
  );
}

export function TranscriptToolDetails(props: { row: Extract<Row, { kind: "tool" }>; sessionId: string; directory: string }) {
  const state = computed(() => readToolState(NativeTranscript.toolState, props.row.partId));
  return () => {
    const { partId, status, tool, target, subagent } = props.row;
    if (isSubagentTool(tool)) {
      const own = () => NativeTranscript.copyableToolOutput(partId);
      const report = (subagent?.stoppedByUser ? t("chat.toolPart.background.stoppedNotice") : subagent ? subagent.text : own())?.trim();
      return (
        <View class="gap-2">
          <SubagentPrompt input={state().input} />
          {subagent?.textUnknown ? null : status === "error" ? <View class="gap-1"><CallError text={report} /></View>
            : status !== "completed" ? null
            : report ? (
              <ToolScrollableSection>
                <SimpleMarkdownRenderer content={fenceUiBlocks(subagentReport(report))} singleTilde={false} variant="tool" directory={props.directory} uiBlocks />
              </ToolScrollableSection>
            ) : <Text class={`${SCROLLED_META} text-muted-foreground`}>{t("chat.toolPart.noOutputProduced")}</Text>}
        </View>
      );
    }
    const input = isQuestionTool(tool) ? "" : shownInput(tool, state().input);
    const given = input.trim() ? <CallInput text={input} tool={tool} input={state().input} /> : null;
    if (status === "error") return <View class="gap-1">{given}<CallError text={NativeTranscript.copyableToolOutput(partId)} /></View>;
    if (isQuestionTool(tool)) return <QuestionBody partId={partId} completed={status === "completed"} />;
    if (isTodoWriteTool(tool) && status === "completed") {
      const items = todoWriteItems(state().input);
      if (items?.length) return <ToolTodoList items={items} />;
    }
    if (isWriteTool(tool)) return given && status === "completed" ? <View class="pb-2">{given}</View> : given;
    const search = isWebSearchTool(tool) && status === "completed" ? parseWebSearchOutput(NativeTranscript.copyableToolOutput(partId) ?? "") : null;
    if (search) {
      return (
        <View class="gap-2">
          {given}
          <ToolScrollableSection maxHeightClass="max-h-[50vh]">
            <WebSearchResults testID={`tool-web-${partId}`} output={search} providerId={webSearchProviderOf(state().metadata)} />
          </ToolScrollableSection>
        </View>
      );
    }
    if (status === "completed" && openChamberCallSummary(tool, state().input)
      && parseOpenChamberEnvelope(NativeTranscript.copyableToolOutput(partId) ?? "")) {
      return <StepResult part={{ ...scriptPart(props.row, true), sessionID: props.sessionId }} directory={props.directory} />;
    }
    const nothingProduced = status === "completed" && !NativeTranscript.hasCopyableToolOutput(partId);
    return (
      <View class="gap-1">
        {given}
        {nothingProduced
          ? <Text class={`${SCROLLED_META} text-muted-foreground`}>{t("chat.toolPart.noOutputProduced")}</Text>
          : <ToolOutput partId={partId} language={toolOutputLanguage(tool, target)} plainSurface={!isShellTool(tool)} />}
      </View>
    );
  };
}

export function ScriptDetailsBody(props: { row: Extract<Row, { kind: "tool" }>; sessionId: string; directory: string; changes: JSX.Element; onInspect: () => void }) {
  const part = computed(() => ({ ...scriptPart(props.row, true), sessionID: props.sessionId }));
  return (
    <>
      <Each of={[part()]} key={(script) => script.id}>
        {(script) => <ScriptBody part={script()} directory={props.directory} changes={props.changes} onInspect={props.onInspect} />}
      </Each>
      <If when={props.row.script?.truncation}>
        {(truncation) => <Text class={`${META} break-words text-muted-foreground`}>{[t("chat.toolPart.outputTruncated"), truncation().outputPath].filter(Boolean).join(" ")}</Text>}
      </If>
      <If when={props.row.status === "error"}>
        <Text class={`${META} select-text whitespace-pre-wrap break-words text-status-error`}>{NativeTranscript.copyableToolOutput(props.row.partId)}</Text>
      </If>
    </>
  );
}
