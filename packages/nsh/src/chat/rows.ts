import type { MessageShell, PartShell } from "openchamber-native";
import { z } from "zod";

import { assistantErrorNotice } from "@/lib/messages/assistantError";

import { executeOutputTruncation, isExecuteTool, isNavigationTool, isShellTool, isTodoWriteTool, toolDescription } from "@/lib/opencode/tools";
import { readToolState, summarizeActivity, summarizeChanges, type ActivityCounts, type ToolStates } from "./activity-summary";
import { readShownPage } from "./page-tool";
import { formatSettledToolDuration } from "../lib/timeFormat";

export type ToolPhase = "explore" | "edit" | "run" | "other";

export type Row =
  | { kind: "user"; key: string; turnId: string; messageId: string; partId: string | null; blank: boolean; files: PartShell[]; created: number }
  | { kind: "fold"; key: string; turnId: string; open: boolean; live: boolean; summary: Summary; hidden: number }
  | { kind: "group"; key: string; turnId: string; depth: number; open: boolean; live: boolean; summary: Summary; more?: { hidden: number; open: boolean }; reads?: Extract<Row, { kind: "tool" }>[] }
  | { kind: "text"; key: string; turnId: string; depth: number; partId: string; live: boolean; opensAnswer?: boolean }
  | ({ kind: "page"; key: string; turnId: string; partId: string; providerId: string | null; modelId: string | null } & NonNullable<ReturnType<typeof readShownPage>>)
  | { kind: "reasoning"; key: string; turnId: string; depth: number; partId: string; open: boolean; live: boolean; preview: string }
  | {
      kind: "tool";
      key: string;
      turnId: string;
      depth: number;
      partId: string;
      tool: string;
      status: string;
      duration: string | null;
      runningSince?: number;
      target: string | null;
      additions: number;
      deletions: number;
      hasDiff: boolean;
      expandable: boolean;
      open: boolean;
      script?: { preview?: string; truncation: ReturnType<typeof executeOutputTruncation> };
      /** React's tool description beside the title: the questions counter a question row carries. */
      questionCount?: number;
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
      changedPaths: string[];
    };

export type Summary = ActivityCounts;

export type Turn = { id: string; user: MessageShell | null; assistant: MessageShell[] };

const EXPLORE = new Set(["read", "glob", "grep", "list", "lsp", "codesearch"]);
const WEB = new Set(["webfetch", "websearch"]);
const EDIT = new Set(["edit", "write", "patch", "apply_patch", "multiedit"]);
const RUN = new Set(["bash", "shell"]);

export const toolPhase = (tool: string): ToolPhase =>
  EDIT.has(tool) ? "edit" : RUN.has(tool) ? "run" : EXPLORE.has(tool) || WEB.has(tool) ? "explore" : "other";

export const isExpandableTool = (tool: string): boolean => !isNavigationTool(tool);

export function splitTurns(messages: readonly MessageShell[]): Turn[] {
  const turns: Turn[] = [];
  let current: Turn | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      current = { id: message.id, user: message, assistant: [] };
      turns.push(current);
    } else if (message.role === "assistant") {
      // React's grouping opens a turn at a user message (or at a notice that opens one), and a reply
      // that arrives with no open turn is dropped: an assistant-only session draws no transcript at
      // all, just the header and the composer. NSH used to open a synthetic "head:" turn for it and
      // draw the whole reply, so a session like ses_d94d2c02 differed between the two apps.
      if (!current) continue;
      current.assistant.push(message);
    }
  }
  return turns;
}

const hasFinalAnswer = (turn: Turn) => {
  const last = turn.assistant.at(-1);
  return last?.finish === "stop" && last.parts.some((part) => part.kind === "text");
};

export function carryingTurn(turns: readonly Turn[], working: boolean): string | undefined {
  if (!working) return undefined;
  const last = turns.at(-1);
  const previous = turns.at(-2);
  if (!last?.user || !previous || previous.assistant.at(-1)?.finish !== "tool-calls") return undefined;
  return hasFinalAnswer(last) ? undefined : previous.id;
}

const isWork = (part: PartShell) => part.kind === "tool" || part.kind === "reasoning";
const isQuestionPart = (part: PartShell) => part.kind === "tool" && /question/i.test(part.tool ?? "");
const isDrawn = (part: PartShell) => part.kind === "text" || part.kind === "tool" || part.kind === "reasoning";

function answerParts(turn: Turn, live: boolean): Set<string> {
  const last = turn.assistant.at(-1);
  if (!last) return new Set();
  if (live && last.completed == null) {
    const texts = last.parts.filter((part) => part.kind === "text");
    return new Set(texts.map((part) => part.id));
  }
  if (last.finish !== "stop" && last.error == null) return new Set();
  return new Set(last.parts.filter((part) => part.kind === "text").map((part) => part.id));
}

export type Expansion = {
  open: ReadonlySet<string>;
  /** Groups the reader closed. React draws a turn's activity groups expanded once its fold is open, so a
   *  group is open unless it sits here (its rows are the files it read and the searches it ran). */
  closed?: ReadonlySet<string>;
  /** Live groups the reader opened past the preview ("Show less" / "Show N earlier"). */
  all?: ReadonlySet<string>;
};

const LIVE_ITEMS = 6;
const LIVE_GROUP_ROWS = 7;

type WorkItem = { parts: readonly PartShell[] };

/** Top-level work rows: each text/reasoning part and each run of same-phase tools is one item. */
function workItems(parts: readonly PartShell[]): WorkItem[] {
  const items: WorkItem[] = [];
  let at = 0;
  while (at < parts.length) {
    const part = parts[at];
    if (part.kind !== "tool") {
      items.push({ parts: [part] });
      at += 1;
      continue;
    }
    const phase = toolPhase(part.tool ?? "");
    let end = at + 1;
    while (end < parts.length && parts[end].kind === "tool" && toolPhase(parts[end].tool ?? "") === phase) end += 1;
    items.push({ parts: parts.slice(at, end) });
    at = end;
  }
  return items;
}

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

export function turnRows(turn: Turn, expansion: Expansion, live: boolean, states: ToolStates = () => null, isLastTurn = live): Row[] {
  const rows: Row[] = [];
  const turnId = turn.id;
  if (turn.user) {
    const text = turn.user.parts.find((part) => part.kind === "text");
    const files = turn.user.parts.filter((part) => part.kind === "file");
    rows.push({ kind: "user", key: `u:${turn.user.id}`, turnId, messageId: turn.user.id, partId: text?.id ?? null, blank: !text || text.preview === "", files, created: turn.user.created });
  }
  const parts = turn.assistant.flatMap((message) => message.parts.filter(isDrawn));
  const answer = answerParts(turn, live);
  const pages = new Map<string, Extract<Row, { kind: "page" }>>();
  let answerOpened = false;
  for (const message of turn.assistant) {
    const previousCount = pages.size;
    for (const part of message.parts) {
      const page = readShownPage(part, states, live);
      if (!page) continue;
      const partId = page.part.id;
      pages.set(partId, {
        kind: "page", key: `page:${partId}`, turnId, partId, ...page,
        providerId: message.providerId ?? null, modelId: message.modelId ?? null,
      });
    }
    if (pages.size !== previousCount) {
      for (const part of message.parts) if (part.kind === "text") answer.add(part.id);
    }
  }
  const work = parts.filter((part) => !answer.has(part.id) && !pages.has(part.id));
  // React hoists a question tool part out of the turn fold, so it stays a row of its own
  // with its "Questions asked: N" description instead of disappearing into a live Working… fold.
  const questions = work.filter(isQuestionPart);
  const folded = work.filter((part) => !isQuestionPart(part));
  const items = workItems(folded);
  // React's unifiedRows: a turn with one top-level item has no fold header.
  const hasFold = items.length > 1 && folded.some(isWork);
  const foldKey = `fold:${turnId}`;
  const foldOpen = expansion.open.has(foldKey);
  if (hasFold) {
    if (questions.length > 0) rows.push(...workRows(turnId, workItems(questions), expansion, live, states));
    const shown = foldOpen ? items : live ? items.slice(-LIVE_ITEMS) : [];
    rows.push({
      kind: "fold", key: foldKey, turnId, open: foldOpen, live: live && isLastTurn,
      summary: summarizeActivity(folded, states), hidden: live ? items.length - shown.length : 0,
    });
    rows.push(...workRows(turnId, shown, expansion, live, states));
  } else {
    rows.push(...workRows(turnId, workItems(work), expansion, live, states));
  }
  for (const part of parts) {
    const page = pages.get(part.id);
    if (page) rows.push(page);
    else if (answer.has(part.id)) {
      // React opens the answer's selection checkbox on its first text part
      // (opensAnswerText), whichever activity row precedes it.
      rows.push({ kind: "text", key: `t:${part.id}`, turnId, depth: 0, partId: part.id, live: part.live, opensAnswer: !answerOpened });
      answerOpened = true;
    }
  }
  const last = turn.assistant.at(-1);
  if (last && !live && (last.finish === "stop" || last.error != null)) {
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
      error: turnError(last),
      changedPaths: summarizeChanges(work.filter((part) => part.kind === "tool"), states).paths,
    });
  }
  return rows;
}

function turnDurationMs(turn: Turn, last: MessageShell): number | null {
  const userCreated = turn.user?.created;
  if (last.finish !== "stop" || userCreated == null || last.completed == null || last.completed <= userCreated) return null;
  return last.completed - userCreated;
}

function workRows(turnId: string, items: readonly WorkItem[], expansion: Expansion, live: boolean, states: ToolStates): Row[] {
  const rows: Row[] = [];
  const depth = 0;
  items.forEach((item, index) => {
    const part = item.parts[0];
    if (item.parts.length === 1 && part.kind === "text") {
      rows.push({ kind: "text", key: `t:${part.id}`, turnId, depth, partId: part.id, live: part.live });
      return;
    }
    if (item.parts.length === 1 && part.kind === "reasoning") {
      const key = `r:${part.id}`;
      rows.push({ kind: "reasoning", key, turnId, depth, partId: part.id, open: expansion.open.has(key), live: part.live, preview: part.preview ?? "" });
      return;
    }
    const run = item.parts;
    if (run.length > 1) {
      const key = `g:${run[0].id}`;
      const liveSegment = live && index === items.length - 1;
      const allOpen = expansion.all?.has(key) ?? false;
      const closed = expansion.closed?.has(key) ?? false;
      // React's groupView: finished groups are open unless the reader closed them; an earlier group
      // in a live turn stays closed, while the last (running) group previews its latest seven rows.
      const open = expansion.open.has(key) || (!closed && (!live || liveSegment));
      const preview = liveSegment && !allOpen && run.length > LIVE_GROUP_ROWS;
      const more = liveSegment && run.length > LIVE_GROUP_ROWS && open
        ? { hidden: preview ? run.length - LIVE_GROUP_ROWS : 0, open: allOpen }
        : undefined;
      const reads = !open && toolPhase(run[0].tool ?? "") === "explore" ? run
        .filter((part) => part.kind === "tool" && part.tool === "read" && part.status === "completed")
        .map((part) => toolRow(turnId, part, 0, expansion, states))
        .filter((row): row is Extract<Row, { kind: "tool" }> => row.kind === "tool" && Boolean(row.target)) : undefined;
      rows.push({ kind: "group", key, turnId, depth, open, live: liveSegment, summary: summarizeActivity(run, states), more, reads });
      if (open) for (const tool of preview ? run.slice(-LIVE_GROUP_ROWS) : run) rows.push(toolRow(turnId, tool, depth + 1, expansion, states));
    } else {
      rows.push(toolRow(turnId, part, depth, expansion, states));
    }
  });
  return rows;
}

function toolRow(turnId: string, part: PartShell, depth: number, expansion: Expansion, states: ToolStates): Row {
  const tool = part.tool ?? "tool";
  const key = `x:${part.id}`;
  const expandable = isExpandableTool(tool);
  const open = expandable && expansion.open.has(key);
  let script: Extract<Row, { kind: "tool" }>["script"];
  let questionCount: number | undefined;
  let target = part.target ?? null;
  {
    const { input, metadata } = readToolState(states, part.id);
    const description = toolDescription(tool, input, metadata);
    if (isExecuteTool(tool)) {
      script = {
        preview: description?.kind === "text" ? description.value : undefined,
        truncation: open && part.status === "completed" ? executeOutputTruncation(metadata) : null,
      };
    } else if (description?.kind === "questions") {
      questionCount = description.count;
    } else if (description?.kind === "text" && (tool === "grep" || tool === "glob" || isTodoWriteTool(tool))) {
      target = description.value;
    }
  }
  return {
    kind: "tool",
    key,
    turnId,
    depth,
    partId: part.id,
    tool,
    status: part.status ?? "pending",
    duration: isShellTool(tool) && part.started != null && part.ended != null
      ? formatSettledToolDuration(part.started, part.ended)
      : null,
    runningSince: isShellTool(tool) && part.status === "running" ? part.started ?? undefined : undefined,
    target,
    additions: part.additions,
    deletions: part.deletions,
    hasDiff: part.hasDiff,
    expandable,
    open,
    script,
    questionCount,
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
