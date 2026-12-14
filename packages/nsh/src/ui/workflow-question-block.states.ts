import type { WorkflowQuestion, WorkflowRun } from "@/lib/workflows/model";

export { default as workflowQuestionBlockInteractionStates } from "../../units/workflow-question-block/interactions.json";

export type WorkflowQuestionBlockState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { run: WorkflowRun };
  response: "hold" | "accept" | "reject";
};

const question = (key: string, text: string, choices: string[] | null = null): WorkflowQuestion => ({
  key, question: text, choices, phase: null, askedAt: 1,
});

const run = (id: string, questions: WorkflowQuestion[], overrides?: Partial<WorkflowRun>): WorkflowRun => ({
  id, questions, state: "waiting", parentSessionId: "fixture-session", directory: "/fixture",
  name: "Fixture workflow", description: "", attempt: 1, createdAt: 0, currentPhase: null,
  phases: [], agents: [], steps: [], logs: [], ...overrides,
});

const state = (
  name: string,
  questions: WorkflowQuestion[],
  options: { width?: number; direction?: "rtl"; response?: WorkflowQuestionBlockState["response"]; run?: Partial<WorkflowRun> } = {},
): WorkflowQuestionBlockState => {
  const id = `workflow-question-block-${name}`;
  return {
    id,
    width: options.width ?? 320,
    direction: options.direction ?? "ltr",
    props: { run: run(id, questions, options.run) },
    response: options.response ?? "hold",
  };
};

const releaseQuestion = question("release", "How should the release proceed?", ["Publish now", "Keep as draft"]);
const answeredQuestion = { ...releaseQuestion, answer: { choice: "Publish now", note: "" }, answeredAt: 2 };

export const workflowQuestionBlockColumns = [
  [
    state("choices", [releaseQuestion]),
    state("text", [question("note", "What should the release note say?")]),
    state("failure", [question("retry", "Why is this change needed?", ["Bug fix", "New feature"])], { response: "reject" }),
  ],
  [
    state("multiple", [
      answeredQuestion,
      question("first", "Which build?", ["Stable", "Canary"]),
      question("second", "Where should it go?", []),
    ], { response: "accept", run: { state: "running", origin: "panel" } }),
    state("empty", [answeredQuestion]),
    state("closed", [releaseQuestion], { run: { state: "completed" } }),
  ],
  [
    state("narrow", [question("long", "Vérifier les fichiers\net les traductions\navant publication ?", ["Confirmer", "Reporter"])], { width: 192 }),
    state("rtl", [question("rtl", "أي إصدار تريد نشره؟", ["الإصدار المستقر", "Canary"])], { direction: "rtl" }),
  ],
] as const;

export const workflowQuestionBlockStates = workflowQuestionBlockColumns.flat();
export const workflowQuestionBlockFailure = "The answer was rejected by the fixture.";
export const workflowQuestionBlockToastID = "workflow-question-block-error-toast";
