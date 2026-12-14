import type { SavedWorkflow } from "@/lib/workflows/api";
import type { WorkflowRun, WorkflowRunState } from "@/lib/workflows/model";
import type { RunOwner } from "@/lib/workflows/runOwners";

import { currentIntlLocale, t } from "../lib/i18n";
import { DateTimeFormat } from "../lib/i18n/intl";
import type { IconName } from "./icon";

const DAY_MS = 24 * 60 * 60 * 1000;

export type SessionTitles = (sessionId: string) => RunOwner;

export type WorkflowRunLook = {
  icon: IconName;
  colorClass?: string;
  labelKey:
    | "chat.workflow.state.awaitingApproval"
    | "chat.workflow.state.running"
    | "chat.workflow.state.waiting"
    | "chat.workflow.state.completed"
    | "chat.workflow.state.failed"
    | "chat.workflow.state.stopped"
    | "chat.workflow.state.declined";
};

const RUN_LOOK = {
  "awaiting-approval": { icon: "time", colorClass: "text-status-warning", labelKey: "chat.workflow.state.awaitingApproval" },
  running: { icon: "record-circle", colorClass: "text-status-info", labelKey: "chat.workflow.state.running" },
  waiting: { icon: "question", colorClass: "text-status-warning", labelKey: "chat.workflow.state.waiting" },
  completed: { icon: "checkbox-circle", colorClass: "text-status-success", labelKey: "chat.workflow.state.completed" },
  failed: { icon: "close-circle", colorClass: "text-status-error", labelKey: "chat.workflow.state.failed" },
  stopped: { icon: "stop", colorClass: undefined, labelKey: "chat.workflow.state.stopped" },
  declined: { icon: "close-circle", colorClass: undefined, labelKey: "chat.workflow.state.declined" },
} as const satisfies Record<WorkflowRunState | "waiting", WorkflowRunLook>;

export const workflowRunLook = (state: WorkflowRunState | "waiting") => RUN_LOOK[state];

const startOfDay = (at: number) => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

export const runTimeLabel = (at: number, now: number = Date.now()): string => {
  const locale = currentIntlLocale();
  const time = new DateTimeFormat(locale, { hour: "2-digit", minute: "2-digit" }).format(at);
  const today = startOfDay(now);
  if (at >= today) return time;
  if (at >= today - DAY_MS) return t("common.date.yesterdayWithTime", { time });
  return new DateTimeFormat(locale, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);
};

export const ownerLabel = (owner: RunOwner): string =>
  owner.deleted ? t("workflows.panel.origin.deletedSession") : owner.title || t("workflows.panel.picker.untitledSession");

const TRIGGER_ORIGIN = {
  cron: "workflows.panel.origin.cron",
  event: "workflows.panel.origin.event",
  webhook: "workflows.panel.origin.webhook",
} as const satisfies Record<NonNullable<WorkflowRun["trigger"]>["kind"], string>;

export const runOrigin = (run: WorkflowRun, titles: SessionTitles): string => {
  if (run.trigger) return t(TRIGGER_ORIGIN[run.trigger.kind]);
  if (!run.parentSessionId) return t("workflows.panel.origin.none");
  return ownerLabel(titles(run.parentSessionId));
};

export const savedWorkflowIcon = (workflow: SavedWorkflow): IconName => {
  const triggers = workflow.triggers ?? [];
  if (triggers.some((trigger) => "webhook" in trigger)) return "link";
  if (triggers.some((trigger) => "cron" in trigger)) return "calendar-schedule";
  if (triggers.length > 0) return "flashlight";
  return "file-list-2";
};

const formatMinutesOrHours = (totalSeconds: number): string => {
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m ${totalSeconds % 60}s`;
};

export const formatRunDuration = (ms: number): string => {
  if (!Number.isFinite(ms) || ms <= 0) return "0.0s";
  if (ms < 50) return "<0.1s";
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return formatMinutesOrHours(Math.round(ms / 1000));
};
