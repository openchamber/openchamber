import { z } from 'zod';
import type fs from 'node:fs/promises';
import type pathModule from 'node:path';

import { isString } from '../shared/guards.js';

const DIRECTORY_NAME = 'workflow-runs';
const FILE_VERSION = 2;
const MAX_FINISHED_PER_WORKFLOW = 500;

const RUN_ID_PATTERN = /^wf_[A-Za-z0-9]{8,40}$/;

const usageSchema = z.object({
  cost: z.number(),
  input: z.number(),
  output: z.number(),
  reasoning: z.number(),
  cacheRead: z.number(),
  cacheWrite: z.number(),
});

export const deliveredTurnSchema = z.object({
  turn: z.string().min(1),
  outcome: z.object({
    state: z.enum(['completed', 'error', 'cancelled']),
    text: z.string(),
    errorMessage: z.string(),
    answer: z.object({ value: z.unknown() }).optional(),
  }),
  usage: z.object({ model: z.string().nullable(), usage: usageSchema }).nullable(),
});

const agentSchema = z.object({
  key: z.string().min(1),
  label: z.string(),
  phase: z.string().nullable(),
  prompt: z.string(),
  agent: z.string().optional(),
  model: z.string().optional(),
  schema: z.unknown().optional(),
  callName: z.string().optional(),
  sessionId: z.string().optional(),
  afterIdleId: z.string().nullable().optional(),
  startPending: z.boolean().optional(),
  turnAttempt: z.number().int().min(1).optional(),
  pendingFollowUp: z.object({ attempt: z.number().int().min(2), text: z.string() }).optional(),
  submitted: z.object({ value: z.unknown() }).optional(),
  node: z.object({ nodeId: z.string().min(1), name: z.string(), directory: z.string().min(1) }).optional(),
  delivered: deliveredTurnSchema.optional(),
  modelUsed: z.string().optional(),
  usage: usageSchema.optional(),
  state: z.enum(['queued', 'running', 'completed', 'failed', 'stopped']),
  replayed: z.boolean().optional(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

const stepSchema = z.object({
  key: z.string().min(1),
  name: z.string(),
  phase: z.string().nullable(),
  state: z.enum(['completed', 'failed']),
  replayed: z.boolean().optional(),
  startedAt: z.number(),
  endedAt: z.number(),
  result: z.unknown().optional(),
  error: z.string().optional(),
});

const questionSchema = z.object({
  key: z.string().min(1),
  question: z.string(),
  choices: z.array(z.string()).nullable(),
  phase: z.string().nullable(),
  replayed: z.boolean().optional(),
  askedAt: z.number(),
  answeredAt: z.number().optional(),
  answer: z.object({ choice: z.string().nullable(), note: z.string() }).optional(),
});

const V1_STATES = ['awaiting-approval', 'running', 'completed', 'failed', 'stopped', 'declined'] as const;
const RUN_STATES = [...V1_STATES, 'waiting'] as const;
const agentCancellationSchema = z.object({ directory: z.string().min(1), requestId: z.string().min(1) });
export type AgentCancellation = z.infer<typeof agentCancellationSchema>;

const runFields = {
  id: z.string().regex(RUN_ID_PATTERN),
  parentSessionId: z.string().min(1).nullable(),
  directory: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  phases: z.array(z.string()),
  script: z.string(),
  args: z.unknown().optional(),
  attempt: z.number().int().nonnegative(),
  agentsStarted: z.number().int().nonnegative().optional(),
  createdAt: z.number(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  ownerPid: z.number().int().positive().optional(),
  ownerStartedAt: z.string().min(1).optional(),
  currentPhase: z.string().nullable(),
  agents: z.array(agentSchema),
  logs: z.array(z.object({ at: z.number(), message: z.string() })),
  result: z.unknown().optional(),
  error: z.string().optional(),
  report: z.object({ messageId: z.string(), delivered: z.boolean(), resume: z.boolean() }).optional(),
  pendingAgentCancellations: z.array(agentCancellationSchema).optional(),
  stopRequested: z.string().optional(),
};

const carriedSchema = z.object({
  agents: z.array(agentSchema),
  steps: z.array(stepSchema),
  questions: z.array(questionSchema),
});

const currentRunSchema = z.object({
  version: z.union([z.literal(1), z.literal(FILE_VERSION)]),
  ...runFields,
  state: z.enum(RUN_STATES),
  steps: z.array(stepSchema),
  questions: z.array(questionSchema),
  carried: carriedSchema.optional(),
  wakePending: z.boolean().optional(),
  origin: z.literal('panel').optional(),
  trigger: z.object({ key: z.string().min(1), index: z.number().int().nonnegative(), kind: z.enum(['cron', 'event', 'webhook']) }).optional(),
  readOnly: z.literal(true).optional(),
  savedName: z.string().min(1).optional(),
  inline: z.literal(true).optional(),
  fromTrigger: z.literal(true).optional(),
});

export type WorkflowRun = z.infer<typeof currentRunSchema>;
export type WorkflowAgent = z.infer<typeof agentSchema>;
export type WorkflowStep = z.infer<typeof stepSchema>;
export type WorkflowQuestion = z.infer<typeof questionSchema>;

const runSchema = z.union([
  currentRunSchema,
  z.object({ version: z.literal(1), ...runFields, state: z.enum(V1_STATES) })
    .transform((run): WorkflowRun => ({ ...run, steps: [], questions: [] })),
]);

export interface WorkflowRunStore {
  version: typeof FILE_VERSION;
  load: () => Promise<void>;
  save: (run: WorkflowRun, delivery?: { record: WorkflowAgent; turn: NonNullable<WorkflowAgent['delivered']> }) => Promise<void>;
  get: (id: string) => Promise<WorkflowRun | null>;
  list: () => Promise<WorkflowRun[]>;
  remove: (id: string) => Promise<boolean>;
  flush: () => Promise<void>;
  saveState: (id: string, state: Uint8Array) => Promise<void>;
  takeState: (id: string) => Promise<Uint8Array | null>;
  removeState: (id: string) => Promise<void>;
}

interface WorkflowRunStoreOptions {
  fsPromises: Pick<typeof fs, 'readdir' | 'readFile' | 'rename' | 'mkdir' | 'writeFile' | 'rm'>;
  path: Pick<typeof pathModule, 'join'>;
  dataDir: string;
  now?: () => number;
  lighten?: ((run: WorkflowRun) => WorkflowRun) | null;
  finishedPerWorkflow?: number;
}

const hasCode = (value: unknown): value is { code: unknown } => value !== null
  && (typeof value === 'object' || typeof value === 'function') && 'code' in value;

export const isWorkflowRunId = (value: string) => isString(value) && RUN_ID_PATTERN.test(value);

const isFinished = (run: WorkflowRun) => run.state !== 'running' && run.state !== 'awaiting-approval' && run.state !== 'waiting';

const workflowOfRun = (run: Pick<WorkflowRun, 'savedName' | 'name'>) => run.savedName ?? run.name;

export const createWorkflowRunStore = ({ fsPromises, path, dataDir, now = Date.now, lighten = null, finishedPerWorkflow = MAX_FINISHED_PER_WORKFLOW }: WorkflowRunStoreOptions): WorkflowRunStore => {
  const directory = path.join(dataDir, DIRECTORY_NAME);
  const runs = new Map<string, WorkflowRun>();
  const lightRuns = new WeakSet<WorkflowRun>();
  const isSettled = (run: WorkflowRun) => isFinished(run) && (!run.report || run.report.delivered) && !run.pendingAgentCancellations?.length;
  const held = (run: WorkflowRun) => {
    if (!lighten || !isSettled(run)) return run;
    const light = lighten(run);
    lightRuns.add(light);
    return light;
  };
  let loadPromise: Promise<void> | null = null;
  let writeChain = Promise.resolve();

  const fileFor = (id: string) => path.join(directory, `${id}.json`);
  const stateFileFor = (id: string) => path.join(directory, `${id}.state`);

  const readAll = async () => {
    let names;
    try {
      names = await fsPromises.readdir(directory);
    } catch (error) {
      if (hasCode(error) && error.code === 'ENOENT') return;
      throw error;
    }
    for (const name of names) {
      if (!name.endsWith('.json')) continue;
      const filePath = path.join(directory, name);
      const parsed = runSchema.safeParse(await fsPromises.readFile(filePath, 'utf8').then(JSON.parse).catch(() => null));
      if (parsed.success) {
        runs.set(parsed.data.id, held(parsed.data));
      } else {
        const aside = `${filePath}.corrupt-${now()}`;
        await fsPromises.rename(filePath, aside).catch(() => undefined);
        console.warn(`[workflows] run file ${name} was unreadable and moved to ${aside}`);
      }
    }
  };

  const load = () => {
    loadPromise ??= readAll().catch((error) => {
      loadPromise = null;
      throw error;
    });
    return loadPromise;
  };

  const writeRun = async (run: WorkflowRun) => {
    await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
    const target = fileFor(run.id);
    const temporary = `${target}.${process.pid}.tmp`;
    await fsPromises.writeFile(temporary, JSON.stringify(run), { encoding: 'utf8', mode: 0o600 });
    await fsPromises.rename(temporary, target);
  };

  const prune = async (saved: WorkflowRun) => {
    const workflow = workflowOfRun(saved);
    const finished = [...runs.values()].filter((run) => isFinished(run) && workflowOfRun(run) === workflow);
    const excess = finished.length - finishedPerWorkflow;
    if (excess <= 0) return;
    const droppable = finished
      .filter((run) => run.id !== saved.id && isSettled(run))
      .sort((left, right) => (left.endedAt ?? left.createdAt) - (right.endedAt ?? right.createdAt));
    for (const run of droppable.slice(0, excess)) {
      runs.delete(run.id);
      await fsPromises.rm(fileFor(run.id), { force: true }).catch(() => undefined);
      await fsPromises.rm(stateFileFor(run.id), { force: true }).catch(() => undefined);
    }
  };

  const save: WorkflowRunStore['save'] = async (run, delivery) => {
    const snapshot = structuredClone(run);
    const records = [...run.agents];
    await load();
    const writing = writeChain.then(async () => {
      for (const [index, record] of records.entries()) {
        const saved = snapshot.agents[index];
        if (!saved) continue;
        const delivered = delivery?.record === record ? delivery.turn : record.delivered;
        if (delivered) saved.delivered = delivered;
        else delete saved.delivered;
      }
      await writeRun(snapshot);
      if (delivery) delivery.record.delivered = delivery.turn;
      runs.set(snapshot.id, held(run));
      await prune(snapshot).catch((error) => {
        console.warn('[workflows] failed to prune runs:', error?.message ?? error);
      });
    });
    writeChain = writing.catch((error) => {
      console.warn(`[workflows] failed to save run ${snapshot.id}:`, error?.message ?? error);
    });
    return writing;
  };

  const readRun = async (id: string) => {
    const parsed = runSchema.safeParse(await fsPromises.readFile(fileFor(id), 'utf8').then(JSON.parse).catch(() => null));
    return parsed.success ? parsed.data : null;
  };

  const pendingReads = new Map<string, Promise<WorkflowRun | null>>();
  const get = async (id: string) => {
    await load();
    const run = runs.get(id) ?? null;
    if (!run || !lightRuns.has(run)) return run;
    let reading = pendingReads.get(id);
    if (!reading) {
      reading = writeChain.then(() => readRun(id)).then((full) => {
        if (full && runs.get(id) === run) runs.set(id, full);
        return runs.get(id) === full ? full : runs.get(id) ?? null;
      }).finally(() => pendingReads.delete(id));
      pendingReads.set(id, reading);
    }
    const resolved = await reading;
    return resolved && lightRuns.has(resolved) ? readRun(id) : resolved;
  };

  const list = async () => {
    await load();
    return [...runs.values()].sort((left, right) => left.createdAt - right.createdAt);
  };

  const remove = async (id: string) => {
    await load();
    const run = runs.get(id);
    if (!run) return false;
    runs.delete(id);
    const removal = writeChain.then(async () => {
      await fsPromises.rm(fileFor(id), { force: true });
      await fsPromises.rm(stateFileFor(id), { force: true }).catch(() => undefined);
    });
    writeChain = removal.catch((error) => {
      console.warn(`[workflows] failed to delete run ${id}:`, error?.message ?? error);
    });
    try {
      await removal;
    } catch (error) {
      runs.set(id, run);
      throw error;
    }
    runs.delete(id);
    return true;
  };

  const saveState = async (id: string, state: Uint8Array) => {
    await fsPromises.mkdir(directory, { recursive: true, mode: 0o700 });
    const target = stateFileFor(id);
    const temporary = `${target}.${process.pid}.tmp`;
    await fsPromises.writeFile(temporary, state, { mode: 0o600 });
    await fsPromises.rename(temporary, target);
  };

  const takeState = async (id: string) => {
    const target = stateFileFor(id);
    const bytes = await fsPromises.readFile(target).catch(() => null);
    await fsPromises.rm(target, { force: true }).catch(() => undefined);
    return bytes ? new Uint8Array(bytes) : null;
  };

  const removeState = (id: string) => fsPromises.rm(stateFileFor(id), { force: true }).catch(() => undefined);

  return { version: FILE_VERSION, load, save, get, list, remove, flush: () => writeChain, saveState, takeState, removeState };
};
