import { binding } from '../../native.js';
import type * as History from '../../../contracts/lib/usage-history/history.js';
import { z } from 'zod';
import { usageProjectKey } from './project-key.js';

export const HISTORY_FILE_VERSION = 1;

export const nonnegativeCount = binding<typeof History.nonnegativeCount>("usage.count");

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

export const tokenTotal = binding<typeof History.tokenTotal>('usage.total');
export const isEmptyProjectDay = binding<typeof History.isEmptyProjectDay>('usage.empty');
export const hasProjectDayUsage = binding<typeof History.hasProjectDayUsage>('usage.has');
export const accumulateProjectDay = binding<typeof History.accumulateProjectDay>('usage.accumulate');
export const addProjectDays = binding<typeof History.addProjectDays>('usage.add');
export const subtractProjectDay = binding<typeof History.subtractProjectDay>('usage.subtract');
const read = binding<(...args: [...Parameters<typeof History.readHistoryRange>, typeof usageProjectKey]) => History.HistoryRangeResult>('usage.range');
export const readHistoryRange: typeof History.readHistoryRange = (history, range, roots, storage) =>
  read(history, range, roots, storage, usageProjectKey);
