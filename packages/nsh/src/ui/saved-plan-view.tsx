import { effect, signal, untracked } from "nsh";

import { registerOpenPlan } from "@/components/session/project-context/openPlanViews";
import { observeProjectContext } from "@/lib/projectContextSync";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { fetchProjectPlan, parsePlanMarkdown, resolveProjectContextId } from "@/lib/projectContextApi";
import type { SavedProjectPlanTarget } from "@/lib/projectContextApi";
import { useProjectContextStore } from "@/stores/useProjectContextStore";

import { memo, track } from "../state/bind";
import { PlanView } from "./plan-view";
import type { PlanDocument, PlanViewProps } from "./plan-view";

export type SavedPlanViewProps = Omit<PlanViewProps, "document" | "progress" | "savePlan" | "parsePlanMarkdown" | "onRegisterOpenPlan" | "readDocument" | "subscribeChanges"> & {
  savedProjectPlan: SavedProjectPlanTarget;
};

const planKey = (target: SavedProjectPlanTarget) => `${resolveProjectContextId(target.projectRef)}\u0000${target.planId}`;

export async function savePlanDocument(target: SavedProjectPlanTarget, text: string): Promise<void> {
  const saved = await useProjectContextStore.getState().savePlan(target.projectRef, target.planId, text);
  if (!saved) throw new Error("Plan save rejected: the plan no longer exists");
}

export function SavedPlanView(props: SavedPlanViewProps) {
  const planDocument = signal<PlanDocument>({ status: "loading" });
  const progress = memo(() => {
    const { projectRef, planId } = props.savedProjectPlan;
    return track(useProjectContextStore).entries[resolveProjectContextId(projectRef)]?.plans.find((plan) => plan.id === planId)?.progress;
  });
  effect(() => {
    const target = props.savedProjectPlan;
    const key = planKey(target);
    const runtime = getRuntimeKey();
    let cancelled = false;
    untracked(() => planDocument.set({ status: "loading" }));
    void fetchProjectPlan(target.projectRef, target.planId).then((plan) => {
      if (cancelled || getRuntimeKey() !== runtime) return;
      planDocument.set(plan ? { status: "ready", key, raw: plan.raw, path: plan.path ?? null } : { status: "error", error: "Plan not found" });
    }, (error: unknown) => {
      if (cancelled) return;
      planDocument.set({ status: "error", error: error instanceof Error ? error.message : "Plan load failed" });
    });
    return () => { cancelled = true; };
  });
  return (
    <PlanView
      {...props}
      document={planDocument()}
      progress={progress()}
      parsePlanMarkdown={parsePlanMarkdown}
      savePlan={savePlanDocument}
      onRegisterOpenPlan={(target, view) => registerOpenPlan(resolveProjectContextId(target.projectRef), target.planId, view)}
      readDocument={() => fetchProjectPlan(props.savedProjectPlan.projectRef, props.savedProjectPlan.planId).then((plan) => plan?.raw ?? null)}
      subscribeChanges={(onChange) => observeProjectContext(props.savedProjectPlan.projectRef, async () => onChange())}
    />
  );
}
