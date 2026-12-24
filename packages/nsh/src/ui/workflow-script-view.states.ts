import type { HighlightedLinesResult } from "@/components/code/useHighlightedLines";
import type { JsonNode, WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";

const id = "workflow-script-view";
export const fixtureCode = "// A script for <review> & filing\r\n// Done.";
export const fixtureHighlightedLines: HighlightedLinesResult = {
  status: "ready",
  lines: [
    '<span style="color:var(--md-syntax-comment)">// A script for &lt;review&gt; &amp; filing</span>',
    '<span style="color:var(--md-syntax-comment)">// Done.</span>',
  ],
};

export type WorkflowScriptViewState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    detail: WorkflowRunDetail | null;
    failed: boolean;
    liveLogs: WorkflowRun["logs"] | null;
  };
};

const baseDetail: WorkflowRunDetail = {
  runId: "sample",
  script: fixtureCode,
  logs: [{ at: 1_700_000_000_000, message: "Stored log entry" }],
  argsTree: undefined,
};

const saved: NonNullable<WorkflowRunDetail["saved"]> = {
  name: "Review summary",
  path: "/workspace/.openchamber/workflows/review-summary-with-a-long-file-name.js",
  status: "same",
};

const scalar = (text: string, tone: "string" | "number" | "boolean" | "null" = "string"): JsonNode => ({ kind: "scalar", tone, text });
const record: JsonNode = {
  kind: "record",
  entries: [
    ["includeArchived", scalar("true", "boolean")],
    ["writeSummary", scalar("false", "boolean")],
    ["names", { kind: "list", items: [scalar("web"), scalar("desktop"), scalar("الملفات")] }],
    ["retries", scalar("2", "number")],
    ["filter", scalar("null", "null")],
    ["notes", scalar("Review the full summary after the final update")],
    ["details", { kind: "record", entries: [["format", scalar("compact")]] }],
  ],
};

const state = (name: string, props: WorkflowScriptViewState["props"], frame: Partial<Pick<WorkflowScriptViewState, "direction" | "width">> = {}): WorkflowScriptViewState => ({
  id: `${id}-${name}`,
  width: 400,
  direction: "ltr",
  props,
  ...frame,
});

export const workflowScriptViewStates: readonly WorkflowScriptViewState[] = [
  state("loading", { detail: null, failed: false, liveLogs: null }),
  state("failed", { detail: null, failed: true, liveLogs: null }),
  state("unsaved", { detail: { ...baseDetail, logs: [] }, failed: false, liveLogs: null }),
  state("saved", { detail: { ...baseDetail, saved, argsTree: record }, failed: false, liveLogs: null }, { width: 560 }),
  state("changed", { detail: { ...baseDetail, saved: { ...saved, status: "changed" }, argsTree: scalar("Review all files") }, failed: false, liveLogs: null }, { width: 480 }),
  state("missing", { detail: { ...baseDetail, saved: { ...saved, status: "missing" }, argsTree: scalar("null", "null") }, failed: false, liveLogs: [] }),
  state("live", {
    detail: { ...baseDetail, argsTree: { kind: "list", items: [scalar("7", "number"), scalar("true", "boolean")] } },
    failed: false,
    liveLogs: [
      { at: 1_700_000_001_000, message: "Live entry one" },
      { at: 1_700_000_002_000, message: "Live entry two\nwith a second line" },
    ],
  }),
  state("overflow", {
    detail: { ...baseDetail, argsTree: { kind: "list", items: [record] } },
    failed: false,
    liveLogs: Array.from({ length: 20 }, (_, index) => ({ at: 1_700_000_000_000 + index * 1000, message: `Step ${index + 1}` })),
  }),
  state("narrow-rtl", { detail: { ...baseDetail, saved, argsTree: scalar("המילים זורמות משמאל ומימין") }, failed: false, liveLogs: null }, { width: 280, direction: "rtl" }),
];
