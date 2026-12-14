import type { NodePlanViewProps } from "./node-plan-view";

type NodePlanViewState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  props: Pick<NodePlanViewProps, "plan">;
};

function plan(raw: string | null): NodePlanViewProps["plan"] {
  return { sessionId: "session-plan", directory: "/workspace", title: "Plan", raw };
}

export const nodePlanViewStates: readonly NodePlanViewState[] = [
  {
    id: "node-plan-view-base",
    width: 320,
    height: 128,
    direction: "ltr",
    props: { plan: plan("# Migration\n\n  - Keep `plan.raw` verbatim") },
  },
  {
    id: "node-plan-view-empty",
    width: 320,
    height: 64,
    direction: "ltr",
    props: { plan: plan("") },
  },
  {
    id: "node-plan-view-error",
    width: 320,
    height: 64,
    direction: "ltr",
    props: { plan: plan(null) },
  },
  {
    id: "node-plan-view-narrow",
    width: 168,
    height: 184,
    direction: "ltr",
    props: { plan: plan("identifiantDePublicationSansAucunEspace") },
  },
  {
    id: "node-plan-view-rtl",
    width: 320,
    height: 80,
    direction: "rtl",
    props: { plan: plan("1. Vérifier le résultat") },
  },
  {
    id: "node-plan-view-overflow",
    width: 320,
    height: 104,
    direction: "ltr",
    props: { plan: plan("Draft\nCheck\nList edits\nReview\nCompare\nRevise\nVerify\nPublish") },
  },
];
