import { computed, signal, Text, View } from "nsh";

import { hasOpenChamberView, isLeadToolAction, parseOpenChamberEnvelope, secretRowView } from "@/components/chat/message/parts/openChamberToolEnvelope";
import { opencodeCallSucceeded, opencodeToolVerb, parseOpencodeToolResult } from "@/components/chat/message/parts/opencodeToolResult";
import { formatSchedule } from "@/components/session/scheduledTaskSchedule";
import type { ToolPart } from "@/lib/opencode/model";
import { isShellTool, openChamberCallSummary } from "@/lib/opencode/tools";
import { formatQuotaResetLabel, formatQuotaRowValue, formatWindowLabel } from "@/lib/quota";
import { openWorkflowRunInPanel } from "@/lib/workflows/panel";
import { useSessionWorkflowRuns, useWorkflowRunsStore } from "@/lib/workflows/store";
import { useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { CommandOutput } from "../ui/command-output";
import { LeadToolOutput } from "../ui/lead-tool-output";
import { OpenChamberToolOutput, type OpenChamberToolOutputProps } from "../ui/open-chamber-tool-output";
import { OpencodeToolOutput } from "../ui/opencode-tool-output";
import { Field, OpenSession, QuietAction } from "../ui/tool-result-parts";
import { capToolOutputText, detectLanguageFromOutput, formatEditOutput } from "../ui/tool-renderers";
import { TOOL_SURFACE_META_TEXT } from "../ui/tool-row-text";
import { ToolScrollableSection } from "../ui/tool-scrollable-section";
import { ToolScrollableTextOutput } from "../ui/tool-scrollable-text-output";
import { runLook } from "../ui/workflow-run-look";
import { callImages } from "./call-images";

const META = TOOL_SURFACE_META_TEXT;

function WorkflowRuns(props: { sessionId: string }) {
  useHook(() => useSessionWorkflowRuns(props.sessionId));
  return null;
}

function OpenChamberAnswer(props: Omit<OpenChamberToolOutputProps, "isMobile">) {
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const timeFormat = select(useUIStore, (state) => state.timeFormatPreference);
  const quotaDisplay = select(useQuotaStore, (state) => state.displayMode);
  const runs = select(useWorkflowRunsStore, (state) => state.bySession);
  const openSession = OpenSession();
  return () => isLeadToolAction(props.envelope.action)
    ? <LeadToolOutput envelope={props.envelope} input={props.input} directory={props.directory} isMobile={isMobile()} rawToggle={props.rawToggle} />
    : (
      <>
        {props.envelope.action.startsWith("workflow.") ? <WorkflowRuns sessionId={props.part.sessionID} /> : null}
        <OpenChamberToolOutput
          envelope={props.envelope} part={props.part} input={props.input} directory={props.directory} isMobile={isMobile()} rawToggle={props.rawToggle}
          images={callImages}
          formatSchedule={(schedule) => formatSchedule(schedule, translate)}
          quotaDisplayMode={quotaDisplay()}
          formatQuotaResetLabel={(resetAt, formatted, providerId) => formatQuotaResetLabel(resetAt ?? null, formatted, timeFormat(), providerId) || null}
          formatQuotaRowValue={(window, percent) => formatQuotaRowValue(window, percent, translate)}
          formatWindowLabel={formatWindowLabel}
          workflowRunLook={runLook}
          workflowRunDirectory={(sessionId, runId) => runs()[sessionId]?.runs.find((run) => run.id === runId)?.directory}
          openWorkflowRunInPanel={(directory, sessionId, runId) => { void openWorkflowRunInPanel(directory, sessionId, runId); }}
          openSession={openSession ?? undefined}
        />
      </>
    );
}

export function StepResult(props: { part: ToolPart; directory: string }) {
  const raw = signal(false);
  const output = computed(() => (props.part.state.status === "completed" ? props.part.state.output : ""));
  const envelope = computed(() => (openChamberCallSummary(props.part.tool, props.part.state.input) ? parseOpenChamberEnvelope(output()) : null));
  const opencode = computed(() => {
    const verb = opencodeToolVerb(props.part.tool);
    return verb && opencodeCallSucceeded(props.part) ? parseOpencodeToolResult(verb.tool, output()) : null;
  });
  const toggle = () => (
    <QuietAction icon="code-box" label={t(raw() ? "chat.toolPart.openchamber.raw.hide" : "chat.toolPart.openchamber.raw.show")} onClick={() => raw.set(!raw())} />
  );
  const lone = () => <View class="pb-0.5">{toggle()}</View>;
  const nothing = () => <Text class={`${META} text-muted-foreground`}>{t("chat.toolPart.noOutputProduced")}</Text>;
  return () => {
    const answer = envelope();
    const result = opencode();
    if (result && !raw()) return <ToolScrollableSection><View class="gap-2"><OpencodeToolOutput result={result} rawToggle={toggle()} /></View></ToolScrollableSection>;
    const secret = raw() ? null : secretRowView(answer);
    if (secret) {
      const ran = answer?.action === "secret.run";
      return (
        <ToolScrollableSection maxHeightClass={ran ? "max-h-[46vh]" : "max-h-60"}>
          <View class="gap-2">
            {secret.output ? <CommandOutput output={secret.output} language="text" />
              : secret.file ? <Field label={t("chat.toolPart.openchamber.field.file")}>{secret.file}</Field>
                : ran ? nothing() : null}
            {lone()}
          </View>
        </ToolScrollableSection>
      );
    }
    if (answer && !raw()) {
      if (!answer.ok && answer.errorMessage) return (
        <ToolScrollableSection>
          <View class="gap-1.5">
            <Text class={`${META} select-text whitespace-pre-wrap break-words text-status-error`}>{answer.errorMessage}</Text>
            {lone()}
          </View>
        </ToolScrollableSection>
      );
      if (hasOpenChamberView(answer)) return (
        <ToolScrollableSection>
          <View class="gap-2">
            <OpenChamberAnswer envelope={answer} part={props.part} input={props.part.state.input} directory={props.directory} rawToggle={toggle()} />
          </View>
        </ToolScrollableSection>
      );
    }
    if (!output().trim()) return <ToolScrollableSection maxHeightClass="max-h-60">{nothing()}</ToolScrollableSection>;
    const metadata = "metadata" in props.part.state ? props.part.state.metadata : undefined;
    const { tool, state: { input } } = props.part;
    const rendered = isShellTool(tool) ? capToolOutputText(output()) : formatEditOutput(capToolOutputText(output()), tool, metadata);
    const text = <ToolScrollableTextOutput output={output()} renderedOutput={rendered} outputLanguage={isShellTool(tool) ? "bash" : detectLanguageFromOutput(rendered, tool, input)}
      part={props.part} metadata={metadata} input={input} />;
    return <ToolScrollableSection>{(answer || result) && raw() ? <View class="gap-2">{lone()}{text}</View> : text}</ToolScrollableSection>;
  };
}
