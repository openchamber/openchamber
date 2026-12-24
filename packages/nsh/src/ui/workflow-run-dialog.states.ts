import type { JsonValue } from "@/lib/opencode/model";
import type { WorkflowArgsSpec } from "@/lib/workflows/args";

export type WorkflowRunDialogRun = "resolve" | "pending" | "reject";

export type WorkflowRunDialogFixtureState = {
  id: string;
  frame: { width: number; height: number };
  locale?: "ar";
  direction: "ltr" | "rtl";
  title: string;
  notes: string[];
  spec: WorkflowArgsSpec | null;
  from?: JsonValue;
  run: WorkflowRunDialogRun;
};

export const WORKFLOW_RUN_FAILURE = "The server refused the args: release must name a tag that exists.";

const FRAME = { width: 1280, height: 800 };

const everyType: WorkflowArgsSpec = {
  release: { type: "string", required: true, description: "Tag to build from" },
  attempts: { type: "integer", default: 3, description: "How many times a failed agent retries" },
  budget: { type: "number" },
  dryRun: { type: "boolean", description: "Report what would change without writing files" },
  channel: { type: "string", enum: ["stable", "beta", "nightly"], default: "beta" },
  summary: { type: "text", description: "What the run should look at first" },
  paths: { type: "array", items: "string" },
  pulls: { type: "array", items: "number" },
};

const oneField: WorkflowArgsSpec = {
  prs: { type: "array", items: "integer", required: true, description: "Pull requests to finish" },
};

const notes = ["Runs the saved file as it is now.", "The report goes to this session."];

export const workflowRunDialogStates: readonly WorkflowRunDialogFixtureState[] = [
  { id: "workflow-run-dialog", frame: FRAME, direction: "ltr", title: "Run audit-routes", notes, spec: everyType, from: { release: "v1.4.0", dryRun: true, paths: ["src/a.ts", "src/b.ts"], pulls: [12, 15], trigger: { kind: "cron" } }, run: "resolve" },
  { id: "workflow-run-dialog-empty-args", frame: FRAME, direction: "ltr", title: "Run audit-routes", notes, spec: everyType, run: "resolve" },
  { id: "workflow-run-dialog-no-args", frame: FRAME, direction: "ltr", title: "Run nightly-triage", notes: ["Runs the run's own script."], spec: {}, run: "resolve" },
  { id: "workflow-run-dialog-one-field", frame: FRAME, direction: "ltr", title: "Run finish-prs", notes: [], spec: oneField, run: "resolve" },
  {
    id: "workflow-run-dialog-pending",
    frame: FRAME,
    direction: "ltr",
    title: "Run audit-routes",
    notes,
    spec: { release: everyType.release, budget: everyType.budget },
    from: { release: "v1.4.0" },
    run: "pending",
  },
  { id: "workflow-run-dialog-refused", frame: FRAME, direction: "ltr", title: "Run audit-routes", notes, spec: everyType, from: { release: "v9.9.9" }, run: "reject" },
  {
    id: "workflow-run-dialog-choice-invalid",
    frame: FRAME,
    direction: "ltr",
    title: "Run audit-routes",
    notes: [],
    spec: { channel: everyType.channel, target: { type: "string", enum: ["preview", "production"] } },
    from: { channel: "retired" },
    run: "resolve",
  },
  {
    id: "workflow-run-dialog-textarea-first",
    frame: FRAME,
    direction: "ltr",
    title: "Run audit-routes",
    notes: [],
    spec: { summary: everyType.summary, paths: { type: "array" } },
    run: "resolve",
  },
  {
    id: "workflow-run-dialog-long",
    frame: FRAME,
    direction: "ltr",
    title: "Run a saved workflow whose name keeps going well past the width of the dialog title",
    notes: [
      "Runs the saved file as it is now, else the run's own script, with the run's args or the ones this form changed, and keeps the old run's owner.",
      "The report goes to this session.",
    ],
    spec: { "a-very-long-argument-name-that-runs-well-past-the-end-of-the-row": { type: "string", description: "A description long enough to wrap onto a second line inside the dialog's form column." } },
    run: "resolve",
  },
  { id: "workflow-run-dialog-narrow", frame: { width: 360, height: 720 }, direction: "ltr", title: "Run audit-routes", notes, spec: everyType, run: "resolve" },
  {
    id: "workflow-run-dialog-rtl",
    frame: FRAME,
    locale: "ar",
    direction: "rtl",
    title: "تشغيل تدقيق المسارات",
    notes: ["يظهر التقرير في هذه الجلسة."],
    spec: { release: { type: "string", description: "وسم الإصدار" }, channel: everyType.channel },
    run: "resolve",
  },
];

export function workflowRunDialogState(unit: string | undefined) {
  return workflowRunDialogStates.find(({ id }) => id === unit) ?? workflowRunDialogStates[0];
}
