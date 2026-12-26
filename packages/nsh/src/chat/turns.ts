import type { MessageShell, PartShell } from "openchamber-native";
import { z } from "zod";

import { createRunTracker, reportFoldOf } from "@/components/chat/lib/runningStep";
import { createNoticeTurnSplitter, isBackgroundReportEntry, isSkippedTimelineRole, isTurnOpeningNotice } from "@/components/chat/lib/timelineRoles";
import { isInvisibleText } from "@/lib/invisibleText";
import { readContextPart } from "@/lib/messages/contextParts";
import { isLeadBoundary } from "@/lib/leadConversation";
import type { Message, ToolPart } from "@/lib/opencode/model";
import { readSessionNotice } from "@/lib/opencode/session-notices";
import { keepCommandSubagentReports, readSubagentRun } from "@/lib/opencode/subagent-run";
import type { SubagentReport } from "./subagent-outcome";
import { isSubagentTool } from "@/lib/opencode/tools";
export type StepNotice = { messageId: string; at: "before" | "after"; notice: MessageShell };

export type Turn = {
  id: string;
  user: MessageShell | null;
  hiddenPrompt?: boolean;
  assistant: MessageShell[];
  opening?: MessageShell;
  waiting?: MessageShell[];
  inSteps?: StepNotice[];
  shell?: MessageShell;
  loose?: MessageShell;
};

const isLone = (turn: Turn): boolean => turn.shell !== undefined || turn.loose !== undefined;

const json = z.record(z.string(), z.json());
const recordSchema = z.object({
  role: z.string().optional().catch(undefined),
  text: z.string().catch(""),
  description: z.string().optional().catch(undefined),
  metadata: json.optional().catch(undefined),
  created: z.number().optional().catch(undefined),
  time: z.object({ created: z.number() }).optional().catch(undefined),
  status: z.enum(["running", "completed", "failed"]).catch("completed"),
  reason: z.enum(["auto", "manual"]).catch("manual"),
  summary: z.string().catch(""),
  error: z.object({ type: z.string(), message: z.string() }).optional().catch(undefined),
});

const messages = new WeakMap<MessageShell, Message>();

export const UNKNOWN_TIME = Number.MAX_SAFE_INTEGER;

function noticeMessage(shell: MessageShell): Message {
  const base = { id: shell.id, sessionID: "" };
  const record = shell.notice ? recordSchema.safeParse(JSON.parse(shell.notice)).data : undefined;
  const time = { created: (record?.created ?? record?.time?.created ?? shell.created) || UNKNOWN_TIME };
  if (record?.role === "compaction") {
    return { ...base, role: "compaction", time, reason: record.reason, status: record.status, summary: record.summary, error: record.error };
  }
  if (record?.role === "system") return { ...base, role: "system", time, text: record.text, description: record.description, metadata: record.metadata };
  return { ...base, role: "synthetic", pending: shell.waiting ? true : undefined, time, text: record?.text ?? "", description: record?.description, metadata: record?.metadata };
}

const finishSchema = z.enum(["stop", "length", "tool-calls", "content-filter", "error", "unknown"]);
const errorSchema = z.object({ type: z.string(), message: z.string() }).catch({ type: "unknown", message: "" });

function turnMessage(shell: MessageShell): Message {
  const base = { id: shell.id, sessionID: "" };
  const time = { created: shell.created, completed: shell.completed ?? undefined };
  switch (shell.role) {
    case "user":
      return { ...base, role: "user", time };
    case "shell":
      return { ...base, role: "shell", time, shellID: shell.id, command: "", status: shell.completed == null ? "running" : "exited" };
    case "idle":
      return { ...base, role: "idle", time, outcome: "succeeded" };
    default:
      return {
        ...base, role: "assistant", time, agent: shell.agent ?? "", providerID: shell.providerId ?? "", modelID: shell.modelId ?? "",
        finish: shell.finish ? finishSchema.catch("unknown").parse(shell.finish) : undefined,
        error: shell.error ? errorSchema.parse(JSON.parse(shell.error)) : undefined,
      };
  }
}
export function timelineMessage(shell: MessageShell): Message {
  const known = messages.get(shell);
  if (known) return known;
  const message = shell.role === "notice" ? noticeMessage(shell) : turnMessage(shell);
  messages.set(shell, message);
  return message;
}

export const drawMessageAs = (shell: MessageShell, message: Message): void => { messages.set(shell, message); };

const shownText = (part: PartShell) => part.hasVisibleText ?? (part.preview == null || !isInvisibleText(part.preview));
const isComment = (shell: MessageShell, message: Message): boolean => message.role === "synthetic"
  && (shell.notice == null || Boolean(readContextPart({ type: "text", metadata: message.metadata })));

export const isHiddenPrompt = (message: MessageShell): boolean =>
  message.role === "user" && !message.promptOriginSessionId && !message.parts.some((part) => part.kind !== "text" || shownText(part));
export const movesTurnBounds = (message: MessageShell): boolean =>
  (message.role !== "user" && message.role !== "assistant") || isHiddenPrompt(message);
export function splitTurns(shells: readonly MessageShell[]): Turn[] {
  const turns: Turn[] = [];
  let current: Turn | undefined;
  let pending: MessageShell[] = [];
  let afterContext = false;
  const splitAtNotice = createNoticeTurnSplitter();
  const run = createRunTracker((step: MessageShell) => timelineMessage(step));
  const open = (turn: Turn) => {
    turns.push(turn);
    current = turn;
  };
  const wait = () => {
    if (current?.assistant.length === 0) {
      if (pending.length > 0) current.waiting = [...(current.waiting ?? []), ...pending];
    } else for (const notice of pending) turns.push({ id: notice.id, user: null, assistant: [], loose: notice });
    pending = [];
  };
  const place = (step: MessageShell, at: StepNotice["at"], notice: MessageShell) => {
    const owner = turns.findLast((turn) => turn.assistant.some((message) => message.id === step.id));
    if (owner) owner.inSteps = [...(owner.inSteps ?? []), { messageId: step.id, at, notice }];
  };

  shells.forEach((shell, index) => {
    const message = timelineMessage(shell);
    const noticeIndex = splitAtNotice(message, index);
    if (isLeadBoundary(message)) {
      afterContext = false;
      wait();
      run.end();
      open({ id: shell.id, user: null, opening: shell, assistant: [] });
      return;
    }
    const fold = reportFoldOf(run, message);
    if (fold) {
      const step = fold === "step" ? run.reportStepAt(message.time.created) : null;
      if (step) place(step, "after", shell);
      else pending.push(shell);
      afterContext = false;
      return;
    }
    if (isBackgroundReportEntry(message)) {
      afterContext = false;
      wait();
      run.end();
      open({ id: shell.id, user: null, opening: shell, assistant: [] });
      return;
    }
    if (readSessionNotice(message)) {
      const step = run.stepAt(message.time.created);
      if (step) place(step, "after", shell);
      else pending.push(shell);
      return;
    }
    if (message.role === "idle") run.idle();
    if (isSkippedTimelineRole(message.role)) {
      afterContext ||= isComment(shell, message);
      return;
    }
    const followsContext = afterContext;
    afterContext = false;
    if (message.role === "user") {
      wait();
      run.prompt(message.time.created);
      const hiddenPrompt = !followsContext && isHiddenPrompt(shell);
      if (current && hiddenPrompt) return;
      open({ id: shell.id, user: shell, hiddenPrompt, assistant: [] });
      return;
    }
    if (message.role === "assistant") {
      const opener = noticeIndex >= 0 ? shells[noticeIndex] : undefined;
      const before = opener ? [] : pending;
      if (opener) {
        pending = pending.filter((notice) => notice !== opener);
        wait();
        for (const turn of turns) turn.inSteps = turn.inSteps?.filter((item) => item.notice !== opener);
        open({ id: opener.id, user: null, opening: opener, assistant: [] });
      }
      pending = [];
      if (!current) return;
      current.assistant.push(shell);
      for (const notice of before) place(shell, "before", notice);
      run.step(shell);
      return;
    }
    wait();
    run.end();
    if (isTurnOpeningNotice(message)) open({ id: shell.id, user: null, opening: shell, assistant: [] });
    else if (message.role === "shell") turns.push({ id: shell.id, user: null, assistant: [], shell });
  });
  wait();
  return turns;
}

export function subagentReports(shells: readonly MessageShell[]): ReadonlyMap<string, SubagentReport> {
  const reports = new Map<string, SubagentReport>();
  for (const shell of shells) {
    if (shell.role !== "notice") continue;
    const run = readSubagentRun(timelineMessage(shell));
    if (run) reports.set(run.childSessionID, run.reportedAt === UNKNOWN_TIME ? { ...run, incomplete: true } : run);
  }
  return reports;
}

export function keepShownReports(
  shells: readonly MessageShell[], toolPartOf: (part: PartShell) => ToolPart, childStartedAt: (childSessionId: string) => number | undefined,
): readonly MessageShell[] {
  const records = shells.map((shell) => ({
    shell,
    info: timelineMessage(shell),
    parts: shell.role === "assistant" ? shell.parts.filter((part) => part.kind === "tool" && isSubagentTool(part.tool ?? "")).map(toolPartOf) : [],
  }));
  const kept = keepCommandSubagentReports(records, childStartedAt);
  return kept === records ? shells : kept.map(({ shell }) => shell);
}

const replierOf = (shell: MessageShell | undefined): string | undefined =>
  shell && [shell.agent ?? "", shell.providerId ?? "", shell.modelId ?? "", shell.variant?.trim() ?? ""].join("\u0000");

export function footerMovesOn(turn: Turn, next: Turn | undefined, promptsAreOwn: boolean): boolean {
  if (!next || isLone(next) || isLone(turn)) return false;
  if (next.user && (promptsAreOwn || !next.user.promptOriginSessionId)) return false;
  if (next.opening) {
    const opening = timelineMessage(next.opening);
    const notice = readSessionNotice(opening);
    const answered = notice?.kind === "lead-answer" || (notice?.kind === "page-answer" && notice.outcome !== "ui-not-drawn");
    if (opening.role === "compaction" || isLeadBoundary(opening) || answered) return false;
  }
  if (!finalMessage(next) && next.assistant.at(-1)?.error == null) return false;
  const last = turn.assistant.at(-1);
  return last?.finish === "stop" && replierOf(last) === replierOf(next.assistant[0]);
}

export const lineFollows = (next: Turn | undefined, promptsAreOwn: boolean): boolean =>
  next !== undefined && (!next.user || (!promptsAreOwn && Boolean(next.user.promptOriginSessionId)));

export const opensWithSessionPrompt = (turn: Turn, turns: readonly Turn[], promptsAreOwn: boolean): boolean =>
  !promptsAreOwn && Boolean(turn.user?.promptOriginSessionId) && turns.find((candidate) => !isLone(candidate)) !== turn;

const isWaitingTurn = (turn: Turn): boolean => turn.assistant.length === 0 && Boolean((turn.user ?? turn.opening)?.waiting);

const hasStepInFlight = (turn: Turn): boolean => {
  const step = turn.assistant.at(-1);
  return step !== undefined && (!step.completed || step.finish === "tool-calls");
};

export function lastTurn(turns: readonly Turn[]): Turn | undefined {
  const last = turns.findLast((turn) => !isLone(turn));
  if (!last || !isWaitingTurn(last)) return last;
  const worked = turns.findLast((turn) => !isLone(turn) && !isWaitingTurn(turn));
  return worked && hasStepInFlight(worked) ? worked : last;
}
export function finalMessage(turn: Turn): MessageShell | undefined {
  const last = turn.assistant.at(-1);
  return last?.finish === "stop" && last.parts.some((part) => part.kind === "text" && (part.live || part.hasVisibleText !== false)) ? last : undefined;
}

export function carryingTurn(turns: readonly Turn[], working: boolean): string | undefined {
  if (!working) return undefined;
  const own = turns.filter((turn) => !isLone(turn));
  const last = lastTurn(own);
  const previous = last && own[own.lastIndexOf(last) - 1];
  if (!last?.user || !previous || previous.assistant.at(-1)?.finish !== "tool-calls") return undefined;
  return finalMessage(last) ? undefined : previous.id;
}
