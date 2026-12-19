import type { SessionNoticeLine } from "@/components/chat/message/sessionNoticePresentation";
import type { IconName } from "@/components/icon/icons";
import type { I18nKey, I18nParams } from "@/lib/i18n";
import type { Message, Metadata } from "@/lib/opencode/model";
import type { CodemodeNotice, SessionNotice } from "@/lib/opencode/session-notices";
import type { SessionReportWake } from "./session-notice-block";

type Translate = (key: I18nKey, params?: I18nParams) => string;
type NoticeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  notice: SessionNotice;
  line: (t: Translate) => SessionNoticeLine;
};

const ERROR = "text-[var(--status-error)]";
const WARNING = "text-[var(--status-warning)]";
const NAME_SLOT = "\u0000";
export const noticeUrl = "https://github.com/acme/app/pull/7";
const plain = (icon: IconName, title: string, iconClass?: string): SessionNoticeLine => ({ mode: "plain", icon, title, iconClass });
const folded = (icon: IconName, title: string, text: string, group: "basic" | "page" | "wait" | "lead" = "basic", iconClass?: string): SessionNoticeLine => ({
  mode: "folded", icon, title, text, group, iconClass,
});
const state = (id: string, notice: SessionNotice, line: NoticeState["line"], width = 380, direction: NoticeState["direction"] = "ltr"): NoticeState => ({
  id, notice, line, width, direction,
});

const pulled = {
  kind: "pull-request",
  url: noticeUrl,
  number: 7,
  events: ["checks-failed", "activity"],
  failedChecks: ["lint", "unit"],
  authors: ["bob"],
  text: '<openchamber-pull-request url="https://github.com/acme/app/pull/7" number="7">\nA check failed.\n</openchamber-pull-request>',
} satisfies SessionNotice;

export const linkedNotice = state("notice-pr", pulled, (t) => ({
  mode: "link",
  icon: "git-pull-request",
  iconClass: ERROR,
  title: t("chat.sessionNotice.pullRequest.title", { number: 7 }),
  description: `${t("chat.sessionNotice.pullRequest.checksFailedNames", { names: "lint, unit" })} · ${t("chat.sessionNotice.pullRequest.activityNames", { names: "bob" })}`,
  url: noticeUrl,
}));

const pageEnvelope = '<openchamber-page-answer call="call_1" outcome="answered">\n...\n</openchamber-page-answer>';
const codeEnvelope = '<background-result kind="codemode" id="cm_1" state="completed">\n{"exitCode":0,"output":"a\\nb"}\n</background-result>';
const code = (fields: Partial<CodemodeNotice> = {}): CodemodeNotice => ({
  kind: "codemode", jobID: "cm_1", state: "completed", output: "", text: codeEnvelope, ...fields,
});

const shell = code({ signal: "SIGKILL", shell: { output: "partial", killed: "timeout", fullOutputPath: "/tmp/out.log", tail: "Logs: done" } });
const shellText = (t: Translate) => `\`\`\`text\n${[
  "partial", t("chat.sessionNotice.codemode.signal", { signal: "SIGKILL" }),
  t("chat.sessionNotice.codemode.killed", { reason: "timeout" }),
  t("chat.sessionNotice.codemode.fullOutput", { path: "/tmp/out.log" }), "Logs: done",
].join("\n\n")}\n\`\`\``;

export const noticeStates: readonly NoticeState[] = [
  linkedNotice,
  { ...linkedNotice, id: "notice-pr-narrow", width: 190 },
  state("notice-pr-unreadable", { ...pulled, events: ["unreadable"] }, (t) => ({
    mode: "link", icon: "git-pull-request", iconClass: WARNING, url: noticeUrl,
    title: t("chat.sessionNotice.pullRequest.title", { number: 7 }), description: t("chat.sessionNotice.pullRequest.unreadable"),
  })),
  state("notice-pr-queue", { ...pulled, events: ["queue-removed"], queueRemovalReason: "A new commit arrived" }, (t) => ({
    mode: "link", icon: "git-pull-request", url: noticeUrl,
    title: t("chat.sessionNotice.pullRequest.title", { number: 7 }),
    description: t("chat.sessionNotice.pullRequest.queueRemovedWithReason", { reason: "A new commit arrived" }),
  })),
  state("notice-timer", { kind: "extension-wait", subject: "Timer", outcome: "fired", summary: "Elapsed", timerMinutes: 5, text: "Elapsed" },
    (t) => plain("timer", t("chat.waits.timerFired", { minutes: 5 }))),
  state("notice-script-wait", { kind: "extension-wait", subject: "Script", outcome: "fired", summary: "The file appeared", scriptMinutes: 2, text: "The file appeared" },
    (t) => folded("timer", t("chat.waits.script", { minutes: 2 }), "The file appeared", "wait")),
  state("notice-wait-ended", { kind: "extension-wait", subject: "Review update", outcome: "ended", summary: "The thread closed", text: "The thread closed" },
    () => folded("timer", "Review update", "The thread closed", "wait", WARNING)),
  state("notice-page-answer", { kind: "page-answer", title: "Schema", outcome: "answered", summary: "B", details: '```json\n"b"\n```', text: pageEnvelope },
    (t) => folded("survey", t("chat.sessionNotice.pageAnswer.answered", { title: "Schema", summary: "B" }), '```json\n"b"\n```', "page")),
  state("notice-page-declined", { kind: "page-answer", title: "Schema", outcome: "declined", summary: "", details: "", text: pageEnvelope },
    (t) => plain("survey", t("chat.sessionNotice.pageAnswer.declined", { title: "Schema" }))),
  state("notice-page-error", { kind: "page-answer", title: "نموذج خطة الإصدار", outcome: "ui-not-drawn", summary: "", details: "The preview did not load", text: pageEnvelope },
    (t) => folded("error-warning", t("chat.sessionNotice.pageAnswer.notDrawn", { title: "نموذج خطة الإصدار" }), "The preview did not load", "page", ERROR), 200, "rtl"),
  state("notice-handover", { kind: "lead-handover", title: "Release review", text: "Release review" },
    (t) => plain("lead", t("chat.sessionNotice.leadHandover", { title: "Release review" }))),
  state("notice-lead-answer", { kind: "lead-answer", answers: [{ question: "Ready?", answer: "Yes", note: "After checks" }], suggestions: [], text: "Yes" },
    (t) => plain("survey", t("chat.sessionNotice.leadAnswer", { question: "Ready?", answer: "Yes · After checks" }))),
  state("notice-lead-multiple", {
    kind: "lead-answer", answers: [{ question: "Ready?", answer: "Yes", note: "After checks" }],
    suggestions: [{ item: "Verify the build", accepted: true }, { item: "Ship now", accepted: false }], text: "Reply",
  }, (t) => folded("survey", t("chat.sessionNotice.leadReply"), [
    "- Ready?\n  **Yes**\n  After checks",
    `- Verify the build\n  **${t("chat.leadDigest.accepted")}**`,
    `- Ship now\n  **${t("chat.leadDigest.declined")}**`,
  ].join("\n"), "lead")),
  state("notice-code-done", code({ exitCode: 0, output: "```text\nline 1\nline 2\n```" }),
    (t) => folded("braces", t("chat.sessionNotice.codemode.completed"), "```text\nline 1\nline 2\n```")),
  state("notice-code-exit", code({ exitCode: 1, output: "```text\nFAIL\n```" }),
    (t) => folded("error-warning", t("chat.sessionNotice.codemode.completedExit", { code: 1 }), "```text\nFAIL\n```", "basic", ERROR)),
  state("notice-code-signal", shell,
    (t) => folded("error-warning", t("chat.sessionNotice.codemode.completedSignal", { signal: "SIGKILL" }), shellText(t), "basic", ERROR)),
  state("notice-code-signal-only", code({ signal: "SIGTERM", shell: { output: "partial" } }),
    (t) => folded("error-warning", t("chat.sessionNotice.codemode.completedSignal", { signal: "SIGTERM" }), `\`\`\`text\npartial\n\n${t("chat.sessionNotice.codemode.signal", { signal: "SIGTERM" })}\n\`\`\``, "basic", ERROR)),
  state("notice-code-killed", code({ shell: { output: "", killed: "daemon stopped" } }),
    (t) => folded("error-warning", t("chat.sessionNotice.codemode.completedKilled"), `\`\`\`text\n${t("chat.sessionNotice.codemode.killed", { reason: "daemon stopped" })}\n\`\`\``, "basic", ERROR)),
  state("notice-code-failed", code({ state: "error", output: "```text\nTypeError: boom\n```" }),
    (t) => folded("error-warning", t("chat.sessionNotice.codemode.failed"), "```text\nTypeError: boom\n```", "basic", ERROR)),
  state("notice-code-stopped", code({ state: "cancelled", output: "```text\nInterrupted\n```" }),
    (t) => folded("close-circle", t("chat.sessionNotice.codemode.stopped"), "```text\nInterrupted\n```")),
  state("notice-code-empty", code(), (t) => plain("braces", t("chat.sessionNotice.codemode.completed"))),
  state("notice-code-empty-shell", code({ exitCode: 0, shell: { output: "" } }), (t) => plain("braces", t("chat.sessionNotice.codemode.completed"))),
  state("notice-plugin", { kind: "plugin", label: "Plugin updated", text: "**Installed** version 2" }, () => folded("information", "Plugin updated", "**Installed** version 2")),
  state("notice-restart", { kind: "restart", text: "The runtime is back" }, (t) => folded("information", t("chat.sessionNotice.restart"), "The runtime is back")),
  state("notice-command-failed", { kind: "command-failed", command: "collect-notes", text: "Command was not found" }, (t) =>
    folded("error-warning", t("chat.sessionNotice.commandFailed", { command: "collect-notes" }), "Command was not found", "basic", ERROR)),
  state("notice-moved", { kind: "moved", folder: "/repo/another-worktree/", text: "Working directory changed" }, (t) =>
    folded("information", t("chat.sessionNotice.moved", { folder: "another-worktree" }), "Working directory changed")),
  state("notice-moved-unknown", { kind: "moved", folder: null, text: "Working directory changed" }, (t) =>
    folded("information", t("chat.sessionNotice.movedUnknown"), "Working directory changed")),
];

type ReportState = {
  id: string;
  report: Message;
  wake?: (t: Translate) => SessionReportWake;
  absent?: boolean;
};

const message = (id: string, metadata: Metadata, text: string): Message => ({
  id, sessionID: "ses_parent", role: "synthetic", metadata, text, time: { created: 1 },
});
const report = (id: string, metadata: Metadata, source: string, wake: NonNullable<ReportState["wake"]>, output = "Checked the draft.\n\n**Ready** for review."): ReportState => ({
  id, wake, report: message(id, { source, ...metadata }, `<${source}>\n${output}\n</${source}>`), absent: output.length === 0,
});
const child = { sessionID: "ses_child", title: "Review the release" };

export const reportStates: readonly ReportState[] = [
  { id: "report-unknown", report: message("report-unknown", {}, "No report"), absent: true },
  report("report-completed", { ...child, state: "completed" }, "openchamber-session", (t) =>
    ({ icon: "chat-ai-3", title: t("chat.dispatchedSession.completed", { title: NAME_SLOT }), name: child.title, failed: false })),
  report("report-waiting", { ...child, state: "completed", status: "waiting", wakesLead: true }, "openchamber-session", (t) =>
    ({ icon: "time", title: t("chat.dispatchedSession.waiting", { title: NAME_SLOT }), name: child.title, failed: false })),
  report("report-decision", { ...child, state: "completed", status: "needs-decision" }, "openchamber-session", (t) =>
    ({ icon: "question", title: t("chat.dispatchedSession.needsDecision", { title: NAME_SLOT }), name: child.title, failed: false })),
  report("report-failed", { sessionID: "ses_child", state: "completed", status: "failed" }, "openchamber-session", (t) =>
    ({ icon: "error-warning", title: t("chat.dispatchedSession.failedUntitled"), name: "", failed: true })),
  report("report-cancelled", { ...child, state: "cancelled" }, "openchamber-session", (t) =>
    ({ icon: "close-circle", title: t("chat.dispatchedSession.cancelled", { title: NAME_SLOT }), name: child.title, failed: false })),
  report("report-empty", { ...child, state: "completed" }, "openchamber-session", (t) =>
    ({ icon: "chat-ai-3", title: t("chat.dispatchedSession.completed", { title: NAME_SLOT }), name: child.title, failed: false }), ""),
  ...([
    ["completed", "flow-chart"],
    ["failed", "error-warning"],
    ["stopped", "stop"],
    ["declined", "close-circle"],
  ] as const).map(([status, icon]) => report(
    `report-workflow-${status}`, { runId: "run_fixture", name: "Draft review", state: status }, "openchamber-workflow",
    (t) => ({ icon, title: t(`chat.workflow.report.${status}`, { name: NAME_SLOT }), name: "Draft review", failed: status === "failed" }),
  )),
];
