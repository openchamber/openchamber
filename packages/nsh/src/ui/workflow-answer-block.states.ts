import { workflowAgentDetailSchema } from "@/lib/workflows/model";
import type { WorkflowAnswer } from "@/lib/workflows/model";

function answer(result: Extract<WorkflowAnswer, { kind: "json" }>["value"]): WorkflowAnswer {
  const detail = workflowAgentDetailSchema.parse({ key: "fixture-agent", prompt: "Report the result.", result });
  if (detail.result === undefined) throw new Error("Missing fixture answer");
  return detail.result;
}

export type WorkflowAnswerBlockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  answer: WorkflowAnswer;
  raw?: boolean;
};

export const WORKFLOW_ANSWER_LOCALE = "uk";
export const WORKFLOW_ANSWER_BASE = "workflow-answer-block-base";

const findings = answer({ findings: [{ file: "a.ts", line: 3 }, { file: "b.ts", line: 3 }] });
const summary = answer({ status: "Ready", count: 3 });
const state = (name: string, result: WorkflowAnswer, options: Partial<Pick<WorkflowAnswerBlockState, "width" | "direction" | "raw">> = {}): WorkflowAnswerBlockState =>
  ({ id: `workflow-answer-block-${name}`, width: 300, direction: "ltr", answer: result, ...options });

export const workflowAnswerBlockColumns = [
  [
    state("base", summary),
    state("raw", summary, { raw: true }),
    state("text", answer("## Found 2\n\nReview **both files** and keep ~draft~.")),
    state("empty-text", answer("")),
  ],
  [
    state("findings", findings),
    state("mixed-list", answer([true, null, { item: "In review" }, [], ["Next", 2]])),
    state("scalar", answer(false)),
    state("empty-array", answer([])),
    state("empty-record", answer({})),
  ],
  [
    state("narrow", answer({
      title: "abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz",
      note: "First pass\nSecond pass",
      short: "Summary",
    }), { width: 180 }),
    state("rtl", answer({ title: "نتيجة العمل", branch: "main", done: true }), { direction: "rtl" }),
    state("rtl-raw", answer({ branch: "main" }), { direction: "rtl", raw: true, width: 180 }),
  ],
] as const;

export const workflowAnswerBlockStates = workflowAnswerBlockColumns.flat();
