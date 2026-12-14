import type { Message, Part } from "@/lib/opencode/model";
import type { WorkflowAgent, WorkflowRun } from "@/lib/workflows/model";
import type { WorkflowAgentWait } from "./workflow-live-column";

export const workDirectory = "/work/workflow";
export const messageID = "msg-fixture";
export const sessionID = "ses-fixture";
export const agentText = "The remaining branch is ready for review.\n\nПеревірка завершена.";
export const calls = [
  { text: "Read one.ts", running: false },
  { text: "Read two.ts", running: false },
  { text: "Read three.ts", running: true },
];
export const message: Message = { id: messageID, sessionID, role: "assistant", agent: "fixture", providerID: "local", modelID: "fixture-model", time: { created: 1, completed: 2 } };
export const parts: Part[] = [
  { id: "part-text", sessionID, messageID, type: "text", text: agentText },
  ...["one.ts", "two.ts", "three.ts"].map((name, index): Part => ({
    id: `part-${index}`, sessionID, messageID, type: "tool", callID: `call-${index}`, tool: "read",
    state: index === 2 ? { status: "running", input: { filePath: `${workDirectory}/${name}` }, time: { start: 1 } }
      : { status: "completed", input: { filePath: `${workDirectory}/${name}` }, time: { start: 1, end: 2 }, output: "" },
  })),
];

const agent: WorkflowAgent = {
  key: "review", label: "Review the release / Перевірити зміни", phase: "Review", state: "running", directory: workDirectory,
  startedAt: 1000, endedAt: 3600, model: "local/fixture-model",
  usage: { cost: 0, input: 1100, output: 300, reasoning: 100, cacheRead: 400, cacheWrite: 0 },
};
const other: WorkflowAgent = { key: "build", label: "Build", phase: null, state: "completed" };
const run = (agents: WorkflowAgent[]): WorkflowRun => ({
  id: "fixture-run", directory: workDirectory, parentSessionId: null, name: "Review", description: "Fixture run",
  state: "running", attempt: 1, createdAt: 100, currentPhase: "Review", phases: ["Review"], agents, steps: [], questions: [], logs: [],
});

type State = { id: string; run: WorkflowRun; selected: string | null; width: number; rtl: boolean; wait: WorkflowAgentWait; trail: boolean };
const state = (id: string, change: Partial<State> = {}): State => ({
  id: `workflow-live-column-${id}`, run: run([agent, other]), selected: null, width: 360, rtl: false, wait: null, trail: false, ...change,
});
const withSession = { ...agent, sessionId: sessionID, machine: { id: "remote", name: "Remote computer" }, chosenByAuto: true } satisfies WorkflowAgent;
export const workflowLiveStates = [
  state("base"),
  state("empty", { run: run([other]) }),
  state("missing-selected", { selected: "missing" }),
  state("focus", { selected: agent.key }),
  state("queued", { selected: agent.key, run: run([{ ...agent, state: "queued", startedAt: undefined, endedAt: undefined }]) }),
  state("failed", { selected: agent.key, run: run([{ ...other, key: agent.key, state: "failed", error: "The tool did not answer." }]) }),
  state("stopped", { selected: agent.key, run: run([{ ...other, key: agent.key, state: "stopped" }]) }),
  state("completed", { selected: other.key }),
  state("replayed", { selected: agent.key, run: run([{ ...agent, replayed: true }]) }),
  state("trail", { run: run([withSession]), trail: true }),
  state("focused-trail", { run: run([withSession]), trail: true, selected: agent.key }),
  state("permission", { run: run([withSession]), wait: "permission" }),
  state("question", { run: run([withSession]), wait: "question" }),
  state("focused-question", { run: run([withSession]), wait: "question", selected: agent.key }),
  state("narrow", { width: 220 }),
  state("rtl", { rtl: true }),
];

export const workflowLiveState = (id: string) => workflowLiveStates.find((item) => item.id === id) ?? workflowLiveStates[0];
