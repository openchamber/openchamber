import { signal, untracked } from "nsh";

import { holdOpenPlan } from "@/components/session/project-context/openPlanViews";
import { openSessionOrRun } from "@/lib/multirun/openSessionOrRun";
import { resolveProjectContextId, type ProjectPlanLink, type ProjectRef } from "@/lib/projectContextApi";
import { useProjectContextStore } from "@/stores/useProjectContextStore";

import { t } from "../lib/i18n";
import type { KnowledgeMenuItem } from "./knowledge-actions";
import { pendingKnowledgeDeletes, scheduleKnowledgeDelete } from "./pending-knowledge-deletes";
import { toast } from "./toast";
import { ToasterScope } from "./toaster-scope";

type PlanMenuItem = KnowledgeMenuItem & { id: "open-session" | "move" | "delete" };

const planDeleteKey = (project: ProjectRef, planId: string) => `plan:${resolveProjectContextId(project)}:${planId}`;

export const isPlanPendingDelete = (project: ProjectRef, planId: string): boolean => pendingKnowledgeDeletes().has(planDeleteKey(project, planId));

export function PlanActions(onMoved?: (projectId: string, previousId: string, movedId: string) => void) {
  const toasterId = ToasterScope();
  const movingPlanId = signal<string | null>(null);

  const move = async (project: ProjectRef, plan: ProjectPlanLink) => {
    if (untracked(movingPlanId)) return;
    movingPlanId.set(plan.id);
    const failed = (detail?: string | null) => toast.error(t("rightSidebar.contextNotesTodo.toast.movePlanFailed"), detail ? { description: detail } : undefined);
    try {
      const projectId = resolveProjectContextId(project);
      const held = await holdOpenPlan(projectId, plan.id);
      try {
        if (!held.saved) {
          failed(t("rightSidebar.contextNotesTodo.toast.movePlanUnsaved"));
          return;
        }
        const store = useProjectContextStore.getState();
        const movedId = await store.movePlan(project, plan.id, plan.source === "shared" ? "unshare" : "share");
        if (movedId) onMoved?.(projectId, plan.id, movedId);
        else failed(store.getEntry(project).error);
      } finally {
        held.release();
      }
    } finally {
      movingPlanId.set(null);
    }
  };

  const remove = (project: ProjectRef, planId: string) => scheduleKnowledgeDelete({
    key: planDeleteKey(project, planId),
    message: t("rightSidebar.contextNotesTodo.deleted.plan"),
    undoLabel: t("rightSidebar.contextNotesTodo.undo"),
    run: () => useProjectContextStore.getState().deletePlan(project, planId),
    onFailure: () => toast.error(t("rightSidebar.contextNotesTodo.toast.deletePlanFailed")),
    toasterId,
  });

  const actionsFor = (project: ProjectRef, plan: ProjectPlanLink, onDeleted?: () => void): PlanMenuItem[] => {
    const shared = plan.source === "shared";
    const sessionId = plan.session?.sessionId;
    return [
      ...(sessionId ? [{
        id: "open-session" as const,
        label: t("rightSidebar.contextNotesTodo.plans.session.open"),
        onSelect: () => openSessionOrRun(sessionId),
      }] : []),
      {
        id: "move",
        label: t(shared ? "rightSidebar.contextNotesTodo.plans.menu.makePersonal" : "rightSidebar.contextNotesTodo.plans.menu.share"),
        hint: t(shared ? "rightSidebar.contextNotesTodo.plans.makePersonal" : "rightSidebar.contextNotesTodo.plans.share"),
        disabled: movingPlanId() === plan.id,
        onSelect: () => void move(project, plan),
      },
      {
        id: "delete",
        label: t("rightSidebar.contextNotesTodo.plans.deletePlan"),
        destructive: true,
        onSelect: () => {
          onDeleted?.();
          remove(project, plan.id);
        },
      },
    ];
  };

  return { actionsFor, movingPlanId: () => movingPlanId() };
}
