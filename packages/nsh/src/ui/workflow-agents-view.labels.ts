import type { WorkflowAgentState } from "@/lib/workflows/model";

import type { IconName } from "./icon";

export type WorkflowAgentWait = "permission" | "question" | null;

export type WorkflowAgentLook = {
  icon: IconName;
  colorClass?: string;
  labelKey:
    | "chat.workflow.agent.queued"
    | "chat.workflow.agent.running"
    | "chat.workflow.agent.completed"
    | "chat.workflow.agent.failed"
    | "chat.workflow.agent.stopped"
    | "chat.workStatus.subagent.needsPermission"
    | "chat.workStatus.subagent.askedQuestion";
};

const STATE_LOOK = {
  queued: { icon: "time", labelKey: "chat.workflow.agent.queued" },
  running: { icon: "record-circle", colorClass: "text-status-info", labelKey: "chat.workflow.agent.running" },
  completed: { icon: "checkbox-circle", colorClass: "text-status-success", labelKey: "chat.workflow.agent.completed" },
  failed: { icon: "close-circle", colorClass: "text-status-error", labelKey: "chat.workflow.agent.failed" },
  stopped: { icon: "stop", labelKey: "chat.workflow.agent.stopped" },
} as const satisfies Record<WorkflowAgentState, WorkflowAgentLook>;

const WAIT_LOOK = {
  permission: { icon: "alert", colorClass: "text-status-warning", labelKey: "chat.workStatus.subagent.needsPermission" },
  question: { icon: "alert", colorClass: "text-status-warning", labelKey: "chat.workStatus.subagent.askedQuestion" },
} as const satisfies Record<NonNullable<WorkflowAgentWait>, WorkflowAgentLook>;

export const workflowAgentLook = (state: WorkflowAgentState, wait: WorkflowAgentWait = null): WorkflowAgentLook =>
  wait ? WAIT_LOOK[wait] : STATE_LOOK[state];

const formatMinutesOrHours = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m ${totalSeconds % 60}s`;
};

export const formatTelemetryDuration = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0s";
  if (ms < 50) return "<0.1s";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return formatMinutesOrHours(Math.round(ms / 1000));
};

export const formatTelemetryTokens = (tokens: number): string => {
  if (!Number.isFinite(tokens) || tokens <= 0) return "0";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return String(Math.round(tokens));
};

const trimZeros = (value: string): string => (value.includes(".") ? value.replace(/0+$/, "").replace(/\.$/, "") : value);

export const formatCost = (cost: number): string => `$${trimZeros(cost.toFixed(4))}`;
