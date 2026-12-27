import { computed, effect, signal, Text, View } from "nsh";
import type { JSX, TextStyle } from "nsh";
import { z } from "zod";
import { fenceUiBlocks } from "@/components/chat/uiBlocks/taggedBlocks";
import type { ToolPopupContent } from "@/components/chat/message/types";
import { hasOpenChamberView, isLeadToolAction, parseOpenChamberEnvelope, secretRowView } from "@/components/chat/message/parts/openChamberToolEnvelope";
import { opencodeCallSucceeded, opencodeToolVerb, parseOpencodeToolResult } from "@/components/chat/message/parts/opencodeToolResult";
import type { DiffPatchEntry } from "@/components/chat/message/parts/toolDiffUtils";
import type { getToolDiagnosticSection } from "@/components/chat/message/parts/toolRow/toolDiagnostics";
import { getRelativePath } from "@/components/chat/message/parts/toolRow/toolPaths";
import { resolveGuestToolInputCode } from "@/lib/guests/tool-presentation";
import type { GuestToolRule } from "@/lib/guests/tool-presentation";
import type { ToolPart, ToolState } from "@/lib/opencode/model";
import type { askedQuestions } from "@/lib/opencode/questionInput";
import {
  executeOutputTruncation, executeScript, executeToolCalls, isEditTool, isExecuteTool, isFileChangeTool,
  isOpenChamberTool, isPatchTool, isQuestionTool, isShellTool, isSubagentTool, isTodoWriteTool,
  isWriteTool, openChamberCallSummary, todoWriteItems,
} from "@/lib/opencode/tools";
import type { parseWebSearchOutput } from "@/lib/opencode/websearch";
import { toAbsoluteFilePath } from "@/lib/path-utils";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "./button";
import type { GuestCardOpener } from "./guest-tool-card";
import { cx } from "./class-names";
import { CommandOutput } from "./command-output";
import { DiffViewToggle } from "./diff-view-toggle";
import type { DiffViewMode } from "./diff-view-toggle";
import { MessageFilesDisplay } from "./file-attachment";
import { FormMarkdown } from "./form-markdown";
import { HighlightedCode } from "./highlighted-code";
import { Icon } from "./icon";
import { LeadToolOutput } from "./lead-tool-output";
import { SimpleMarkdownRenderer } from "./markdown-renderer";
import { OpenChamberToolOutput } from "./open-chamber-tool-output";
import { OpencodeToolOutput } from "./opencode-tool-output";
import { PlainDiffFallback } from "./plain-diff-fallback";
import { renderPathLikeGitChanges } from "./tool-path-rendering";
import { Field, QuietAction } from "./tool-result-parts";
import { coerceToText, formatInputForDisplay } from "./tool-renderers";
import { DiffPreview } from "./tool-row-diff-preview";
import { ToolScrollableSection } from "./tool-scrollable-section";
import { ToolScrollableTextOutput } from "./tool-scrollable-text-output";
import { ToolTodoList } from "./tool-todo-list";
import { META_TEXT, PROSE_META_TEXT, TOOL_SURFACE_META_TEXT } from "./tool-row-text";
import { Tooltip } from "./tooltip";
import { WebSearchResults } from "./web-search-results";
import { t } from "../lib/i18n";
import { formatNumberToLocaleString } from "../lib/i18n/intl";
import { getToolDiffPreviewText, isToolDiffPreviewOversized } from "../lib/tool-diff-preview-limit";

type ResolvedDiff = DiffPatchEntry & { firstChangedLine?: number };

export type ToolExpandedContentData = {
  output?: string;
  streamedOutput?: string;
  diffs?: readonly ResolvedDiff[];
  diagnostics?: ReturnType<typeof getToolDiagnosticSection>;
  writePreview?: string;
  questions?: ReturnType<typeof askedQuestions>;
  answers?: readonly { question: string; answer: string }[];
  subagentText?: string;
  webSearchOutput?: ReturnType<typeof parseWebSearchOutput>;
  webSearchProvider?: string | null;
};

type FileTarget = { directory: string; absolutePath: string; relativePath: string; line?: number; patch: string };
type HeaderActionsSlot = (render: () => JSX.Element) => () => void;

export type ToolExpandedContentProps = {
  part: ToolPart;
  state: ToolState;
  currentDirectory: string;
  isExpanded: boolean;
  onShowPopup?: (content: ToolPopupContent) => void;
  presentation: GuestToolRule | null;
  opener?: GuestCardOpener | null;
  headerActionsSlot: HeaderActionsSlot | null;
  delegateHeaderTooltips?: boolean;
  data?: ToolExpandedContentData;
  openFile?: (target: FileTarget) => void;
  openDiff?: (target: FileTarget) => void;
  checkProgram?: (text: string) => void;
  testID?: string;
};

type ScrollOptions = {
  maxHeightClass?: string;
  class?: string;
  outerClass?: string;
  disableHorizontal?: boolean;
  followKey?: string;
};

const META = META_TEXT;
const SCROLLED_META = TOOL_SURFACE_META_TEXT;
const MICRO = "text-[12px] leading-[17px]";
const INPUT = "self-start font-mono text-[12px] leading-[22px] text-muted-foreground";
const CALL_NAME = "self-start font-mono text-[12px] leading-[18px] text-muted-foreground";
const TOOL_INPUT = "rounded-xl bg-syntax-background";
const TRANSPARENT_CODE: TextStyle = { backgroundColor: "transparent", padding: 0, lineHeight: 22 };
const OVERSIZED_PATCH_HUNK = /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m;
const stringValue = z.string();
const integer = (value: number) => formatNumberToLocaleString(value, "en-US", { useGrouping: false });
const partId = (id: string | undefined, suffix: string) => id ? `${id}-${suffix}` : undefined;

function ToolError(props: { error: string; testID?: string }) {
  return (
    <View testID={props.testID} class="gap-1">
      <Text class={cx(META, "font-medium text-muted-foreground")}>{t("chat.toolPart.error")}</Text>
      <Text class={cx(META, "p-2 rounded-xl bg-status-error-background text-status-error")}>{props.error}</Text>
    </View>
  );
}

function InputCode(props: { code: string; language: string; preserveLineEndings?: boolean }) {
  return (
    <View style={{ direction: "ltr" }}>
      <HighlightedCode language={props.language} code={props.code} style={{ backgroundColor: "transparent" }} codeStyle={TRANSPARENT_CODE} wrap preserveLineEndings={props.preserveLineEndings} />
    </View>
  );
}

export function ToolExpandedContent(props: ToolExpandedContentProps) {
  const preferredMode = (): DiffViewMode => useUIStore((state) => state.diffLayoutPreference) === "side-by-side" ? "side-by-side" : "unified";
  const diffViewMode = signal(preferredMode());
  const showRawToolAnswer = signal(false);
  const tool = () => props.part.tool;
  const metadata = () => "metadata" in props.state ? props.state.metadata : undefined;
  const input = () => props.state.input;
  const isStreamingBash = () => isShellTool(tool()) && props.state.status === "running";
  const rawOutput = () => props.data?.output ?? ("output" in props.state ? props.state.output : undefined)
    ?? (isShellTool(tool()) ? stringValue.safeParse(metadata()?.output).data : undefined) ?? "";
  const output = () => isStreamingBash() ? props.data?.streamedOutput ?? rawOutput() : rawOutput();
  const diffs = () => props.data?.diffs ?? [];
  const diagnostics = () => props.data?.diagnostics;
  const defaultDiff = () => props.data?.writePreview;
  const hasDelegatedHeader = () => diffs().length === 1 && props.headerActionsSlot !== null;
  const guestReplaces = () => Boolean(props.presentation?.output && props.presentation.output !== "auto" && output().trim());
  const envelope = computed(() => props.state.status === "completed" && openChamberCallSummary(tool(), input()) ? parseOpenChamberEnvelope(rawOutput()) : null);
  const opencodeResult = computed(() => {
    const verb = opencodeToolVerb(tool());
    return verb && opencodeCallSucceeded(props.part) ? parseOpencodeToolResult(verb.tool, rawOutput()) : null;
  });
  const todos = computed(() => isTodoWriteTool(tool()) && props.state.status === "completed" ? todoWriteItems(input()) ?? [] : []);
  const snippet = computed(() => resolveGuestToolInputCode(props.presentation?.inputCode, input()));
  const shouldRenderResult = () => (props.state.status === "completed" && "output" in props.state) || (isShellTool(tool()) && output().trim().length > 0);
  const writes = () => isWriteTool(tool());
  const error = () => props.state.status === "error" ? coerceToText(props.state.error) : undefined;

  const preferredModeForPart = computed(() => ({ key: props.part.id, mode: preferredMode() }));
  effect(() => { diffViewMode.set(preferredModeForPart().mode); });
  effect(() => {
    if (isSubagentTool(tool())) props.checkProgram?.(rawOutput());
  });

  const scroll = (suffix: string, children: JSX.Element, options: ScrollOptions = {}) => (
    <ToolScrollableSection testID={partId(props.testID, suffix)} {...options}>{children}</ToolScrollableSection>
  );

  const rawToggle = () => (
    <QuietAction
      testID={partId(props.testID, "raw-toggle")}
      icon="code-box"
      label={t(showRawToolAnswer() ? "chat.toolPart.openchamber.raw.hide" : "chat.toolPart.openchamber.raw.show")}
      onClick={() => showRawToolAnswer.set(!showRawToolAnswer())}
    />
  );

  const rawToggleLine = () => <View class="items-start pb-px">{rawToggle()}</View>;

  const actionTarget = (entry: ResolvedDiff): FileTarget => {
    const directory = props.currentDirectory;
    const absolutePath = toAbsoluteFilePath(directory, entry.filePath ?? entry.title);
    return { directory, absolutePath, relativePath: getRelativePath(absolutePath, directory), line: entry.firstChangedLine, patch: entry.patch };
  };

  const openFile = (entry: ResolvedDiff) => {
    const target = actionTarget(entry);
    if (props.openFile) props.openFile(target);
    else useUIStore.getState().openContextFileAtLine(target.directory, target.absolutePath, target.line ?? 1, 1);
  };

  const openDiff = (entry: ResolvedDiff) => {
    const target = actionTarget(entry);
    const ui = useUIStore.getState();
    if (props.openDiff) props.openDiff(target);
    else if (ui.isMobile) ui.navigateToDiff(target.relativePath);
    else ui.openContextDiff(target.directory, target.relativePath);
  };

  const buttons = (entry: ResolvedDiff, delegateTooltip = false) => {
    const id = partId(props.testID, `diff-${entry.id}`);
    const action = (suffix: string, label: string, icon: "file-edit" | "git-pull-request", press: () => void) => {
      const button = <Button testID={partId(id, suffix)} variant="ghost" size="icon" class="size-6 shrink-0 text-muted-foreground hover:text-foreground" accessibilityLabel={label} onPress={press}><Icon name={icon} class="size-3.5" /></Button>;
      return delegateTooltip ? button : <Tooltip content={<Text>{label}</Text>}>{button}</Tooltip>;
    };
    return (
      <>
        {entry.renderMode === "diff" ? <DiffViewToggle testID={partId(id, "mode")} mode={diffViewMode()} onModeChange={diffViewMode.set} iconClassName="size-3.5" /> : null}
        {action("file", t("chat.toolPart.openFileAtFirstChange"), "file-edit", () => openFile(entry))}
        {action("changes", t("chat.toolPart.openFileDiff"), "git-pull-request", () => openDiff(entry))}
      </>
    );
  };

  effect(() => {
    const slot = props.headerActionsSlot;
    const entry = diffs()[0];
    if (!slot || !entry || !props.isExpanded || !hasDelegatedHeader() || !shouldRenderResult() || guestReplaces() || !isFileChangeTool(tool())) return;
    return slot(() => buttons(entry, props.delegateHeaderTooltips));
  });

  const renderDiagnostics = () => {
    const section = diagnostics();
    if (!section) return null;
    return (
      <View testID={partId(props.testID, "diagnostics")} class="gap-2 rounded-xl bg-status-error-background p-2">
        <Text class={cx(SCROLLED_META, "font-medium text-status-error")}>{t("chat.toolPart.lspErrors")}</Text>
        <View class="gap-1">
          <View class="min-w-0 flex-row items-center gap-1">{renderPathLikeGitChanges(section.displayPath, false)}</View>
          {section.diagnostics.map((diagnostic, index) => (
            <View testID={partId(props.testID, `diagnostic-${index}`)} class="min-w-0 flex-row items-start gap-2 rounded-md bg-tile-inset px-2 py-1">
              <Text class={cx(MICRO, "shrink-0 text-status-error")}>{`[${integer(diagnostic.line)}:${integer(diagnostic.character)}]`}</Text>
              <Text class={cx(SCROLLED_META, "min-w-0 flex-1 text-foreground")}>{diagnostic.message}</Text>
            </View>
          ))}
          {section.remaining > 0 ? <Text class={cx(MICRO, "text-muted-foreground")}>{t("chat.toolPart.moreErrors", { count: section.remaining })}</Text> : null}
        </View>
      </View>
    );
  };

  const question = () => {
    const answers = props.state.status === "completed" && output() ? props.data?.answers ?? [] : [];
    if (answers.length > 0) return scroll("answers", (
      <View class="gap-2">
        {answers.map(({ question, answer }, index) => (
          <View testID={partId(props.testID, `answer-${index}`)} class="gap-0.5">
            <FormMarkdown content={question} size="micro" className="text-muted-foreground" />
            <Text class={cx(SCROLLED_META, "text-foreground")}>{answer}</Text>
          </View>
        ))}
      </View>
    ), { maxHeightClass: "max-h-[40vh]" });
    if (props.state.status === "error") return <ToolError error={coerceToText(props.state.error)} testID={partId(props.testID, "error")} />;
    const questions = props.data?.questions ?? [];
    return questions.length > 0 ? scroll("questions", (
      <View class="gap-2">
        {questions.map((entry, index) => (
          <View testID={partId(props.testID, `question-${index}`)} class="gap-0.5">
            {entry.header ? <Text class={cx(MICRO, "text-muted-foreground")}>{entry.header}</Text> : null}
            <FormMarkdown content={entry.question} size="meta" className="text-foreground" />
            {entry.options.length > 0 ? (
              <View class="items-start gap-1">
                {entry.options.map((option, optionIndex) => (
                  <Text testID={partId(props.testID, `question-${index}-option-${optionIndex}`)} class={cx(MICRO, "max-w-full rounded bg-tile-inset px-1.5 py-0.5 text-muted-foreground")}>{option.label}</Text>
                ))}
              </View>
            ) : null}
          </View>
        ))}
      </View>
    ), { maxHeightClass: "max-h-[40vh]" }) : <Text class={cx(META, "text-muted-foreground")}>{t("chat.toolPart.awaitingResponse")}</Text>;
  };

  const scrolledOutput = (forced: boolean) => (
    <ToolScrollableTextOutput
      output={coerceToText(output())} part={props.part} metadata={metadata()} input={input()}
      presentation={forced ? props.presentation : undefined} opener={forced ? props.opener : undefined} onShowPopup={forced ? props.onShowPopup : undefined}
      isStreaming={!forced && isStreamingBash()}
    />
  );

  const result = () => {
    if (guestReplaces()) return scroll("guest-output", scrolledOutput(true));
    if (isQuestionTool(tool())) return question();
    if (isSubagentTool(tool()) && rawOutput()) return scroll("subagent", (
      <View class="w-full min-w-0">
        <SimpleMarkdownRenderer content={fenceUiBlocks(props.data?.subagentText ?? output())} singleTilde={false} variant="tool" onShowPopup={props.onShowPopup} uiBlocks />
      </View>
    ));
    const entries = diffs();
    if (isFileChangeTool(tool()) && (entries.length > 0 || diagnostics())) return scroll("diffs", (
      <View class="gap-3">
        {entries.map((entry) => (
          <View testID={partId(props.testID, `diff-${entry.id}`)} class="w-full min-w-0">
            {hasDelegatedHeader() ? null : (
              <View class="mb-1 min-w-0 flex-row items-center gap-1 py-1">
                <View class={cx(SCROLLED_META, "min-w-0 flex-1 font-medium text-muted-foreground")}>{renderPathLikeGitChanges(entry.title)}</View>
                {buttons(entry)}
              </View>
            )}
            {entry.renderMode === "diff" ? <DiffPreview diff={entry.patch} diffViewMode={diffViewMode()} /> : <PlainDiffFallback diff={entry.patch} />}
          </View>
        ))}
        {renderDiagnostics()}
      </View>
    ), { outerClass: "pe-0" });
    if (writes()) return null;

    if (todos().length > 0) return (
      <ToolTodoList items={todos()} testID={partId(props.testID, "todos")}
        itemTestID={(index) => partId(props.testID, `todo-${index}`)} />
    );

    const web = props.data?.webSearchOutput;
    if (web) return scroll("web", <WebSearchResults output={web} providerId={props.data?.webSearchProvider ?? null} />, { maxHeightClass: "max-h-[50vh]" });

    const parsed = opencodeResult();
    const envelopeValue = envelope();
    if (parsed && !showRawToolAnswer()) return scroll("opencode", <OpencodeToolOutput class="gap-2" result={parsed} rawToggle={rawToggle()} />);

    const secret = showRawToolAnswer() ? null : secretRowView(envelopeValue);
    if (secret) {
      const ran = envelopeValue?.action === "secret.run";
      return scroll("secret", (
        <View class="gap-2">
          {secret.output ? <CommandOutput output={secret.output} language="text" />
            : secret.file ? <Field label={t("chat.toolPart.openchamber.field.file")}>{secret.file}</Field>
            : ran ? <Text class={cx(SCROLLED_META, "text-muted-foreground")}>{t("chat.toolPart.noOutputProduced")}</Text> : null}
          {rawToggleLine()}
        </View>
      ), { maxHeightClass: ran ? "max-h-[46vh]" : "max-h-60" });
    }

    if (envelopeValue && !showRawToolAnswer()) {
      if (!envelopeValue.ok && envelopeValue.errorMessage) return scroll("openchamber-error", (
        <View class="gap-1.5"><Text class={cx(SCROLLED_META, "text-status-error")}>{envelopeValue.errorMessage}</Text>{rawToggleLine()}</View>
      ));
      if (hasOpenChamberView(envelopeValue)) {
        const directory = props.currentDirectory;
        const isMobile = useUIStore((state) => state.isMobile);
        return scroll("openchamber", (
          <View class="gap-2">
            {isLeadToolAction(envelopeValue.action)
              ? <LeadToolOutput envelope={envelopeValue} input={input()} directory={directory} isMobile={isMobile} rawToggle={rawToggle()} />
              : <OpenChamberToolOutput envelope={envelopeValue} part={props.part} input={input()} directory={directory} isMobile={isMobile} onShowPopup={props.onShowPopup} rawToggle={rawToggle()} />}
          </View>
        ));
      }
    }

    if (output().trim()) return scroll("output", (
      (envelopeValue || parsed) && showRawToolAnswer() ? <View class="gap-2">{rawToggleLine()}{scrolledOutput(false)}</View> : scrolledOutput(false)
    ), { maxHeightClass: isShellTool(tool()) ? "max-h-[46vh]" : undefined, followKey: isStreamingBash() ? output() : undefined });
    return scroll("empty-output", <Text class={cx(SCROLLED_META, "text-muted-foreground")}>{t("chat.toolPart.noOutputProduced")}</Text>, { maxHeightClass: "max-h-60" });
  };

  const renderExecute = () => {
    const script = executeScript(input());
    const calls = executeToolCalls(metadata());
    return (
      <View class="gap-2">
        {script ? scroll("script", <InputCode code={script} language="javascript" />, { maxHeightClass: "max-h-60" }) : null}
        {calls.length > 0 ? (
          <View class="gap-1">
            <Text class={cx(SCROLLED_META, "font-medium text-muted-foreground")}>{t("chat.toolPart.scriptCalls")}</Text>
            <View role="list" class="gap-0.5">
              {calls.map((call, index) => (
                <View testID={partId(props.testID, `call-${index}`)} class="min-w-0 flex-row items-baseline gap-2">
                  <Text class={cx(CALL_NAME, "shrink-0", call.status === "error" && "text-status-error")}>{call.tool}</Text>
                  {call.status && call.status !== "completed" && call.status !== "error" ? <Text class={cx(MICRO, "shrink-0 text-muted-foreground")}>{call.status}</Text> : null}
                  {call.input ? <Text class={cx(SCROLLED_META, "truncate text-muted-foreground")}>{call.input}</Text> : null}
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>
    );
  };

  return () => {
    const inputCode = snippet();
    const isExecute = isExecuteTool(tool());
    const truncation = isExecute ? executeOutputTruncation(metadata()) : null;
    const hidesInput = props.presentation?.hideInputPreview || isOpenChamberTool(tool()) || todos().length > 0
      || (opencodeResult() && !showRawToolAnswer()) || isPatchTool(tool()) || isEditTool(tool()) || isExecute
      || (writes() && shouldRenderResult() && !guestReplaces() && diffs().some((entry) =>
        entry.renderMode === "diff" || (isToolDiffPreviewOversized(entry.patch) && OVERSIZED_PATCH_HUNK.test(getToolDiffPreviewText(entry.patch)))));
    const content = stringValue.safeParse(input().content);
    const inputText = hidesInput || Object.keys(input()).length === 0 ? ""
      : content.success && !(isShellTool(tool()) && stringValue.safeParse(input().command).success)
        ? content.data : formatInputForDisplay(input(), tool());
    const writePreview = writes() && inputText.trim() ? defaultDiff() : undefined;
    const files = props.state.status === "completed" ? props.state.attachments ?? [] : [];
    const errorText = error();
    return (
      <View testID={props.testID} class="relative gap-2">
        {inputCode ? scroll("input-code", <InputCode {...inputCode} preserveLineEndings />, { maxHeightClass: "max-h-60" }) : null}
        {isQuestionTool(tool()) ? result() : (
          <>
            {isExecute ? renderExecute() : null}
            {inputText.trim() ? scroll("input", writePreview
              ? <DiffPreview diff={writePreview} diffViewMode={diffViewMode()} />
              : <Text class={isSubagentTool(tool()) ? cx(PROSE_META_TEXT, "text-muted-foreground") : INPUT}>{inputText}</Text>,
             { maxHeightClass: writePreview && props.isExpanded ? "max-h-[50vh]" : "max-h-60", class: TOOL_INPUT }) : null}
            {shouldRenderResult() ? (
              <View>
                {result()}
                {truncation ? <Text class={cx(META, "mt-1 text-muted-foreground")}>{`${t("chat.toolPart.outputTruncated")}${truncation.outputPath ? ` — ${truncation.outputPath}` : ""}`}</Text> : null}
              </View>
            ) : null}
            {errorText !== undefined ? <ToolError error={errorText} testID={partId(props.testID, "error")} /> : null}
          </>
        )}
        {files.length > 0 ? <MessageFilesDisplay files={files} onShowPopup={props.onShowPopup} compact className="mt-0" /> : null}
      </View>
    );
  };
}
