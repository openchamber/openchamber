import type { FormRequest, PermissionRequest, Session } from "@/lib/opencode/model";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";

import type { SubagentPanelDetails } from "./subagents-panel";

type State = {
  id: string;
  parent?: boolean;
  directory: string | null;
  agents: readonly {
    id: string;
    title: string;
    status: "idle" | "busy" | "failed" | "unknown";
    cost?: number;
    report?: string;
    task?: string;
    permission?: boolean;
    form?: boolean;
  }[];
  rtl?: boolean;
  width?: number;
};

export const SUBAGENTS_DIRECTORY = "/project";
export const SUBAGENTS_PARENT = "parent";

const done = { id: "review", title: "Review sign-in", status: "idle", cost: 0.125, report: "Found **one** issue.", task: "Review how sign-in handles an expired session." } as const;
const busy = { id: "scan", title: "Check tests", status: "busy" } as const;
const error = { id: "failure", title: "Check fixtures", status: "failed", report: "Fixture missing." } as const;

export const subagentsPanelStates: readonly State[] = [
  { id: "mixed", directory: SUBAGENTS_DIRECTORY, agents: [busy, done] },
  { id: "no-session", parent: false, directory: SUBAGENTS_DIRECTORY, agents: [] },
  { id: "empty", directory: SUBAGENTS_DIRECTORY, agents: [] },
  { id: "blocked", directory: SUBAGENTS_DIRECTORY, agents: [{ ...done, permission: true }] },
  { id: "asked", directory: SUBAGENTS_DIRECTORY, agents: [{ ...busy, form: true }] },
  { id: "both-requests", directory: SUBAGENTS_DIRECTORY, agents: [{ ...done, form: true, permission: true }] },
  { id: "failed-report", directory: SUBAGENTS_DIRECTORY, agents: [error] },
  { id: "directoryless", directory: null, agents: [done] },
  { id: "untitled", directory: SUBAGENTS_DIRECTORY, agents: [{ id: "untitled", title: " ", status: "unknown" }] },
  { id: "narrow-rtl", directory: SUBAGENTS_DIRECTORY, width: 246, rtl: true, agents: [{ ...done, title: "مراجعة تسجيل الدخول وإعدادات المستخدم في المشروع" }] },
];

export const subagentsPanelCase = (id: string) => subagentsPanelStates.find((state) => state.id === id) ?? subagentsPanelStates[0];

export function subagentsPanelSession(id: string, title: string, cost: number, parentID?: string): Session {
  return {
    id, title, parentID, directory: SUBAGENTS_DIRECTORY, projectID: "fixture",
    cost,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1001 },
  };
}

export function subagentsPanelPermission(sessionID: string): PermissionRequest {
  return { id: "permission", sessionID, action: "read", resources: ["settings.ts"] };
}

export function subagentsPanelForm(sessionID: string): FormRequest {
  return { id: "form", sessionID, title: "Choose a test", fields: [{ key: "confirm", type: "boolean", title: "Include mobile?" }] };
}

export function subagentsPanelRows(state: State): SubagentRow[] {
  return state.agents.map((agent) => {
    const done = agent.status === "idle";
    const failed = agent.status === "failed";
    return {
      child: subagentsPanelSession(agent.id, agent.title, agent.cost ?? 0, SUBAGENTS_PARENT),
      done,
      failed,
      busy: agent.status === "busy",
      finished: (done || failed) && !agent.permission && !agent.form,
      asked: agent.form ?? false,
      blocked: agent.permission ?? false,
      waitingOnBackground: false,
      detached: false,
      agent: undefined,
      modelName: undefined,
      effort: null,
      identity: "",
      cost: agent.cost ?? 0,
      tokens: 0,
      run: agent.report ? { childSessionID: agent.id, state: failed ? "error" : "completed", output: agent.report, reportedAt: 1001 } : null,
      reportLine: agent.report ?? null,
    };
  });
}

export function subagentsPanelDetails(state: State): ReadonlyMap<string, SubagentPanelDetails> {
  return new Map(state.agents.map((agent) => [agent.id, {
    task: agent.task,
    forms: agent.form ? [subagentsPanelForm(agent.id)] : [],
    permissions: agent.permission ? [subagentsPanelPermission(agent.id)] : [],
  }]));
}
