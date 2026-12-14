import type { WorkflowAgent } from "@/lib/workflows/model";

export type WorkflowAgentPlaceState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { agent: WorkflowAgent };
};

const agent = (extra: Partial<WorkflowAgent>): WorkflowAgent => ({ key: "review", label: "Review", phase: null, state: "running", ...extra });

export const workflowAgentPlaceStates: readonly WorkflowAgentPlaceState[] = [
  { id: "workflow-agent-place-here", width: 320, direction: "ltr", props: { agent: agent({ sessionId: "ses_1" }) } },
  { id: "workflow-agent-place-machine", width: 320, direction: "ltr", props: { agent: agent({ sessionId: "ses_1", machine: { id: "m1", name: "Linux VM" } }) } },
  { id: "workflow-agent-place-auto", width: 320, direction: "ltr", props: { agent: agent({ sessionId: "ses_1", machine: { id: "m1", name: "Linux VM" }, chosenByAuto: true }) } },
  { id: "workflow-agent-place-auto-here", width: 320, direction: "ltr", props: { agent: agent({ sessionId: "ses_1", chosenByAuto: true }) } },
  { id: "workflow-agent-place-none", width: 320, direction: "ltr", props: { agent: agent({}) } },
  { id: "workflow-agent-place-narrow", width: 120, direction: "ltr", props: { agent: agent({ sessionId: "ses_1", machine: { id: "m1", name: "A machine with a long name" } }) } },
  { id: "workflow-agent-place-rtl", width: 320, direction: "rtl", props: { agent: agent({ sessionId: "ses_1", machine: { id: "m1", name: "Linux VM" } }) } },
];
