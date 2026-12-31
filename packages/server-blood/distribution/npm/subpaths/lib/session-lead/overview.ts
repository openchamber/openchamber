import { z } from 'zod';
import { binding } from '../../native.js';
import { evidenceSchema } from '../../lead-evidence.js';
import { dispatchResultBody } from '../dispatch-results/message.js';
import { getTrustRefusal } from '../small-model/client.js';
import { configuredModelChanged, ConfiguredSmallModelError, generateSmallModelText } from '../small-model/index.js';
import { DEFAULT_LANGUAGE, type Language } from '../walkthrough/languages.js';
import { proseLanguage, publishedText, summaryChanges, summaryLeak, summaryPrompt } from './summary.js';
import type * as API from '../../../contracts/lib/session-lead/overview.js';
export { evidenceSchema };
export type { OverviewLocale } from '../../../contracts/lib/session-lead/overview.js';
const count = z.number().int().nonnegative();
const poolSchema = z.object({
  poolId: z.string(), goal: z.string(), state: z.string(), revision: count, closedAt: count.optional(),
  total: count, done: count, running: count, blocked: count, queued: count.optional(),
  issues: count.optional(), updatedAt: count.optional(),
  startedAt: count.optional(), tokens: count.optional(),
  title: z.string().optional(), summary: z.string().optional(), accepted: count.optional(),
  outcome: z.enum(['pass', 'fail', 'blocked', 'ready', 'partial']).optional(),
  followUps: z.array(z.object({
    key: z.string(), title: z.string().optional(),
    followUp: z.object({ squadId: z.string(), key: z.string(), attempt: count, findingId: z.string() }),
  })).optional(),
});
export type LeadPool = z.infer<typeof poolSchema>;
const summarySchema = z.object({
  attempted: count, generated: count.nullable(), summary: z.string(), through: count,
  basis: z.string().nullish(),
  error: z.enum(['unavailable', 'trust', 'failed']).nullable(),
  reason: z.enum(['not-configured', 'no-response']).nullable(),
  choice: z.string().nullable(), retry: count.nullable(),
});
const api = { count, poolSchema, pools: poolSchema.array(), summarySchema, evidenceSchema, dispatchResultBody,
  getTrustRefusal, configuredModelChanged, configuredError: (cause: unknown) => cause instanceof ConfiguredSmallModelError,
  generateSmallModelText, DEFAULT_LANGUAGE, proseLanguage, publishedText, summaryChanges, summaryLeak, summaryPrompt };
export interface OverviewSources extends API.OverviewSources {
  listPools: (owner: string) => readonly LeadPool[];
}
type Create = typeof API.createLeadOverview;
type Options = Parameters<Create>[0] & OverviewSources & {
  readUserLanguage?: (owner: string, directory: string, signal: AbortSignal) => Promise<Language | undefined>;
};
const create = binding<(options: Options, deps: typeof api) => ReturnType<Create>>('lead.overview');
export const createLeadOverview = (options: Options) => create(options, api);
