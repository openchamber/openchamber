import { z } from 'zod';


const agentStateSchema = z.enum(['queued', 'running', 'completed', 'failed', 'stopped']);
export const workflowRunStateSchema = z.enum(['awaiting-approval', 'running', 'waiting', 'completed', 'failed', 'stopped', 'declined']);

const workflowAgentSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  phase: z.string().nullable(),
  state: agentStateSchema,
  sessionId: z.string().min(1).optional(),
  machine: z.object({ id: z.string().min(1), name: z.string() }).optional(),
  chosenByAuto: z.literal(true).optional(),
  directory: z.string().min(1).optional(),
  replayed: z.boolean().optional(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  model: z.string().optional(),
  usage: z.object({
    cost: z.number(),
    input: z.number(),
    output: z.number(),
    reasoning: z.number(),
    cacheRead: z.number(),
    cacheWrite: z.number(),
  }).optional(),
  error: z.string().optional(),
  preview: z.string().optional(),
});

const workflowStepSchema = z.object({
  key: z.string().min(1),
  name: z.string(),
  phase: z.string().nullable(),
  state: z.enum(['completed', 'failed']),
  replayed: z.boolean().optional(),
  startedAt: z.number(),
  endedAt: z.number(),
  error: z.string().optional(),
  preview: z.string().optional(),
});

const workflowQuestionSchema = z.object({
  key: z.string().min(1),
  question: z.string(),
  choices: z.array(z.string()).nullable(),
  phase: z.string().nullable(),
  replayed: z.boolean().optional(),
  askedAt: z.number(),
  answeredAt: z.number().optional(),
  answer: z.object({ choice: z.string().nullable(), note: z.string() }).optional(),
});

const workflowPlannedPhaseSchema = z.object({
  phase: z.string().nullable(),
  models: z.array(z.string()),
  sessionModel: z.boolean(),
  scriptModel: z.boolean(),
  agents: z.number().nullable(),
});

export const workflowRunSchema = z.object({
  id: z.string().min(1),
  version: z.number().optional(),
  origin: z.literal('panel').optional(),
  trigger: z.object({ key: z.string(), index: z.number(), kind: z.enum(['cron', 'event', 'webhook']) }).optional().catch(undefined),
  savedName: z.string().optional().catch(undefined),
  parentSessionId: z.string().min(1).nullable(),
  directory: z.string(),
  name: z.string(),
  description: z.string(),
  state: workflowRunStateSchema,
  resumable: z.boolean().optional(),
  attempt: z.number(),
  createdAt: z.number(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  currentPhase: z.string().nullable(),
  phases: z.array(z.string()),
  plan: z.array(workflowPlannedPhaseSchema).optional().catch(undefined),
  agents: z.array(workflowAgentSchema),
  steps: z.array(workflowStepSchema).default([]),
  questions: z.array(workflowQuestionSchema).default([]),
  logs: z.array(z.object({ at: z.number(), message: z.string() })),
  error: z.string().optional(),
  resultPreview: z.string().optional(),
});

export type WorkflowRun = z.infer<typeof workflowRunSchema>;
export type WorkflowPlannedPhase = z.infer<typeof workflowPlannedPhaseSchema>;
export type WorkflowRunState = WorkflowRun['state'];
export type WorkflowAgent = z.infer<typeof workflowAgentSchema>;
export type WorkflowAgentState = WorkflowAgent['state'];
export type WorkflowStep = z.infer<typeof workflowStepSchema>;
export type WorkflowQuestion = z.infer<typeof workflowQuestionSchema>;

export const workflowQuestionPageId = (run: Pick<WorkflowRun, 'id' | 'origin'>, key: string): string => `workflow:${run.origin === 'panel' ? 'panel:' : ''}${run.id}:${key}`;

export const panelWorkflowRunOfPage = (pageId: string): string | null => /^workflow:panel:([^:]+):/.exec(pageId)?.[1] ?? null;

export const openWorkflowQuestions = (run: WorkflowRun): WorkflowQuestion[] => (
  run.state === 'running' || run.state === 'waiting' ? run.questions.filter((question) => !question.answer) : []
);

export const canResumeWorkflowRun = (run: WorkflowRun): boolean => (
  run.resumable ?? ((run.state === 'failed' || run.state === 'stopped') && run.version !== 1)
);

export const workflowRunListSchema = z.object({ runs: z.array(workflowRunSchema) });

export type JsonNode =
  | { kind: 'scalar'; text: string; tone: 'string' | 'number' | 'boolean' | 'null' }
  | { kind: 'list'; items: JsonNode[] }
  | { kind: 'record'; entries: [string, JsonNode][] };

const jsonNodeSchema: z.ZodType<JsonNode> = z.lazy(() => z.union([
  z.string().transform((text): JsonNode => ({ kind: 'scalar', text, tone: 'string' })),
  z.number().transform((value): JsonNode => ({ kind: 'scalar', text: String(value), tone: 'number' })),
  z.boolean().transform((value): JsonNode => ({ kind: 'scalar', text: String(value), tone: 'boolean' })),
  z.null().transform((): JsonNode => ({ kind: 'scalar', text: 'null', tone: 'null' })),
  z.array(jsonNodeSchema).transform((items): JsonNode => ({ kind: 'list', items })),
  z.record(z.string(), jsonNodeSchema).transform((record): JsonNode => ({ kind: 'record', entries: Object.entries(record) })),
]));

const workflowAnswerSchema = z.union([
  z.string().transform((text) => ({ kind: 'text' as const, text })),
  z.json().transform((value) => ({ kind: 'json' as const, value, tree: jsonNodeSchema.parse(value) })),
]);

export type WorkflowAnswer = z.infer<typeof workflowAnswerSchema>;

export const workflowRunDetailSchema = z.object({
  runId: z.string().min(1),
  logs: z.array(z.object({ at: z.number(), message: z.string() })),
  script: z.string(),
  args: z.json().optional(),
  result: workflowAnswerSchema.optional(),
  saved: z.object({ name: z.string(), path: z.string(), status: z.enum(['same', 'changed', 'missing']) }).nullish().catch(undefined),
}).transform((detail) => ({ ...detail, argsTree: detail.args === undefined ? undefined : jsonNodeSchema.parse(detail.args) }));

export type WorkflowRunDetail = z.infer<typeof workflowRunDetailSchema>;

export const workflowAgentDetailSchema = z.object({
  key: z.string().min(1),
  prompt: z.string(),
  schema: z.json().optional(),
  result: workflowAnswerSchema.optional(),
  error: z.string().optional(),
});

export type WorkflowAgentDetail = z.infer<typeof workflowAgentDetailSchema>;

export const workflowAgentTokens = (agent: WorkflowAgent): number | null => (
  agent.usage ? agent.usage.input + agent.usage.output + agent.usage.reasoning + agent.usage.cacheWrite : null
);

type WorkflowRunTotals = { tokens: number; cost: number; measured: number };

export const workflowAgentsTotals = (agents: readonly WorkflowAgent[]): WorkflowRunTotals => {
  let tokens = 0;
  let cost = 0;
  let measured = 0;
  for (const agent of agents) {
    if (agent.replayed || !agent.usage) continue;
    tokens += workflowAgentTokens(agent) ?? 0;
    cost += agent.usage.cost;
    measured += 1;
  }
  return { tokens, cost, measured };
};

export const workflowRunTotals = (run: WorkflowRun): WorkflowRunTotals => workflowAgentsTotals(run.agents);

export const isWorkflowRunOpen = (run: WorkflowRun): boolean => run.state === 'running' || run.state === 'waiting' || run.state === 'awaiting-approval';

type WorkflowPhaseGroup = {
  title: string | null;
  agents: WorkflowAgent[];
  steps: WorkflowStep[];
  questions: WorkflowQuestion[];
  done: number;
  running: number;
  failed: number;
};

export const groupWorkflowAgentsByPhase = (run: WorkflowRun): WorkflowPhaseGroup[] => {
  const groups = new Map<string | null, { agents: WorkflowAgent[]; steps: WorkflowStep[]; questions: WorkflowQuestion[] }>();
  const groupOf = (title: string | null) => {
    const group = groups.get(title) ?? { agents: [], steps: [], questions: [] };
    groups.set(title, group);
    return group;
  };
  for (const title of run.phases) groupOf(title);
  for (const agent of run.agents) groupOf(agent.phase).agents.push(agent);
  for (const step of run.steps) groupOf(step.phase).steps.push(step);
  for (const question of run.questions) groupOf(question.phase).questions.push(question);
  return [...groups.entries()]
    .filter(([title, { agents, steps, questions }]) => title !== null || agents.length > 0 || steps.length > 0 || questions.length > 0)
    .map(([title, { agents, steps, questions }]) => ({
      title,
      agents,
      steps,
      questions,
      done: agents.filter((agent) => agent.state === 'completed').length,
      running: agents.filter((agent) => agent.state === 'running').length,
      failed: agents.filter((agent) => agent.state === 'failed' || agent.state === 'stopped').length,
    }));
};
