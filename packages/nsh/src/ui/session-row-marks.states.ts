import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";

type StateContent =
  | { mark: "goal"; goal: SessionGoalPayload }
  | { mark: "pinned" }
  | { mark: "folder"; directory: string | null | undefined; presence: "unknown" | "available" | "missing"; machine?: string; translated?: true }
  | { mark: "hub"; hub: string }
  | { mark: "spinner"; aiRenaming: boolean }
  | { mark: "done"; className?: string }
  | { mark: "pending"; hasPermission: boolean; hasForm: boolean; actionable: boolean };

export type SessionRowMarksState = StateContent & { id: string; width: number; direction: "ltr" | "rtl" };

function state(name: string, content: StateContent, width = 320, direction: "ltr" | "rtl" = "ltr"): SessionRowMarksState {
  return { ...content, id: `session-row-marks-${name}`, width, direction };
}

function goal(status: SessionGoalPayload["status"]): SessionGoalPayload {
  return {
    id: `goal-${status}`, objective: "Finish the review", objectiveFile: false, status, tokenBudget: null,
    tokensUsed: 0, turnsUsed: 0, statusReason: "", evaluationProviderID: "", evaluationModelID: "",
    lastAccountedMessageID: "", createdAt: 0, updatedAt: 0,
  };
}

export const folderMachineId = "f0f00f5875a1";
export const longHub = "Northwest Engineering Integration and Validation Hub";

export const sessionRowMarksStates: readonly SessionRowMarksState[] = [
  state("goal-active", { mark: "goal", goal: goal("active") }),
  state("goal-paused", { mark: "goal", goal: goal("paused") }),
  state("goal-blocked", { mark: "goal", goal: goal("blocked") }),
  state("goal-budget-limited", { mark: "goal", goal: goal("budgetLimited") }),
  state("goal-complete", { mark: "goal", goal: goal("complete") }),
  state("pinned", { mark: "pinned" }),
  state("folder-available", { mark: "folder", directory: "/present", presence: "available" }),
  state("folder-unknown", { mark: "folder", directory: "/unknown", presence: "unknown" }),
  state("folder-null", { mark: "folder", directory: null, presence: "unknown" }),
  state("folder-undefined", { mark: "folder", directory: undefined, presence: "unknown" }),
  state("folder-local", { mark: "folder", directory: "/gone", presence: "missing" }),
  state("folder-machine", { mark: "folder", directory: `/nodes/${folderMachineId}/gone`, presence: "missing", machine: "Studio" }),
  state("folder-machine-fallback", { mark: "folder", directory: "/nodes/0123456789ab/gone", presence: "missing" }),
  state("folder-rtl", { mark: "folder", directory: "/gone", presence: "missing", translated: true }, 320, "rtl"),
  state("hub-narrow", { mark: "hub", hub: longHub }, 64),
  state("moving", { mark: "spinner", aiRenaming: false }),
  state("renaming", { mark: "spinner", aiRenaming: true }),
  state("done", { mark: "done" }),
  state("done-custom", { mark: "done", className: "ms-2 opacity-50" }),
  state("pending-open", { mark: "pending", hasPermission: true, hasForm: true, actionable: true }),
  state("pending-permission-open", { mark: "pending", hasPermission: true, hasForm: false, actionable: true }),
  state("pending-form-open", { mark: "pending", hasPermission: false, hasForm: true, actionable: true }),
  state("pending-permission", { mark: "pending", hasPermission: true, hasForm: false, actionable: false }),
  state("pending-form", { mark: "pending", hasPermission: false, hasForm: true, actionable: false }),
  state("pending-passive-rtl", { mark: "pending", hasPermission: true, hasForm: true, actionable: false }, 64, "rtl"),
  state("pending-none", { mark: "pending", hasPermission: false, hasForm: false, actionable: true }),
];

export const sessionRowMarksFrame = { paddingInline: 340, paddingBlock: 44, height: 20, gap: 8, rowGap: 4 };
