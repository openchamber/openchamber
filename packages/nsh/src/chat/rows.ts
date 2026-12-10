import type { MessageShell, PartShell } from "openchamber-native";

export type ToolPhase = "explore" | "edit" | "run" | "other";

export type Row =
  | { kind: "user"; key: string; turnId: string; messageId: string; partId: string | null; files: PartShell[]; created: number }
  | { kind: "fold"; key: string; turnId: string; open: boolean; live: boolean; summary: Summary; hidden: number }
  | { kind: "group"; key: string; turnId: string; depth: number; open: boolean; live: boolean; summary: Summary }
  | { kind: "text"; key: string; turnId: string; depth: number; partId: string; live: boolean }
  | { kind: "reasoning"; key: string; turnId: string; depth: number; partId: string; open: boolean; live: boolean; preview: string }
  | {
      kind: "tool";
      key: string;
      turnId: string;
      depth: number;
      partId: string;
      tool: string;
      status: string;
      target: string | null;
      additions: number;
      deletions: number;
      hasDiff: boolean;
      expandable: boolean;
      open: boolean;
    }
  | { kind: "footer"; key: string; turnId: string; model: string; agent: string; seconds: number | null };

export type Summary = {
  explored: boolean;
  searchedWeb: boolean;
  commands: number;
  files: number;
  additions: number;
  deletions: number;
  steps: number;
};

export type Turn = { id: string; user: MessageShell | null; assistant: MessageShell[] };

const EXPLORE = new Set(["read", "glob", "grep", "list", "lsp", "codesearch"]);
const WEB = new Set(["webfetch", "websearch"]);
const EDIT = new Set(["edit", "write", "patch", "apply_patch", "multiedit"]);
const RUN = new Set(["bash", "shell"]);
const STATIC = new Set([...EXPLORE, ...WEB, "skill"]);

export const toolPhase = (tool: string): ToolPhase =>
  EDIT.has(tool) ? "edit" : RUN.has(tool) ? "run" : EXPLORE.has(tool) || WEB.has(tool) ? "explore" : "other";

export const isExpandableTool = (tool: string): boolean => !STATIC.has(tool);

export function summarize(parts: readonly PartShell[]): Summary {
  const summary: Summary = { explored: false, searchedWeb: false, commands: 0, files: 0, additions: 0, deletions: 0, steps: 0 };
  for (const part of parts) {
    if (part.kind !== "tool" || !part.tool) continue;
    summary.steps += 1;
    if (EDIT.has(part.tool)) {
      summary.files += 1;
      summary.additions += part.additions;
      summary.deletions += part.deletions;
    } else if (WEB.has(part.tool)) summary.searchedWeb = true;
    else if (EXPLORE.has(part.tool)) summary.explored = true;
    else summary.commands += 1;
  }
  return summary;
}

export function summaryText(summary: Summary, live: boolean): string {
  if (live) return "Working";
  const bits: string[] = [];
  if (summary.explored) bits.push("explored");
  if (summary.searchedWeb) bits.push("researched");
  if (summary.commands > 0) bits.push(`ran ${summary.commands} command${summary.commands === 1 ? "" : "s"}`);
  if (summary.files > 0) bits.push(`${summary.files} file${summary.files === 1 ? "" : "s"} changed`);
  return bits.length === 0 ? "Thinking" : `Worked · ${bits.join(" · ")}`;
}

export function splitTurns(messages: readonly MessageShell[]): Turn[] {
  const turns: Turn[] = [];
  let current: Turn | null = null;
  for (const message of messages) {
    if (message.role === "user") {
      current = { id: message.id, user: message, assistant: [] };
      turns.push(current);
    } else if (message.role === "assistant") {
      if (!current) {
        current = { id: `head:${message.id}`, user: null, assistant: [] };
        turns.push(current);
      }
      current.assistant.push(message);
    }
  }
  return turns;
}

const isWork = (part: PartShell) => part.kind === "tool" || part.kind === "reasoning";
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
};

const LIVE_ITEMS = 6;

export function turnRows(turn: Turn, expansion: Expansion, live: boolean): Row[] {
  const rows: Row[] = [];
  const turnId = turn.id;
  if (turn.user) {
    const text = turn.user.parts.find((part) => part.kind === "text");
    const files = turn.user.parts.filter((part) => part.kind === "file");
    rows.push({ kind: "user", key: `u:${turn.user.id}`, turnId, messageId: turn.user.id, partId: text?.id ?? null, files, created: turn.user.created });
  }
  const parts = turn.assistant.flatMap((message) => message.parts.filter(isDrawn));
  const answer = answerParts(turn, live);
  const work = parts.filter((part) => !answer.has(part.id));
  const hasWork = work.some(isWork);
  const foldKey = `fold:${turnId}`;
  const foldOpen = expansion.open.has(foldKey);
  if (hasWork) {
    const shown = foldOpen ? work : live ? work.slice(-LIVE_ITEMS) : [];
    rows.push({ kind: "fold", key: foldKey, turnId, open: foldOpen, live, summary: summarize(work), hidden: work.length - shown.length });
    rows.push(...workRows(turnId, shown, expansion, live));
  } else {
    rows.push(...workRows(turnId, work, expansion, live));
  }
  for (const part of parts) {
    if (answer.has(part.id)) rows.push({ kind: "text", key: `t:${part.id}`, turnId, depth: 0, partId: part.id, live: part.live });
  }
  const last = turn.assistant.at(-1);
  if (last && !live && (last.finish === "stop" || last.error != null)) {
    const first = turn.assistant[0];
    const seconds = last.completed != null && first ? Math.max(0, (last.completed - (turn.user?.created ?? first.created)) / 1000) : null;
    rows.push({ kind: "footer", key: `f:${last.id}`, turnId, model: last.modelId ?? "", agent: last.agent ?? "", seconds });
  }
  return rows;
}

function workRows(turnId: string, parts: readonly PartShell[], expansion: Expansion, live: boolean): Row[] {
  const rows: Row[] = [];
  const depth = 1;
  let at = 0;
  while (at < parts.length) {
    const part = parts[at];
    if (part.kind === "text") {
      rows.push({ kind: "text", key: `t:${part.id}`, turnId, depth, partId: part.id, live: part.live });
      at += 1;
      continue;
    }
    if (part.kind === "reasoning") {
      const key = `r:${part.id}`;
      rows.push({ kind: "reasoning", key, turnId, depth, partId: part.id, open: expansion.open.has(key), live: part.live, preview: part.preview ?? "" });
      at += 1;
      continue;
    }
    const phase = toolPhase(part.tool ?? "");
    let end = at + 1;
    while (end < parts.length && parts[end].kind === "tool" && toolPhase(parts[end].tool ?? "") === phase) end += 1;
    const run = parts.slice(at, end);
    if (run.length > 1) {
      const key = `g:${run[0].id}`;
      const open = expansion.open.has(key);
      const running = live && run.some((tool) => tool.status === "running" || tool.status === "pending");
      rows.push({ kind: "group", key, turnId, depth, open, live: running, summary: summarize(run) });
      if (open) for (const tool of run) rows.push(toolRow(turnId, tool, depth + 1, expansion));
    } else {
      rows.push(toolRow(turnId, part, depth, expansion));
    }
    at = end;
  }
  return rows;
}

function toolRow(turnId: string, part: PartShell, depth: number, expansion: Expansion): Row {
  const tool = part.tool ?? "tool";
  const key = `x:${part.id}`;
  const expandable = isExpandableTool(tool);
  return {
    kind: "tool",
    key,
    turnId,
    depth,
    partId: part.id,
    tool,
    status: part.status ?? "pending",
    target: part.target ?? null,
    additions: part.additions,
    deletions: part.deletions,
    hasDiff: part.hasDiff,
    expandable,
    open: expandable && expansion.open.has(key),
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
