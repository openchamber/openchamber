import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import type { AssistantMessage, Part, Session } from "@/lib/opencode/model";

import type { SubagentRowLook, SubagentStatusRowProps } from "./subagent-status-row";

export type SubagentStatusRowFixtureState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  row: SubagentRow;
  look: SubagentRowLook;
  tokensText?: string;
  expanded?: boolean;
  clickable?: boolean;
  timed?: boolean;
  showActivity?: boolean;
  live?: "tool" | "retry" | "silent";
  contextTokens?: number;
};

export const SUBAGENT_FIXTURE_DIRECTORY = "/workspace/openchamber";
export const SUBAGENT_FIXTURE_READ_DIRECTORY = "/workspace/child";
export const SUBAGENT_FIXTURE_TOOLTIP = "No blocking issues; two nits in the tests.";
export const SUBAGENT_FIXTURE_LOCALE = "uk";
export const SUBAGENT_FIXTURE_NOW = Date.UTC(2026, 10, 30, 10, 0, 0);
const START = Date.UTC(2026, 10, 30, 9, 0, 0);

const session = (id: string, title: string, minutes: number): Session => ({
  id,
  parentID: "ses_parent",
  projectID: "proj_openchamber",
  directory: SUBAGENT_FIXTURE_DIRECTORY,
  title,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: START, updated: START + minutes * 60_000, idle: START + minutes * 60_000 },
});

const row = (child: Session, extra: Partial<SubagentRow>): SubagentRow => ({
  child,
  blocked: false,
  asked: false,
  busy: false,
  waitingOnBackground: false,
  failed: false,
  done: false,
  finished: false,
  detached: false,
  identity: "",
  agent: "build",
  modelName: "Claude Opus",
  effort: null,
  cost: 0,
  tokens: 0,
  run: null,
  reportLine: null,
  ...extra,
});

const RESTING: SubagentRowLook = { icon: "time", color: undefined, labelKey: null };
const WORKING: SubagentRowLook = { icon: "record-circle", color: "var(--status-info)", labelKey: "chat.workStatus.subagent.working" };
const DONE: SubagentRowLook = { icon: "checkbox-circle", color: "var(--status-success)", labelKey: "chat.workStatus.subagent.done" };

const LIVE_CHILD = "/workspace/before-move";

export const subagentStatusRowStates: readonly SubagentStatusRowFixtureState[] = [
  {
    id: "subagent-status-row-done",
    width: 420,
    direction: "ltr",
    row: row(session("ses_done", "  Review the diff  ", 3), { done: true, finished: true, identity: "build · Claude Opus / high", effort: "high", tokens: 117_926, cost: 0.42, reportLine: SUBAGENT_FIXTURE_TOOLTIP }),
    look: DONE,
    tokensText: "117.9K",
    expanded: false,
    clickable: true,
  },
  {
    id: "subagent-status-row-blocked",
    width: 420,
    direction: "ltr",
    row: row(session("ses_blocked", "Edit the config", 2), { blocked: true, asked: true, busy: true, identity: "build · Claude Opus" }),
    look: { icon: "alert", color: "var(--status-warning)", labelKey: "chat.workStatus.subagent.needsPermission" },
    timed: true,
    contextTokens: 100_000,
    clickable: true,
  },
  {
    id: "subagent-status-row-identity",
    width: 420,
    direction: "ltr",
    row: row(session("ses_identity", "Identify the worker", 0), { agent: undefined, identity: "Claude Opus", reportLine: "Unfinished report" }),
    look: RESTING,
  },
  {
    id: "subagent-status-row-asked",
    width: 420,
    direction: "ltr",
    row: row(session("ses_asked", "Pick a branch", 2), { asked: true, busy: true }),
    look: { icon: "alert", color: "var(--status-warning)", labelKey: "chat.workStatus.subagent.askedQuestion" },
    timed: true,
    contextTokens: 196_000,
  },
  {
    id: "subagent-status-row-busy",
    width: 420,
    direction: "ltr",
    row: row(session("ses_busy", "Search the codebase", 1), { busy: true, agent: "explore", tokens: 5_400 }),
    look: WORKING,
    tokensText: "5.4K",
    live: "tool",
  },
  {
    id: "subagent-status-row-timed",
    width: 420,
    direction: "ltr",
    row: row({ ...session("ses_timed", "Inspect the workspace", 1), directory: LIVE_CHILD }, { busy: true, identity: "explore", agent: "explore", modelName: undefined }),
    look: WORKING,
    timed: true,
    showActivity: true,
    live: "tool",
    contextTokens: 80_000,
  },
  {
    id: "subagent-status-row-retry",
    width: 420,
    direction: "ltr",
    row: row({ ...session("ses_retry", "Retry the request", 1), directory: LIVE_CHILD }, { busy: true, agent: undefined, modelName: undefined }),
    look: WORKING,
    live: "retry",
  },
  {
    id: "subagent-status-row-silent",
    width: 420,
    direction: "ltr",
    row: row(session("ses_silent", "Wait for output", 1), { busy: true, reportLine: "Unfinished report" }),
    look: WORKING,
    live: "silent",
  },
  {
    id: "subagent-status-row-background",
    width: 420,
    direction: "ltr",
    row: row(session("ses_background", "Wait for a background command", 1), { busy: true, waitingOnBackground: true, agent: "explore", modelName: undefined, identity: "explore" }),
    look: WORKING,
    live: "silent",
  },
  {
    id: "subagent-status-row-failed",
    width: 420,
    direction: "ltr",
    row: row(session("ses_failed", "Run the migration", 0), { failed: true, finished: true, identity: "migrate · Claude Opus", agent: "migrate" }),
    look: { icon: "close-circle", color: "var(--status-error)", labelKey: "chat.workStatus.subagent.failed" },
  },
  {
    id: "subagent-status-row-resting",
    width: 420,
    direction: "ltr",
    row: row(session("ses_rest", "", 0), { agent: undefined, modelName: undefined }),
    look: RESTING,
  },
  {
    id: "subagent-status-row-cached",
    width: 420,
    direction: "ltr",
    row: row(session("ses_cached", "Cached", 0), { agent: undefined, modelName: undefined }),
    look: RESTING,
  },
  {
    id: "subagent-status-row-detached",
    width: 420,
    direction: "ltr",
    row: row(session("ses_detached", "Explore the sync layer", 7), { done: true, finished: true, detached: true }),
    look: DONE,
    expanded: true,
    clickable: true,
  },
  {
    id: "subagent-status-row-long",
    width: 420,
    direction: "ltr",
    row: row(session("ses_long", "A subagent title long enough to run past the row and truncate before its values", 12), { done: true, finished: true, agent: "a-very-long-agent-name", modelName: "A Model With A Display Name Too Long For The Widest Row", effort: "max", tokens: 1_234_567, cost: 12.5 }),
    look: DONE,
    tokensText: "1.2M",
  },
  {
    id: "subagent-status-row-narrow",
    width: 200,
    direction: "ltr",
    row: row(session("ses_narrow", "Review the diff", 3), { done: true, finished: true, modelName: "Muse Spark 1.3 Contributor", effort: "default", tokens: 12_345 }),
    look: DONE,
    tokensText: "12.3K",
  },
  {
    id: "subagent-status-row-rtl",
    width: 420,
    direction: "rtl",
    row: row(session("ses_rtl", "راجع التغييرات", 3), { done: true, finished: true, tokens: 12_345, cost: 0.42, agent: "مراجعة" }),
    look: DONE,
    tokensText: "12.3K",
  },
];

export function subagentFixtureLive(state: SubagentStatusRowFixtureState, now: number) {
  const childId = state.row.child.id;
  const id = `${childId}-assistant`;
  const toolStart = now - 20_000;
  const silentSince = now - 200_000;
  const messages: AssistantMessage[] = state.contextTokens || state.live === "tool" || state.live === "silent" ? [{
    id,
    sessionID: childId,
    role: "assistant",
    agent: "explore",
    providerID: "fixture",
    modelID: "model",
    time: { created: state.live === "silent" ? silentSince : toolStart },
    tokens: state.contextTokens ? { input: state.contextTokens, output: 0, reasoning: 0, cache: { read: 0, write: 0 } } : undefined,
  }] : [];
  const parts: Part[] = state.live === "tool" ? [{
    id: `${id}-tool`,
    sessionID: childId,
    messageID: id,
    type: "tool",
    tool: "grep",
    callID: id,
    state: { status: "running", input: { pattern: "evaluate" }, time: { start: toolStart } },
  }] : [];
  const activity: SubagentStatusRowProps["activity"] = state.live === "tool" ? { kind: "tool", since: toolStart, call: "Search Files evaluate" }
    : state.live === "silent" ? { kind: "waiting", since: silentSince }
    : state.live === "retry" ? { kind: "retry", attempt: 2, at: 0, error: "Rate limited" }
    : null;
  return { id, messages, parts, activity, startedAt: state.timed ? now - 83_000 : undefined };
}
