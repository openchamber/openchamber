import type { MessageShell, PartShell } from "openchamber-native";
import { z } from "zod";

import type { TurnChangedFile } from "@/components/chat/lib/turns/types";
import { isLeadBoundary, isLeadProjection, keepsLeadPages } from "@/lib/leadConversation";
import { assistantErrorNotice } from "@/lib/messages/assistantError";

import { readBackgroundShellIDFromMetadata } from "@/lib/opencode/background-shell";
import { hasMcpAppViews, mcpAppViews, type McpAppView } from "@/lib/opencode/mcp-apps";
import type { Metadata, ToolPart, ToolState } from "@/lib/opencode/model";
import type { PromptOrigin } from "@/lib/opencode/prompt-origin";
import {
  carriesFileDiffs, executeOutputTruncation, isExecuteTool, isExplorationTool, isFileChangeTool, isNavigationTool, isQuestionTool, isShellTool,
  isShownInPlace, isSubagentTool, isTodoWriteTool, isWebTool, isWriteTool, openChamberToolCall, renderedPage, toolDescription,
} from "@/lib/opencode/tools";
import { isInvisibleText } from "@/lib/invisibleText";
import { type CallState, oncePer, readCallState, summarizeActivity, summarizeChanges, type ActivityCounts, type ToolStates } from "./activity-summary";
import { hiddenReplyBlocks } from "./lead-conversation";
import { readShownBlocks, type ShownBlock, type ShownBlocks } from "./page-tool";
import { formatSettledToolDuration } from "../lib/timeFormat";
import { parseDiffStats, parseWriteLineCount } from "@/components/chat/message/parts/toolRow/toolChangeSummary";
import { WORKFLOW_TOOL, workflowCards, type WorkflowCards } from "./workflow-calls";
import { shellCall, type ShellCall } from "./shell-outcome";
import { subagentOutcome, type SubagentOutcome, type SubagentsAround } from "./subagent-outcome";
import { turnRetry } from "./turn-retry";
import { finalMessage, timelineMessage, type Turn } from "./turns";

export { carryingTurn, splitTurns, type Turn } from "./turns";

export type ToolPhase = "explore" | "edit" | "run" | "other";

export type LineCounts = { added: number; removed: number | null };

type RowContent =
  | { kind: "user"; key: string; turnId: string; messageId: string; partIds: string[]; origin?: PromptOrigin; blank: boolean; files: PartShell[]; created: number; steering: boolean }
  | { kind: "origin"; key: string; turnId: string; messageId: string; partIds: string[]; origin: PromptOrigin }
  | { kind: "fold"; key: string; turnId: string; open: boolean; live: boolean; summary: Summary; hidden: number }
  | { kind: "group"; key: string; turnId: string; depth: number; open: boolean; live: boolean; summary: Summary; more?: { hidden: number; open: boolean } }
  | { kind: "text"; key: string; turnId: string; depth: number; partId: string; live: boolean; finalizedContent?: string; opensAnswer?: boolean; blocks?: readonly string[] }
  | (ShownBlock & { kind: "page"; key: string; turnId: string; partId: string; providerId: string | null; modelId: string | null })
  | (ShownBlock & { kind: "card"; key: string; turnId: string; partId: string; providerId: string | null; modelId: string | null; above?: "text" | "card"; below?: "text" })
  | { kind: "reasoning"; key: string; turnId: string; depth: number; partId: string; open: boolean; inline: boolean; live: boolean; preview: string }
  | { kind: "notice"; key: string; turnId: string; depth: number; messageId: string; notice: MessageShell; underPrompt: boolean }
  | {
      kind: "tool";
      key: string;
      turnId: string;
      depth: number;
      partId: string;
      messageId: string;
      tool: string;
      status: string;
      duration: string | null;
      runningSince?: number;
      target: string | null;
      counts: LineCounts | null;
      hasDiff: boolean;
      subagent?: SubagentOutcome;
      shell?: ShellCall;
      expandable: boolean;
      open: boolean;
      script?: { truncation: ReturnType<typeof executeOutputTruncation>; running?: string };
      /** React's tool description beside the title: the questions counter a question row carries. */
      questionCount?: number;
      mcpApps?: McpAppView[];
      workflows?: WorkflowCards;
      shellMessage?: true;
    }
  | {
      kind: "footer";
      key: string;
      turnId: string;
      messageId: string;
      created: number;
      timestamp: number;
      hasText: boolean;
      providerId: string | null;
      modelId: string | null;
      variant: string | null;
      agent: string;
      durationMs: number | null;
      error: { text: string; responseBody?: string } | null;
      changedFiles: TurnChangedFile[];
    };

export type PageBelow = "page" | "block";

export type Row = RowContent & { gapBelow?: true; flushAbove?: boolean; flushBelow?: PageBelow | undefined };

export type Summary = ActivityCounts;

export const toolPhase = (tool: string): ToolPhase =>
  isFileChangeTool(tool) ? "edit" : isShellTool(tool) ? "run" : isExplorationTool(tool) || isWebTool(tool) ? "explore" : "other";

export const isExpandableTool = (tool: string): boolean => !isNavigationTool(tool);

export type ReasoningSettings = { show: boolean; collapsible: boolean; expandWhileStreaming: boolean; keepNotes: boolean };
const DEFAULT_REASONING: ReasoningSettings = { show: true, collapsible: true, expandWhileStreaming: false, keepNotes: false };

/** One thing a step draws: a part of it, or a notice that came while it ran. */
type Item = { messageId: string; part?: PartShell; notice?: MessageShell };
type Run = { phase: ToolPhase | null; items: Item[] };

const isLive = (part: PartShell) => part.status === "pending" || part.status === "running" || part.status === "started";
const hasText = (part: PartShell) => part.hasVisibleText ?? (part.live || part.preview == null || !isInvisibleText(part.preview));

function isDrawn(part: PartShell, showReasoning: boolean, writing: boolean): boolean {
  if (part.kind === "text") return hasText(part) || (part.live && !writing);
  if (part.kind === "reasoning") return showReasoning && hasText(part);
  if (part.kind !== "tool") return false;
  return isLive(part) || part.started == null || part.ended == null || part.ended >= part.started;
}

type ToolPartShell = Pick<PartShell, "id" | "messageId" | "tool" | "status" | "started" | "ended">;

const wholeCalls = new WeakMap<CallState, ToolPart>();

export function toolPart(part: ToolPartShell, states: ToolStates): ToolPart {
  const details = readCallState(states, part);
  const known = wholeCalls.get(details);
  if (known) return known;
  const input = details.input ?? {};
  const { metadata } = details;
  const time = { start: part.started ?? 0, end: part.ended ?? 0 };
  let state: ToolState;
  if (part.status === "completed") state = { status: "completed", input, metadata, output: part.tool === WORKFLOW_TOOL ? states.output?.(part.id) ?? "" : "", time };
  else if (part.status === "error") state = { status: "error", input, metadata, error: "", time };
  else if (part.status === "pending") state = { status: "pending", input, raw: details.raw ?? "" };
  else state = { status: "running", input, metadata, time };
  const whole: ToolPart = { id: part.id, type: "tool", sessionID: "", messageID: part.messageId, tool: part.tool ?? "", callID: part.id, state };
  wholeCalls.set(details, whole);
  return whole;
}

const callShownInPlace = oncePer(({ state }: ToolPart, tool) => isShownInPlace(tool, state));
const callInBackground = oncePer(({ state }: ToolPart, tool) => isShellTool(tool)
  && readBackgroundShellIDFromMetadata("metadata" in state ? state.metadata : undefined) !== undefined);

// packages/ui's isStandalonePart (lib/turns/activityGroups.ts): a call that keeps a row of its own between groups.
function isStandalone(part: PartShell, states: ToolStates): boolean {
  const tool = part.tool ?? "";
  if (isSubagentTool(tool) || isQuestionTool(tool)) return true;
  if (isFileChangeTool(tool) || isNavigationTool(tool)) return false;
  const whole = toolPart(part, states);
  return callShownInPlace(whole, whole.tool) || workflowCards(whole, whole.tool) !== undefined || hasMcpAppViews(whole) || callInBackground(whole, whole.tool);
}

const MAX_ABSORBED_LOOKUPS = 5;

const mergeNeighbours = (runs: readonly Run[]): Run[] => {
  const merged: Run[] = [];
  for (const run of runs) {
    const previous = merged.at(-1);
    if (previous && run.phase !== null && previous.phase === run.phase) previous.items.push(...run.items);
    else merged.push({ phase: run.phase, items: [...run.items] });
  }
  return merged;
};

// The run that still grows: notices that came after it, and the thoughts around them, do not end it.
function growingRun(runs: readonly Run[]): number {
  let index = runs.length - 1;
  while (index > 0 && runs[index].items.every(({ part, notice }) => notice || part?.kind === "reasoning")) index -= 1;
  return runs.slice(index + 1).some((run) => run.items.some(({ notice }) => notice)) ? index : runs.length - 1;
}

const absorbLookups = (runs: readonly Run[], live: boolean): Run[] => {
  const absorbed: Run[] = [];
  let carried: Item[] = [];
  const growing = live ? growingRun(runs) : -1;
  runs.forEach((run, index) => {
    const previous = absorbed.at(-1);
    const small = run.phase === "explore" && run.items.filter(({ part }) => part?.kind === "tool").length <= MAX_ABSORBED_LOOKUPS;
    if (small && runs[index + 1]?.phase === "edit") {
      carried = run.items;
      return;
    }
    if (small && index !== growing && (previous?.phase === "edit" || previous?.phase === "run")) {
      previous.items.push(...run.items);
      return;
    }
    absorbed.push({ phase: run.phase, items: [...carried, ...run.items] });
    carried = [];
  });
  return absorbed;
};

// packages/ui's segmentActivity: calls of one kind make a group, a thought joins the group it belongs to, and a
// few lookups join the edits or commands next to them.
function activityRuns(items: readonly Item[], live: boolean, standsAlone: (part: PartShell) => boolean): Run[] {
  const runs: Run[] = [];
  let thoughts: Item[] = [];
  const releaseThoughts = () => {
    for (const thought of thoughts) runs.push({ phase: null, items: [thought] });
    thoughts = [];
  };
  for (const item of items) {
    const { part } = item;
    if (part?.kind === "reasoning") {
      const open = runs.at(-1);
      if (open && open.phase !== null) open.items.push(item);
      else thoughts.push(item);
      continue;
    }
    if (part?.kind !== "tool" || standsAlone(part)) {
      releaseThoughts();
      runs.push({ phase: null, items: [item] });
      continue;
    }
    const phase = toolPhase(part.tool ?? "");
    const previous = runs.at(-1);
    const added = [...thoughts, item];
    thoughts = [];
    if (previous && previous.phase !== null && phase === "other") previous.items.push(...added);
    else if (previous?.phase === "other") {
      previous.phase = phase;
      previous.items.push(...added);
    } else runs.push({ phase, items: added });
  }
  releaseThoughts();
  return mergeNeighbours(absorbLookups(mergeNeighbours(runs), live));
}

export type Expansion = {
  open: ReadonlySet<string>;
  /** What the reader closed while it would show by itself: the running group, a turn's latest steps. */
  closed?: ReadonlySet<string>;
  /** Live groups the reader opened past the preview ("Show less" / "Show N earlier"). */
  all?: ReadonlySet<string>;
};

export type Around = SubagentsAround & {
  footerMovesOn?: boolean;
  lineFollows?: boolean;
  sessionPrompt?: boolean;
  outputOf?: (partId: string) => string | null;
  runningReply?: string;
};

const LIVE_ITEMS = 6;
const LIVE_GROUP_ROWS = 7;

const DEFAULT_RETRY_MESSAGE = "Quota limit reached. Retrying automatically.";

const messageErrorSchema = z.object({
  type: z.string(),
  message: z.string(),
  response: z.object({ body: z.string() }).optional().catch(undefined),
});

function turnError(message: MessageShell): Extract<Row, { kind: "footer" }>["error"] {
  if (!message.error) return null;
  const parsed = messageErrorSchema.safeParse(JSON.parse(message.error));
  if (!parsed.success) return null;
  const error = parsed.data;
  const notice = assistantErrorNotice({
    role: "assistant", id: message.id, sessionID: "",
    time: { created: message.created }, agent: message.agent ?? "",
    providerID: message.providerId ?? "", modelID: message.modelId ?? "", error,
  });
  return notice ? { ...notice, responseBody: error.response?.body.trim() || undefined } : null;
}

function retryNotice(message: MessageShell): Extract<Row, { kind: "footer" }>["error"] {
  const retry = message.error == null ? turnRetry(message) : null;
  if (!retry) return null;
  return assistantErrorNotice({
    role: "assistant", id: message.id, sessionID: "",
    time: { created: message.created }, agent: message.agent ?? "",
    providerID: message.providerId ?? "", modelID: message.modelId ?? "",
    error: { type: "SessionRetry", message: retry.error.message.trim() || DEFAULT_RETRY_MESSAGE },
  });
}

const isWriting = (turn: Turn, message: MessageShell, live: boolean) => live && message.completed == null && message === turn.assistant.at(-1);

function turnItems(turn: Turn, showReasoning: boolean, live: boolean): Item[] {
  return turn.assistant.flatMap((message) => {
    const notices = (at: "before" | "after") => (turn.inSteps ?? [])
      .filter((placed) => placed.messageId === message.id && placed.at === at)
      .map(({ notice }): Item => ({ messageId: message.id, notice }));
    const parts = message.parts.filter((part) => isDrawn(part, showReasoning, isWriting(turn, message, live))).map((part): Item => ({ messageId: message.id, part }));
    return [...notices("before"), ...parts, ...notices("after")];
  });
}

function endsWithLine(turn: Turn, last: Row, showReasoning: boolean, live: boolean): boolean {
  const message = turn.assistant.at(-1);
  if (!message) return !turn.user;
  if (message.error != null) return false;
  if (!message.parts.some((part) => isDrawn(part, showReasoning, isWriting(turn, message, live)))) return true;
  return (last.kind === "group" || last.kind === "fold") && message.finish !== "stop";
}

function withGapBelow(turn: Turn, rows: Row[], lineFollows: boolean, showReasoning: boolean, live: boolean): Row[] {
  const last = rows.at(-1);
  if (!last || last.kind === "footer") return rows;
  if (lineFollows && endsWithLine(turn, last, showReasoning, live)) return rows;
  return rows.with(-1, { ...last, gapBelow: true });
}

function collapseAroundPages(rows: readonly Row[]): Row[] {
  return rows.map((row, index) => {
    const next = rows[index + 1];
    const flushAbove = row.kind === "text" && rows[index - 1]?.kind === "page";
    const flushBelow = (row.kind === "text" || row.kind === "page") && next?.kind === "page" ? (next.block ? "block" : "page") : undefined;
    return flushAbove || flushBelow ? { ...row, flushAbove, flushBelow } : row;
  });
}

function withCardNeighbours(turn: Turn, rows: Row[]): Row[] {
  if (!rows.some((row) => row.kind === "card")) return rows;
  const messageOf = new Map(turn.assistant.flatMap((message) => message.parts.map((part) => [part.id, message.id] as const)));
  const owner = (row: Row | undefined) => row?.kind === "card" ? row.part.messageID : row?.kind === "text" ? messageOf.get(row.partId) : undefined;
  return rows.map((row, at) => {
    if (row.kind !== "card") return row;
    const near = (next: Row | undefined) => next && owner(next) === row.part.messageID ? next.kind : undefined;
    const above = near(rows[at - 1]);
    return { ...row, above: above === "text" || above === "card" ? above : undefined, below: near(rows[at + 1]) === "text" ? "text" : undefined };
  });
}

function noticeRow(turnId: string, notice: MessageShell, depth = 0, underPrompt = false): Row {
  return { kind: "notice", key: `n:${notice.id}`, turnId, depth, messageId: notice.id, notice, underPrompt };
}

/**
 * @param live the session works in this turn
 * @param isLastTurn the fold says "Working…"
 * @param inWorkView the newest turn, or the one a prompt cut into: without an answer, its latest steps stay in view
 */
export function turnRows(
  turn: Turn, expansion: Expansion, live: boolean, states: ToolStates = () => null, isLastTurn = live,
  reasoning: ReasoningSettings = DEFAULT_REASONING, inWorkView = live, around: Around = {},
): Row[] {
  const rows: Row[] = [];
  const turnId = turn.id;
  if (turn.shell) return turn.shell.parts.filter((part) => part.kind === "tool").map((part) => ({ ...toolRow(turnId, part, 0, expansion, states, around), shell: undefined, shellMessage: true as const }));
  if (turn.loose) return [{ ...noticeRow(turnId, turn.loose), gapBelow: true }];
  if (turn.opening && !isLeadBoundary(timelineMessage(turn.opening))) rows.push(noticeRow(turnId, turn.opening));
  if (turn.user && !turn.hiddenPrompt) {
    const texts = turn.user.parts.filter((part) => part.kind === "text" && hasText(part));
    const files = turn.user.parts.filter((part) => part.kind === "file");
    const origin = turn.user.promptOriginSessionId
      ? { sessionID: turn.user.promptOriginSessionId, title: turn.user.promptOriginTitle ?? undefined }
      : undefined;
    const partIds = texts.map((part) => part.id);
    if (origin && around.sessionPrompt) rows.push({ kind: "origin", key: `u:${turn.user.id}`, turnId, messageId: turn.user.id, partIds, origin });
    else rows.push({ kind: "user", key: `u:${turn.user.id}`, turnId, messageId: turn.user.id, partIds, origin, blank: texts.length === 0, files, created: turn.user.created, steering: turn.user.waiting === "steer" });
  }
  for (const notice of turn.waiting ?? []) rows.push(noticeRow(turnId, notice, 0, turn.user !== null && !around.sessionPrompt));

  const shownBlocks = new Map<string, ShownBlocks>();
  const messageOf = new Map<string, MessageShell>();
  for (const message of turn.assistant) {
    for (const part of message.parts) {
      const read = readShownBlocks(part, states, around.outputOf ?? (() => null), live || around.runningReply === message.id);
      const pagesOf = read && isLeadProjection(timelineMessage(message)) ? read.blocks.filter(({ kind }) => kind === "page") : null;
      const shown = pagesOf ? { blocks: pagesOf, replacesRow: true } : read;
      if (!shown) continue;
      shownBlocks.set(part.id, shown);
      messageOf.set(part.id, message);
    }
  }
  const blockRows = (partId: string): Row[] => (shownBlocks.get(partId)?.blocks ?? []).map((block) => ({
    ...block, key: `${block.kind}:${block.part.id}`, turnId, partId: block.part.id,
    providerId: messageOf.get(partId)?.providerId ?? null, modelId: messageOf.get(partId)?.modelId ?? null,
  }));
  const items = turnItems(turn, reasoning.show, live);
  const standing = new Map<string, boolean>();
  const standsAlone = (part: PartShell) => {
    const known = standing.get(part.id);
    if (known !== undefined) return known;
    const alone = shownBlocks.has(part.id) || isStandalone(part, states);
    standing.set(part.id, alone);
    return alone;
  };
  const runs = activityRuns(items, live, standsAlone);
  const growing = live ? growingRun(runs) : -1;
  const final = finalMessage(turn);
  // The answer's texts: what its copy button, its footer and its selection mark belong to.
  const answerMessage = final ?? (live || turn.assistant.at(-1)?.error != null ? turn.assistant.at(-1) : undefined);
  const answer = new Set(answerMessage?.parts.filter((part) => part.kind === "text").map((part) => part.id));
  for (const message of turn.assistant) {
    if (message.parts.some((part) => shownBlocks.get(part.id)?.blocks.some(({ kind }) => kind === "page"))) for (const part of message.parts) if (part.kind === "text") answer.add(part.id);
  }
  const pageOwners = new Set(turn.assistant.filter((message) => keepsLeadPages(timelineMessage(message))).map((message) => message.id));
  const shownIds = shownInFold(items, final, states, pageOwners, shownBlocks);
  const answerOpening = items.find(({ part }) => part && answer.has(part.id))?.part?.id;

  // packages/ui's groupedRows: each block is one step of the turn, a group with its calls or the parts that share a row.
  type Block = { rows: Row[]; messageId?: string; pinned: boolean; note: boolean; group: boolean };
  const blocks: Block[] = [];
  const itemRow = ({ part, notice }: Item, depth: number): Row | null => {
    if (notice) return noticeRow(turnId, notice, depth);
    if (!part) return null;
    if (part.kind === "text") {
      return { kind: "text", key: `t:${part.id}`, turnId, depth, partId: part.id, live: part.live, finalizedContent: part.finalizedContent ?? undefined, opensAnswer: part.id === answerOpening, blocks: hiddenReplyBlocks(part) };
    }
    if (part.kind === "reasoning") {
      const key = `r:${part.id}`;
      const inline = !reasoning.collapsible;
      const open = inline || (expansion.closed?.has(key) !== true && (expansion.open.has(key) || (part.live && reasoning.expandWhileStreaming)));
      return { kind: "reasoning", key, turnId, depth, partId: part.id, open, inline, live: part.live, preview: part.preview ?? "" };
    }
    return toolRow(turnId, part, depth, expansion, states, around);
  };
  const itemRows = (item: Item): Row[] => {
    const shown = item.part && shownBlocks.get(item.part.id);
    const row = itemRow(item, 0);
    const own = shown?.replacesRow && !(row?.kind === "tool" && row.workflows) ? null : row;
    const below = item.part ? blockRows(item.part.id) : [];
    return own ? [own, ...below] : below;
  };
  runs.forEach((run, index) => {
    const running = index === growing;
    if (run.phase !== null && (running || run.items.length > 1)) {
      blocks.push({ rows: groupRows(turnId, run, expansion, running, states, itemRow), pinned: false, note: false, group: true });
      return;
    }
    for (const item of run.items) {
      const drawn = itemRows(item);
      if (drawn.length === 0) continue;
      const previous = blocks.at(-1);
      const note = item.part?.kind === "text";
      const pinned = item.part !== undefined && shownIds.has(item.part.id);
      const joins = previous && !previous.group && run.phase === null && previous.messageId === item.messageId && (!reasoning.keepNotes || previous.note === note);
      if (joins) {
        previous.rows.push(...drawn);
        previous.pinned ||= pinned;
      } else blocks.push({ rows: drawn, messageId: run.phase === null ? item.messageId : undefined, pinned, note, group: false });
    }
  });
  for (const block of blocks) if (!block.group) block.rows = collapseAroundPages(block.rows);
  rows.push(...foldedRows(turn, blocks, expansion, { live: live && isLastTurn, inWorkView, final, reasoning, items, states, shownIds }));
  const last = turn.assistant.at(-1);
  const retrying = last && live ? retryNotice(last) : null;
  if (last && (retrying || (!live && !around.footerMovesOn && (last.finish === "stop" || last.error != null)))) {
    rows.push({
      kind: "footer",
      key: `f:${last.id}`,
      turnId,
      messageId: last.id,
      created: last.created,
      timestamp: last.completed != null && last.completed > 0 ? last.completed : last.created,
      hasText: last.parts.some((part) => answer.has(part.id)),
      providerId: last.providerId?.trim() || null,
      modelId: last.modelId?.trim() || null,
      variant: last.variant?.trim() || turn.assistant.map((message) => message.variant?.trim()).find(Boolean) || null,
      agent: last.agent?.trim() ?? "",
      durationMs: turnDurationMs(turn, last),
      error: retrying ?? turnError(last),
      changedFiles: summarizeChanges(items.flatMap(({ part }) => (part?.kind === "tool" ? [part] : [])), states).files,
    });
  }
  return withGapBelow(turn, withCardNeighbours(turn, rows), around.lineFollows === true, reasoning.show, live);
}

function turnDurationMs(turn: Turn, last: MessageShell): number | null {
  const started = turn.user?.created ?? (turn.opening && timelineMessage(turn.opening).time.created);
  if (last.finish !== "stop" || started == null || last.completed == null || last.completed <= started) return null;
  return last.completed - started;
}

const isSettledAsk = (part: Pick<ToolPart, "tool" | "state">): boolean => part.state.status !== "running" && part.state.status !== "pending"
  && openChamberToolCall(part.tool, part.state.input)?.awaitsAnswer === true;

// packages/ui's getShownPages: the pages, cards and UI blocks that stay in view when the turn folds.
function shownInFold(items: readonly Item[], final: MessageShell | undefined, states: ToolStates, pageOwners: ReadonlySet<string>, shownBlocks: ReadonlyMap<string, ShownBlocks>): ReadonlySet<string> {
  const shown = new Set<string>();
  let previous: "block" | "asked" | "other" | undefined;
  for (const { messageId, part } of items) {
    if (part?.kind === "text" && part.hasUiBlock && messageId !== final?.id) {
      shown.add(part.id);
      previous = "block";
    }
    if (part?.kind !== "tool" || isFileChangeTool(part.tool ?? "") || isNavigationTool(part.tool ?? "")) continue;
    const whole = toolPart(part, states);
    const blocks = shownBlocks.get(part.id)?.blocks ?? [];
    const afterShown = previous === "block" || previous === "asked";
    const owner = pageOwners.has(messageId);
    if (isExecuteTool(whole.tool)) {
      const inView = hasMcpAppViews(whole) || workflowCards(whole, whole.tool) !== undefined || blocks.some((block) => {
        const settled = isSettledAsk(block.part);
        return !settled || owner || (afterShown && block.kind === "page");
      });
      if (!inView) continue;
      shown.add(part.id);
      previous = "other";
      continue;
    }
    const asked = isSettledAsk(whole);
    const inView = !asked && (blocks.length > 0 || callShownInPlace(whole, whole.tool) || workflowCards(whole, whole.tool) !== undefined || hasMcpAppViews(whole));
    const kept = (asked && afterShown) || owner;
    if (!inView && !(kept && renderedPage(whole.tool, whole.state) !== null)) continue;
    shown.add(part.id);
    previous = asked ? "asked" : "other";
  }
  return shown;
}

// packages/ui's groupView: a finished group opens when asked, the running one shows its latest rows until closed.
function groupRows(turnId: string, run: Run, expansion: Expansion, running: boolean, states: ToolStates, itemRow: (item: Item, depth: number) => Row | null): Row[] {
  const parts = run.items.flatMap(({ part }) => (part ? [part] : []));
  const key = `g:${parts[0].id}`;
  const closed = expansion.closed?.has(key) === true;
  const open = !closed && (running || expansion.open.has(key));
  const all = !running || expansion.all?.has(key) === true;
  const hidden = run.items.length - LIVE_GROUP_ROWS;
  const more = running && open && hidden > 0 ? { hidden, open: all } : undefined;
  const rows: Row[] = [{ kind: "group", key, turnId, depth: 0, open, live: running, summary: summarizeActivity(parts, states), more }];
  if (open) {
    for (const item of all ? run.items : run.items.slice(-LIVE_GROUP_ROWS)) {
      const row = itemRow(item, 1);
      if (row) rows.push(row);
    }
  }
  return rows;
}

// packages/ui's unifiedRows: which steps a turn shows under its "Worked" line.
function foldedRows(
  turn: Turn, blocks: readonly { rows: Row[]; messageId?: string; pinned: boolean; note: boolean; group: boolean }[], expansion: Expansion,
  at: { live: boolean; inWorkView: boolean; final?: MessageShell; reasoning: ReasoningSettings; items: readonly Item[]; states: ToolStates; shownIds: ReadonlySet<string> },
): Row[] {
  const everything = blocks.flatMap((block) => block.rows);
  const parts = at.items.flatMap(({ part }) => (part ? [part] : []));
  const worked = parts.some((part) => (part.kind === "tool" && !isSubagentTool(part.tool ?? "")) || part.kind === "reasoning");
  if (!worked || (turn.assistant.length === 1 && isLeadProjection(timelineMessage(turn.assistant[0])))) return everything;
  const key = `fold:${turn.id}`;
  const fold: Extract<Row, { kind: "fold" }> = { kind: "fold", key, turnId: turn.id, open: expansion.open.has(key), live: at.live, summary: summarizeActivity(parts.filter(({ id }) => !at.shownIds.has(id)), at.states), hidden: 0 };
  if (fold.open) return [fold, ...everything];
  const closed = expansion.closed?.has(key) === true;
  let notes = 0;
  const isPinned = blocks.map((block, index) => {
    if (block.pinned) return true;
    if (!block.group && (at.final ? block.messageId === at.final.id : index === blocks.length - 1)) return true;
    const note = at.reasoning.keepNotes && block.note;
    if (note) notes += 1;
    return note;
  });
  const steps = isPinned.filter((pinned) => !pinned).length;
  if (!closed && steps + notes <= 1) return everything;
  const firstShown = !closed && at.inWorkView && !at.final ? steps - LIVE_ITEMS : steps;
  let step = -1;
  const shown = blocks.filter((_, index) => {
    if (isPinned[index]) return true;
    step += 1;
    return step >= firstShown;
  });
  if (firstShown > 0 && firstShown < steps) fold.hidden = firstShown;
  return [fold, ...shown.flatMap((block) => block.rows)];
}

function lineCounts(tool: string, input: ToolState["input"] | undefined, metadata: Metadata | undefined): LineCounts | null {
  if (isWriteTool(tool)) {
    const added = parseWriteLineCount(input);
    return added === null ? null : { added, removed: null };
  }
  return isExecuteTool(tool) || carriesFileDiffs(tool) ? parseDiffStats(metadata) : null;
}

const lineOf = oncePer(({ input, metadata }: CallState, tool) => ({
  description: toolDescription(tool, input, metadata),
  counts: lineCounts(tool, input, metadata),
}));

function toolRow(turnId: string, part: PartShell, depth: number, expansion: Expansion, states: ToolStates, around: Around): Row {
  const tool = part.tool ?? "tool";
  const key = `x:${part.id}`;
  const expandable = isExpandableTool(tool);
  let open = expandable && expansion.open.has(key);
  let script: Extract<Row, { kind: "tool" }>["script"];
  let questionCount: number | undefined;
  let target = part.target ?? null;
  let counts: LineCounts | null = null;
  {
    const state = readCallState(states, part);
    const { metadata } = state;
    const line = lineOf(state, tool);
    const { description } = line;
    counts = line.counts;
    if (isExecuteTool(tool)) {
      const calls = part.status === "running" && Array.isArray(metadata?.toolCalls) ? metadata.toolCalls : [];
      open ||= calls.length > 1 && expansion.closed?.has(key) !== true;
      script = {
        truncation: part.status === "completed" ? executeOutputTruncation(metadata) : null,
        running: calls.length > 0 ? JSON.stringify(calls) : undefined,
      };
    } else if (description?.kind === "questions") {
      questionCount = description.count;
    } else if (description?.kind === "text" && (tool === "grep" || tool === "glob" || isTodoWriteTool(tool))) {
      target = description.value;
    }
  }
  const timed = isShellTool(tool) || isExecuteTool(tool) || tool === "openchamber_image"
    || isSubagentTool(tool);
  const subagent = isSubagentTool(tool) ? subagentOutcome(toolPart(part, states), around) : undefined;
  const status = subagent?.status ?? part.status ?? "pending";
  const ended = subagent ? subagent.ended : part.ended;
  const apps = part.kind === "tool" && part.status === "completed" && !isFileChangeTool(tool) && !isNavigationTool(tool) ? mcpAppViews(toolPart(part, states)) : [];
  return {
    kind: "tool",
    key,
    turnId,
    depth,
    partId: part.id,
    messageId: part.messageId,
    tool,
    status,
    duration: timed && part.started != null && ended != null
      ? formatSettledToolDuration(part.started, ended)
      : null,
    runningSince: timed && status === "running" ? part.started ?? undefined : undefined,
    target,
    counts,
    hasDiff: part.hasDiff,
    expandable,
    open,
    script,
    questionCount,
    subagent,
    shell: isShellTool(tool) || isExecuteTool(tool) ? shellCall(toolPart(part, states), part.started ?? null) : undefined,
    mcpApps: apps.length > 0 ? apps : undefined,
    workflows: isExecuteTool(tool) || tool === WORKFLOW_TOOL ? workflowCards(toolPart(part, states), tool) : undefined,
  };
}

const sameRow = (a: Row, b: Row): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

export function reuseRows(previous: readonly Row[], next: Row[]): Row[] {
  if (previous.length === 0) return next;
  const byKey = new Map(previous.map((row) => [row.key, row]));
  return next.map((row) => {
    const old = byKey.get(row.key);
    return old && sameRow(old, row) ? old : row;
  });
}
