import type { AssistantMessage, Message, Model, Part, Provider, Session, SessionStatus, ToolPart } from "@/lib/opencode/model";

import type { SubagentActivityTextProps, SubagentContextValueProps } from "./subagent-live";

export const fixtureLocale = "fr";
export const fixtureDirectory = "/subagents";

const childDirectory = "/subagents/worktree";
const identity = "explore · OpenCode";
const retryError = "Service indisponible";
const longCommand = "printf 'Vérification complète des fichiers'";
const defaultWidth = 320;

type ActivityState = {
  id: string;
  width?: number;
  direction?: "rtl";
  identity?: string;
  quiet?: string | null;
  alertsOnly?: boolean;
  phase:
    | "empty" | "thinking" | "writing" | "tool" | "long-tool" | "long-running" | "pending-tool"
    | "waiting" | "last-tool" | "silent" | "retry" | "retry-time" | "retry-relative" | "retry-attempt" | "retry-time-attempt";
};

const row = (id: string, phase: ActivityState["phase"], options?: Omit<ActivityState, "id" | "phase">): ActivityState =>
  ({ id: `subagent-live-${id}`, phase, width: defaultWidth, ...options });

export const activityStates = [
  row("empty", "empty"),
  row("no-identity", "empty", { identity: "" }),
  row("quiet-null", "thinking", { quiet: null, alertsOnly: true }),
  row("quiet", "waiting", { quiet: "explore / high" }),
  row("thinking", "thinking"),
  row("writing", "writing", { identity: "" }),
  row("tool", "tool"),
  row("pending-tool", "pending-tool"),
  row("tool-elapsed", "long-running"),
  row("last-tool", "last-tool"),
  row("alerts-only", "tool", { quiet: "explore / low", alertsOnly: true }),
  row("silent", "silent", { alertsOnly: true }),
  row("retry", "retry", { identity: "" }),
  row("retry-time", "retry-time", { identity: "" }),
  row("retry-relative", "retry-relative", { identity: "" }),
  row("retry-attempt", "retry-attempt", { alertsOnly: true }),
  row("narrow", "long-tool", { width: 160, identity: "" }),
  row("rtl", "retry-time-attempt", { direction: "rtl", width: 600, identity: "مراجعة النتائج" }),
] as const;

function assistant(id: string, created: number, extra?: Partial<AssistantMessage>): AssistantMessage {
  return {
    id: `${id}-message`, sessionID: id, role: "assistant", time: { created },
    agent: "explore", providerID: "test-provider", modelID: "answer", ...extra,
  };
}

export function activitySample(state: ActivityState, now: number, live = false) {
  const { id, phase } = state;
  const elapsed = phase === "long-running" ? (live ? 9_500 : 12_300)
    : phase === "silent" ? 92_300 : phase === "waiting" && live ? 89_500 : 3_300;
  const since = now - elapsed;
  let message = assistant(id, since);
  const messages: Message[] = [];
  const parts: Part[] = [];
  let status: SessionStatus = { type: "busy" };
  let activity: SubagentActivityTextProps["activity"] = null;
  if (phase === "thinking" || phase === "writing") {
    parts.push({
      id: `${id}-part`, messageID: message.id, sessionID: id,
      type: phase === "thinking" ? "reasoning" : "text", time: { start: since }, text: "…",
    });
    activity = { kind: phase };
  } else if (phase === "retry" || phase === "retry-time" || phase === "retry-relative" || phase === "retry-attempt" || phase === "retry-time-attempt") {
    const attempt = phase === "retry-attempt" || phase === "retry-time-attempt" ? 3 : 1;
    const at = phase === "retry-relative" ? (live ? 1_500 : 8_000)
      : phase === "retry-time-attempt" || phase === "retry-time" ? (live ? now + 1_500 : now + 8_000) : 0;
    const error = phase === "retry-time-attempt" ? retryError : "";
    if (phase === "retry-attempt") {
      message = assistant(id, since, { retry: { attempt, at, error: { type: "api", message: "Service indisponible" } } });
      activity = { kind: "retry", attempt, at, error: "Service indisponible" };
    } else {
      status = { type: "retry", attempt, next: at, message: error };
      activity = { kind: "retry", attempt, at, error: error || null };
    }
  } else if (phase === "tool" || phase === "long-tool" || phase === "long-running" || phase === "pending-tool" || phase === "last-tool") {
    const isRead = phase === "last-tool" || phase === "pending-tool";
    const command = phase === "long-tool" ? longCommand : "git status --short";
    const input: ToolPart["state"]["input"] = isRead
      ? { path: "/workspace/src/main.ts" }
      : { command: `${command}\nexit` };
    const call = isRead ? "Read File main.ts" : command;
    const toolState: ToolPart["state"] = phase === "last-tool"
      ? { status: "completed", input, output: "", time: { start: since, end: since + 300 } }
      : phase === "pending-tool" ? { status: "pending", input, raw: "" } : { status: "running", input, time: { start: since } };
    parts.push({
      id: `${id}-part`, messageID: message.id, sessionID: id, type: "tool",
      callID: `${id}-call`, tool: isRead ? "read" : "shell", state: toolState,
    });
    activity = phase === "last-tool" ? { kind: "waiting", since: since + 300, lastCall: call }
      : { kind: "tool", since, call };
    if (phase === "long-running") {
      messages.push(message);
      messages.push({
        id: `${id}-report`, sessionID: id, role: "synthetic", time: { created: now }, text: "<subagent>done</subagent>",
      });
    }
  } else if (phase !== "empty") {
    activity = { kind: "waiting", since };
  }
  if (messages.length === 0 && phase !== "empty") messages.push(message);
  return {
    props: { childId: id, directory: fixtureDirectory, identity: state.identity ?? identity, alertsOnly: state.alertsOnly },
    messages, parts, status, activity,
  };
}

const fixtureModel = (id: string, context: number): Model => ({
  id, modelID: id, providerID: "test-provider", name: id,
  enabled: true, status: "active", time: { released: 0 }, cost: [], variants: [],
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  limit: { context, output: 4_096 },
});

export const contextProviders: (Provider & { models: Model[] })[] = [{
  id: "test-provider",
  name: "Fixture provider",
  activation: "enabled", package: "fixture",
  models: [fixtureModel("answer", 100_000), fixtureModel("selected", 400_000)],
}];

const contextRow = (
  name: string,
  total: number,
  model: "answer" | "selected" | "default",
  usageTone?: SubagentContextValueProps["usageTone"],
) => {
  const id = `subagent-live-context-${name}`;
  const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  const child: Session = {
    id, projectID: "project", directory: model === "answer" ? childDirectory : "",
    title: "Context sample", time: { created: 1, updated: 1 }, cost: 0, tokens,
    model: model === "default" ? undefined : { providerID: "test-provider", id: "selected" },
  };
  const messages: Message[] = total > 0 ? [
    assistant(id, 1, { modelID: model === "answer" ? "answer" : "unlisted", tokens: { ...tokens, input: total } }),
  ] : [];
  if (name === "compacted") {
    messages.push({
      id: `${id}-compaction`, sessionID: id, role: "compaction", reason: "auto",
      status: "completed", summary: "", time: { created: 2 },
    });
  }
  return { id, width: name === "critical" ? 160 : defaultWidth, direction: name === "critical" ? "rtl" as const : "ltr" as const,
    props: { child, directory: fixtureDirectory, messages, providers: contextProviders, usageTone } };
};

export const contextStates = [
  contextRow("empty", 0, "default"),
  contextRow("compacted", 172_000, "answer"),
  contextRow("answering", 41_400, "answer"),
  contextRow("selected", 198_000, "selected", "warn"),
  contextRow("critical", 159_000, "default", "critical"),
  contextRow("over-limit", 230_000, "default", "critical"),
];
