import type { NewWorkflowDraft } from "@/lib/workflows/newWorkflow";

export type NewWorkflowFormState = {
  id: string;
  width: number;
  height: number;
  direction: "ltr" | "rtl";
  edit: string | null;
  draft: NewWorkflowDraft;
};

export const NEW_WORKFLOW_FORM_DIRECTORY = "/workspace/openchamber";

export const NEW_WORKFLOW_FORM_MODEL = { providerId: "opencode-go", modelId: "deepseek-v4.1-flash" };

const TASK = "Every morning, review the issues opened since yesterday and label the ones that need a reply from the maintainer before noon";

export const newWorkflowFormStates: readonly NewWorkflowFormState[] = [
  { id: "new-workflow-form-empty", width: 480, height: 620, direction: "ltr", edit: null, draft: { task: "", start: "manual", when: "" } },
  { id: "new-workflow-form-ready", width: 480, height: 620, direction: "ltr", edit: null, draft: { task: TASK, start: "manual", when: "" } },
  { id: "new-workflow-form-schedule", width: 480, height: 700, direction: "ltr", edit: null, draft: { task: TASK, start: "schedule", when: "Weekdays at 9:00" } },
  { id: "new-workflow-form-event", width: 480, height: 700, direction: "ltr", edit: null, draft: { task: TASK, start: "event", when: "" } },
  { id: "new-workflow-form-no-model", width: 480, height: 620, direction: "ltr", edit: null, draft: { task: TASK, start: "manual", when: "", model: { providerId: "", modelId: "" } } },
  { id: "new-workflow-form-picked-model", width: 480, height: 700, direction: "ltr", edit: null, draft: { task: TASK, start: "event", when: "a pull request is opened", model: { providerId: "zai-coding-plan", modelId: "glm-5.3-flash" }, agent: "plan" } },
  { id: "new-workflow-form-busy", width: 480, height: 620, direction: "ltr", edit: null, draft: { task: TASK, start: "manual", when: "", submission: 1 } },
  { id: "new-workflow-form-edit", width: 480, height: 560, direction: "ltr", edit: "triage-issues", draft: { task: "Also check the docs", start: "manual", when: "" } },
  { id: "new-workflow-form-narrow", width: 280, height: 760, direction: "ltr", edit: null, draft: { task: TASK, start: "schedule", when: "" } },
  { id: "new-workflow-form-rtl", width: 480, height: 700, direction: "rtl", edit: null, draft: { task: "راجع المشكلات المفتوحة كل صباح", start: "event", when: "" } },
];
