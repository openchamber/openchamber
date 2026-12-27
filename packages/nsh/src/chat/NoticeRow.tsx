import { computed, signal, Text, View } from "nsh";
import type { JSX } from "nsh";

import { machinePlaceLabel } from "@/components/chat/machinePlaceLabel";
import { getReasoningSummary } from "@/components/chat/message/parts/reasoningPresentation";
import { sessionNoticeLine } from "@/components/chat/message/sessionNoticePresentation";
import { shellCommandOf } from "@/components/chat/message/shellCommandOf";
import { toSubagentToolPart } from "@/components/chat/message/timelineNoticeToolParts";
import { NAME_SLOT, readWake, WORKFLOW_REPORT_ICONS } from "@/components/chat/message/wake";
import { readShellCompletion } from "@/lib/opencode/background-shell";
import { readDispatchedSessionResult } from "@/lib/opencode/dispatched-session";
import { opencodeClient } from "@/lib/opencode/client";
import type { Message } from "@/lib/opencode/model";
import { readSessionNotice } from "@/lib/opencode/session-notices";
import { isRunningSubagentRunMessage, readSubagentRun } from "@/lib/opencode/subagent-run";
import { readShareAnswer } from "@/lib/share-pages/answer";
import { readWorkflowReport } from "@/lib/workflows/report";
import { useHasPairedMachines } from "@/hooks/useMachines";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { ChildOpensHere, openChildSession } from "../app/surfaces/open-child";
import { openUrl } from "../host/open-url";
import { t, translate } from "../lib/i18n";
import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { OpenChatLink } from "../ui/chat-external-link";
import { Icon } from "../ui/icon";
import type { IconName } from "../ui/icon";
import { ReasoningTimelineBlock } from "../ui/reasoning-part";
import { SessionNoticeBlock } from "../ui/session-notice-block";
import ToolPart from "../ui/tool-part";
import { META_TEXT, toolRowText } from "../ui/tool-row-text";
import type { Row } from "./rows";
import { RunActions, type RunRewind } from "./RunActions";
import { timelineMessage } from "./turns";

const LINE = "flex-row items-center gap-1.5 py-1.5 sm:py-1 ps-px";
const BODY = { markdownVariant: "assistant" as const, maxHeightClassName: "max-h-[60vh]" };

type Report = {
  text: string;
  title: string;
  name: string;
  icon: IconName;
  failed: boolean;
  expand: string;
  collapse: string;
  session?: string;
  place?: string;
};

function readReport(message: Message, pairedMachines: boolean): Report | undefined {
  const wake = readWake(message, translate);
  if (!wake) return undefined;
  const base = { title: wake.title, name: wake.name, icon: wake.icon, failed: wake.failed };
  const answer = { expand: t("chat.dispatchedSession.showAnswer"), collapse: t("chat.dispatchedSession.hideAnswer") };
  const details = { expand: t("chat.sessionNotice.showDetails"), collapse: t("chat.sessionNotice.hideDetails") };
  const dispatched = readDispatchedSessionResult(message);
  if (dispatched) {
    const { machine, chosenByAuto } = dispatched;
    const place = pairedMachines ? machinePlaceLabel(translate, machine?.name, chosenByAuto) : undefined;
    return { ...base, ...answer, text: dispatched.output, session: dispatched.sessionID, place };
  }
  const workflow = readWorkflowReport(message);
  if (workflow) {
    const labels = { expand: t("chat.workflow.report.show"), collapse: t("chat.workflow.report.hide") };
    return { ...base, ...labels, text: workflow.output, icon: WORKFLOW_REPORT_ICONS[workflow.state] };
  }
  const run = readSubagentRun(message);
  if (run) {
    const title = run.state === "running" ? t("chat.exchange.subagentFinished", { title: NAME_SLOT }) : wake.title;
    return { ...base, ...answer, title, text: run.output, session: run.childSessionID };
  }
  const share = readShareAnswer(message);
  if (share) {
    const summary = share.summary?.replace(/\s+/g, " ") ?? share.title.trim();
    const title = summary
      ? t("chat.sharePage.answer.title", { label: share.label, summary })
      : t("chat.sharePage.answer.titleUntitled", { label: share.label });
    return { ...base, title, name: "", text: share.output, expand: t("chat.sharePage.answer.show"), collapse: t("chat.sharePage.answer.hide") };
  }
  const shell = readShellCompletion(message);
  if (shell) return { ...base, ...details, text: `${shell.output}\n\n\`\`\`\`sh\n${shellCommandOf(message)}\n\`\`\`\`` };
  return undefined;
}

export function reportTitle(report: Pick<Report, "title" | "name" | "place">): JSX.Element {
  const [before, after] = report.title.split(NAME_SLOT);
  return (
    <>
      {after === undefined ? report.title : <Text>{before}<Text class="text-tools-title">{`\u2068${report.name}\u2069`}</Text>{after}</Text>}
      {report.place ? <Text class="text-muted-foreground">{`  ${report.place}`}</Text> : null}
    </>
  );
}

export function OpenSession(props: { onPress: () => void; testID: string }) {
  return (
    <View testID={props.testID} role="button" onPress={props.onPress}
      class="h-6 max-[1025px]:pointer-coarse:min-h-9 flex-row items-center gap-1.5 whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:text-foreground">
      <Icon name="external-link" class="size-3.5" />
      <Text class={META_TEXT}>{t("chat.dispatchedSession.open")}</Text>
    </View>
  );
}

function CompactionNotice(props: { message: Extract<Message, { role: "compaction" }>; testID: string }) {
  const { message, testID } = props;
  const running = message.status === "running";
  const failed = message.status === "failed";
  const summary = message.summary.trim();
  const title = t(running ? "chat.compaction.running" : failed ? "chat.compaction.failed" : "chat.compaction.completed");
  const icon = failed ? "error-warning" : "scissors";
  const tint = failed ? "text-status-error" : "text-tools-icon";
  return (
    <View class="pt-1">
      {running || summary ? (
        <ReasoningTimelineBlock testID={testID} text={summary} blockId={message.id} isStreaming={running} summaryOf={getReasoningSummary}
          presentation={{ ...BODY, icon, iconClassName: failed ? tint : undefined, title, expandLabel: t("chat.compaction.showSummary"), collapseLabel: t("chat.compaction.hideSummary") }} />
      ) : (
        <View testID={testID} class={LINE}>
          <Icon name={icon} class={`size-3.5 shrink-0 ${tint}`} />
          <Text class={`${toolRowText()} text-tools-description`}>{title}</Text>
        </View>
      )}
      {message.error ? <Text class={`${toolRowText()} ps-5 text-status-error`}>{message.error.message}</Text> : null}
    </View>
  );
}

export function NoticeRow(props: {
  row: () => Extract<Row, { kind: "notice" }>;
  openSession: (sessionId: string) => void;
  sessionID: () => string;
  directory: () => string;
  filePanelDirectory?: () => string;
  rewind?: RunRewind;
}) {
  const opensHere = ChildOpensHere();
  const openSubtask = (sessionId: string, label: string) => {
    if (opensHere) opensHere(sessionId);
    else openChildSession(props.filePanelDirectory?.() || props.directory(), sessionId, label, props.directory());
  };
  const expanded = signal(false);
  const message = computed(() => timelineMessage(props.row().notice));
  const run = computed(() => readSubagentRun(message()));
  const childStart = select(useGlobalSessionsStore, (state) => state.entityById.get(run()?.childSessionID ?? "")?.time.created);
  const pairedMachines = useHook(() => useHasPairedMachines());
  const openChatLink = OpenChatLink();
  const isMobile = select(useUIStore, (ui) => ui.isMobile);
  const subagentPart = computed(() => {
    const shown = message();
    const drawn = run();
    return drawn && !drawn.called && shown.role === "synthetic" ? toSubagentToolPart(shown, drawn, childStart() ?? shown.time.created) : null;
  });
  const content = computed((): JSX.Element => {
    if (subagentPart()) return null;
    const shown = message();
    const testID = `transcript-notice-${shown.id}`;
    const notice = readSessionNotice(shown);
    if (notice) return <SessionNoticeBlock notice={notice} blockId={shown.id} line={sessionNoticeLine(notice, translate, undefined)} openChatLink={openChatLink ?? undefined} openExternal={(url) => void openUrl(url)} testID={testID} />;
    if (shown.role === "compaction") return <CompactionNotice message={shown} testID={testID} />;
    const report = readReport(shown, pairedMachines());
    if (!report) return null;
    const { session } = report;
    return (
      <ReasoningTimelineBlock testID={testID} text={report.text} blockId={shown.id} summaryOf={getReasoningSummary}
        actions={session ? <OpenSession testID={`${testID}-open`} onPress={() => props.openSession(session)} /> : undefined}
        presentation={{ ...BODY, icon: report.icon, iconClassName: report.failed ? "text-status-error" : undefined, title: reportTitle(report), truncateTitle: "always", expandLabel: report.expand, collapseLabel: report.collapse }} />
    );
  });
  return (
    <View class={props.row().underPrompt ? "pb-2" : ""} style={{ paddingLeft: props.row().depth * 20 }}>
      <If when={subagentPart()}>
        {(part) => (
          <View testID={`transcript-notice-${message().id}`} class="group/subagent-run relative">
            <ToolPart part={part()} isExpanded={expanded()} onToggle={() => expanded.update((open) => !open)} isMobile={isMobile()} animateTailText={false}
              childSessionID={run()?.childSessionID} currentDirectory={props.directory()} openSubtask={openSubtask}
              stopSubagent={(request) => opencodeClient.stopSubagent({ ...request, sessionID: props.sessionID() })} />
            <If when={isRunningSubagentRunMessage(message().id) ? undefined : props.rewind}>
              {(rewind) => <RunActions messageId={message().id} rewind={rewind()} mobile={isMobile()} testID={`run-actions-${message().id}`} />}
            </If>
          </View>
        )}
      </If>
      {content()}
    </View>
  );
}
