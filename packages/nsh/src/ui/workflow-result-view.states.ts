import type { WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import { workflowRunDetailSchema } from "@/lib/workflows/model";

export const copyLabelKey = "workflows.panel.script.copy";
export const copyFailureKey = "settings.mcp.page.toast.clipboardWriteFailed";
export const copySuccessID = "workflow-result-view-copy-success";
export const copyFailureID = "workflow-result-view-copy-failure";

export const copyValueStates = [
  { id: "workflow-result-view-copy", direction: "ltr", value: "return { checked: 72 };", failed: false },
  { id: "workflow-result-view-copy-denied", direction: "ltr", value: "return { checked: 91 };", failed: true },
  { id: "workflow-result-view-copy-rtl", direction: "rtl", value: "return { checked: 49 };", failed: false, label: "نسخ النص البرمجي" },
] as const;

const run: WorkflowRun = {
  id: "fixture-run",
  parentSessionId: null,
  directory: "/workspace",
  name: "Release audit",
  description: "",
  state: "completed",
  attempt: 1,
  createdAt: 1700000000000,
  currentPhase: null,
  phases: [],
  agents: [],
  steps: [],
  questions: [],
  logs: [],
};

type FixtureJSON = null | boolean | number | string | FixtureJSON[] | { [key: string]: FixtureJSON };

const detail = (result?: FixtureJSON): WorkflowRunDetail =>
  workflowRunDetailSchema.parse({ runId: run.id, logs: [], script: "", result });

const text = detail("Verified the release manifest.");
const rows = detail([
  { Package: "macOS", Checks: 72, Status: "passed" },
  { Package: "Linux", Checks: 91, Status: "passed" },
]);

type StateOptions = {
  status?: WorkflowRun["state"];
  detail?: WorkflowRunDetail | null;
  error?: string;
  failed?: boolean;
  direction?: "ltr" | "rtl";
  narrow?: boolean;
};

function state(name: string, options: StateOptions = {}) {
  return {
    id: `workflow-result-view-${name}`,
    width: options.narrow ? 224 : 384,
    direction: options.direction ?? "ltr",
    props: {
      run: { ...run, state: options.status ?? "completed", error: options.error },
      detail: options.detail ?? null,
      failed: options.failed ?? false,
      narrow: options.narrow ?? false,
    },
  };
}

export const workflowResultColumns = [
  [
    state("awaiting-approval", { status: "awaiting-approval", failed: true }),
    state("running", { status: "running", detail: text }),
    state("waiting", { status: "waiting" }),
    state("declined", { status: "declined", detail: text }),
    state("loading"),
    state("load-failed", { failed: true }),
    state("no-result", { detail: detail(), error: "A completed run does not show its error." }),
    state("null-result", { detail: detail(null) }),
  ],
  [
    state("failed-loading", { status: "failed", error: "The worker lost its connection." }),
    state("failed-load-failed", { status: "failed", error: "The dependency check timed out.", failed: true }),
    state("failed-without-result", { status: "failed", error: "The worker exited before saving its result.", detail: detail(null) }),
    state("stopped-without-result", { status: "stopped", error: "Stopped before the first check.", detail: detail() }),
    state("stopped-with-result-rtl", {
      status: "stopped",
      error: "أُوقف التشغيل قبل التحقق من جميع الحزم.",
      detail: detail("تم التحقق من قائمة الإصدار."),
      direction: "rtl",
      narrow: true,
    }),
    state("failed-with-result-long", {
      status: "failed",
      error: "The release manifest lists builds for this platform, but the worker could verify only the checksums that were available before it lost its connection.",
      detail: detail("Checksums verified before disconnecting."),
      failed: true,
      narrow: true,
    }),
  ],
  [
    state("text", { detail: text }),
    state("text-empty", { detail: detail("") }),
    state("json-scalar", { detail: detail(2048) }),
    state("json-empty-list", { detail: detail([]) }),
    state("json-table", { detail: rows }),
    state("json-cards-narrow", { detail: rows, narrow: true }),
  ],
] as const;
