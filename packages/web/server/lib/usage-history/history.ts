import { z } from 'zod';
import { usageProjectKey } from './project-key.js';

export const HISTORY_FILE_VERSION = 1;

export const nonnegativeCount = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

const count = z.number().finite().transform(nonnegativeCount);

const tokensSchema = z.object({
  input: count,
  output: count,
  reasoning: count,
  cacheRead: count,
  cacheWrite: count,
});

export type UsageTokens = z.infer<typeof tokensSchema>;

const modelUsageSchema = z.object({
  providerID: z.string().min(1),
  modelID: z.string().min(1),
  variant: z.string().min(1).nullable(),
  steps: count,
  tokens: tokensSchema,
  cost: count,
});

export type ModelUsage = z.infer<typeof modelUsageSchema>;

const unattributedSchema = z.object({ tokens: tokensSchema, cost: count });

export type UnattributedUsage = z.infer<typeof unattributedSchema>;

const projectDaySchema = z.object({
  sessions: count,
  subagents: count,
  prompts: count,
  steps: count,
  models: z.array(modelUsageSchema),
  unattributed: unattributedSchema,
});

export type ProjectDay = z.infer<typeof projectDaySchema>;

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;

const dayKeySchema = z.string().regex(DAY_KEY);

const projectStateSchema = z.object({
  canonical: z.string(),
  name: z.string().nullable(),
  cursor: z.number().nullable(),
  read: z.object({ to: z.number(), answeredAt: z.record(dayKeySchema, z.number()) }).optional(),
});

const sessionBoundsSchema = z.object({ from: z.number().optional(), through: z.number().optional() });

export type ProjectState = z.infer<typeof projectStateSchema>;
export type SessionBounds = z.infer<typeof sessionBoundsSchema>;

export const historyFileSchema = z.object({
  version: z.literal(HISTORY_FILE_VERSION),
  timeZone: z.string().min(1),
  projects: z.record(z.string(), projectStateSchema),
  days: z.record(dayKeySchema, z.record(z.string(), projectDaySchema)),
  baselines: z.record(z.string(), z.record(dayKeySchema, projectDaySchema)),
  sessionProjects: z.record(z.string(), z.string()).optional(),
  sessionBounds: z.record(z.string(), sessionBoundsSchema).optional(),
});

export type HistoryFile = z.infer<typeof historyFileSchema>;

export const emptyHistory = (timeZone: string): HistoryFile => ({
  version: HISTORY_FILE_VERSION,
  timeZone,
  projects: {},
  days: {},
  baselines: {},
});

const ZERO_TOKENS: UsageTokens = { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0 };

export const emptyProjectDay = (): ProjectDay => ({
  sessions: 0,
  subagents: 0,
  prompts: 0,
  steps: 0,
  models: [],
  unattributed: { tokens: ZERO_TOKENS, cost: 0 },
});

export const isEmptyProjectDay = (day: ProjectDay) =>
  day.prompts === 0 && day.steps === 0 && day.unattributed.cost === 0 && tokenTotal(day.unattributed.tokens) === 0;

export const tokenTotal = (tokens: UsageTokens) =>
  tokens.input + tokens.output + tokens.reasoning + tokens.cacheRead + tokens.cacheWrite;

const modelKey = (model: Pick<ModelUsage, 'providerID' | 'modelID' | 'variant'>) =>
  `${model.providerID}/${model.modelID}#${model.variant ?? ''}`;

const grow = (kept: number, base: number, read: number) => kept + Math.max(0, read - base);

const growTokens = (kept: UsageTokens, base: UsageTokens, read: UsageTokens): UsageTokens => ({
  input: grow(kept.input, base.input, read.input),
  output: grow(kept.output, base.output, read.output),
  reasoning: grow(kept.reasoning, base.reasoning, read.reasoning),
  cacheRead: grow(kept.cacheRead, base.cacheRead, read.cacheRead),
  cacheWrite: grow(kept.cacheWrite, base.cacheWrite, read.cacheWrite),
});

const zeroModel = (model: ModelUsage): ModelUsage => ({ ...model, steps: 0, tokens: ZERO_TOKENS, cost: 0 });

export function accumulateProjectDay(kept: ProjectDay | undefined, baseline: ProjectDay | undefined, read: ProjectDay): ProjectDay {
  if (!kept) return read;
  const base = baseline ?? kept;
  const keptModels = new Map(kept.models.map((model) => [modelKey(model), model]));
  const baseModels = new Map(base.models.map((model) => [modelKey(model), model]));
  for (const model of read.models) {
    const key = modelKey(model);
    const previous = keptModels.get(key) ?? zeroModel(model);
    const from = baseModels.get(key) ?? zeroModel(model);
    keptModels.set(key, {
      ...previous,
      steps: grow(previous.steps, from.steps, model.steps),
      tokens: growTokens(previous.tokens, from.tokens, model.tokens),
      cost: grow(previous.cost, from.cost, model.cost),
    });
  }
  return {
    sessions: grow(kept.sessions, base.sessions, read.sessions),
    subagents: grow(kept.subagents, base.subagents, read.subagents),
    prompts: grow(kept.prompts, base.prompts, read.prompts),
    steps: grow(kept.steps, base.steps, read.steps),
    models: [...keptModels.values()],
    unattributed: {
      tokens: growTokens(kept.unattributed.tokens, base.unattributed.tokens, read.unattributed.tokens),
      cost: grow(kept.unattributed.cost, base.unattributed.cost, read.unattributed.cost),
    },
  };
}

const combineTokens = (a: UsageTokens, b: UsageTokens, combine: (x: number, y: number) => number): UsageTokens => ({
  input: combine(a.input, b.input),
  output: combine(a.output, b.output),
  reasoning: combine(a.reasoning, b.reasoning),
  cacheRead: combine(a.cacheRead, b.cacheRead),
  cacheWrite: combine(a.cacheWrite, b.cacheWrite),
});

const hasModelUsage = (model: ModelUsage) => model.steps > 0 || tokenTotal(model.tokens) > 0 || model.cost > 0;

export const hasProjectDayUsage = (day: ProjectDay) =>
  !isEmptyProjectDay(day) || day.sessions > 0 || day.subagents > 0 || day.models.some(hasModelUsage);

const combineProjectDays = (
  a: ProjectDay,
  b: ProjectDay,
  combine: (x: number, y: number) => number,
  mode: 'union' | 'keepLeft',
): ProjectDay => {
  const bModels = new Map(b.models.map((model) => [modelKey(model), model]));
  const seen = new Set<string>();
  const models: ModelUsage[] = [];
  for (const model of a.models) {
    const key = modelKey(model);
    seen.add(key);
    const other = bModels.get(key);
    if (!other) {
      if (hasModelUsage(model)) models.push(model);
      continue;
    }
    const next: ModelUsage = {
      ...model,
      steps: combine(model.steps, other.steps),
      tokens: combineTokens(model.tokens, other.tokens, combine),
      cost: combine(model.cost, other.cost),
    };
    if (hasModelUsage(next)) models.push(next);
  }
  if (mode === 'union') {
    for (const model of b.models) {
      if (!seen.has(modelKey(model)) && hasModelUsage(model)) models.push(model);
    }
  }
  return {
    sessions: combine(a.sessions, b.sessions),
    subagents: combine(a.subagents, b.subagents),
    prompts: combine(a.prompts, b.prompts),
    steps: combine(a.steps, b.steps),
    models,
    unattributed: {
      tokens: combineTokens(a.unattributed.tokens, b.unattributed.tokens, combine),
      cost: combine(a.unattributed.cost, b.unattributed.cost),
    },
  };
};

export const addProjectDays = (a: ProjectDay, b: ProjectDay): ProjectDay =>
  combineProjectDays(a, b, (x, y) => x + y, 'union');

const subtract = (x: number, y: number) => (x - y > 1e-9 ? x - y : 0);

export const subtractProjectDay = (kept: ProjectDay, minus: ProjectDay): ProjectDay =>
  combineProjectDays(kept, minus, subtract, 'keepLeft');

export interface HistoryProject {
  key: string;
  path: string;
  name: string | null;
  opencodeProjectIDs: string[];
}

export interface HistoryDay extends ProjectDay {
  date: string;
  project: string;
}

export interface HistoryRange {
  from?: string | undefined;
  to?: string | undefined;
}

export interface HistoryRangeResult {
  timeZone: string;
  projects: HistoryProject[];
  days: HistoryDay[];
}

export function readHistoryRange(history: HistoryFile, range: HistoryRange, chatRoots: readonly string[], storageIdOf?: (projectId: string) => string): HistoryRangeResult {
  const keyOf = new Map<string, string>();
  const projects = new Map<string, HistoryProject>();
  for (const [id, state] of Object.entries(history.projects)) {
    const key = usageProjectKey({ id, canonical: state.canonical }, chatRoots, storageIdOf);
    keyOf.set(id, key);
    const project = projects.get(key);
    if (project) project.opencodeProjectIDs.push(id);
    else projects.set(key, { key, path: state.canonical, name: state.name, opencodeProjectIDs: [id] });
  }

  const days: HistoryDay[] = [];
  const usedKeys = new Set<string>();
  for (const [date, projectDays] of Object.entries(history.days).sort(([a], [b]) => a.localeCompare(b))) {
    if (range.from && date < range.from) continue;
    if (range.to && date > range.to) continue;
    const byKey = new Map<string, ProjectDay>();
    for (const [id, day] of Object.entries(projectDays)) {
      const key = keyOf.get(id) ?? id;
      const previous = byKey.get(key);
      byKey.set(key, previous ? addProjectDays(previous, day) : day);
    }
    for (const [project, day] of byKey) {
      usedKeys.add(project);
      days.push({ date, project, ...day });
    }
  }
  return {
    timeZone: history.timeZone,
    projects: [...projects.values()].filter((project) => usedKeys.has(project.key)),
    days,
  };
}
