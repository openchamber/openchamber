import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { DispatchResultMessage } from '../dispatch-results/message.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Query } from '../shared/http-contracts.js';
import { isRecord } from '../shared/guards.js';

export const LEAD_WATCH = 'lead-default';
export const DEFAULT_MINUTES = 2;
const RETIRED_MINUTES = 20;

const watchId = z.string().trim().min(1).max(100);
const minutes = z.number().int().min(1).max(1440);
const reports = z.object({
  childIds: z.array(z.string().regex(/^ses_[A-Za-z0-9_-]+$/)).min(1).max(200).optional(),
});
const quota = z.object({
  mode: z.literal('quota'),
  minutes: minutes.default(5),
  providerId: z.string().trim().min(1),
  window: z.string().trim().min(1),
  remainingPercent: z.number().min(0).max(100).optional(),
  reset: z.boolean().optional(),
});
const config = z.discriminatedUnion('mode', [
  reports.extend({ mode: z.literal('immediate') }).strict(),
  reports.extend({ mode: z.literal('batch'), minutes }).strict(),
  quota.strict(),
]).refine((value) => value.mode !== 'quota' || value.reset || value.remainingPercent !== undefined, 'Choose reset or remainingPercent');
export const configSchema = z.preprocess((input) => isRecord(input) && input.mode === undefined ? { ...input, mode: 'batch' } : input, config);
const retiredConfig = reports.extend({ mode: z.enum(['intervention', 'overview']), minutes: minutes.default(RETIRED_MINUTES) })
  .transform((value) => ({ ...value, mode: 'batch' as const }));
export const storedConfigSchema = z.union([config, retiredConfig]);
export const selector = z.object({ watchId: watchId.optional() });
export const page = selector.extend({
  cursor: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().safe()).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
export type WatchQuery = Query | Pick<ControlInput, 'watchId' | 'cursor' | 'limit'>;
export const parseInput = <T>(result: z.ZodSafeParseResult<T>) => {
  if (!result.success) throw new OpenChamberControlError(result.error.message, 400);
  return result.data;
};
export type Config = z.infer<typeof config>;
export type QuotaConfig = Extract<Config, { mode: 'quota' }>;
export interface SquadNote { id: string; squad: string; kind: 'result' | 'stall' | 'limit' | 'landed'; text: string; quiet?: true | undefined }
export type WatchReports = {
  accept: (owner: string, id: string, message: DispatchResultMessage, wake: boolean) => Promise<boolean>;
  matches: (owner: string, child: string) => boolean;
  pendingChildren: (owner: string) => string[];
  acceptNote: (owner: string, note: SquadNote) => Promise<boolean>;
  flush: (owner: string, team: { everyoneStopped: boolean }) => void;
};
export const eventSchema = z.object({
  id: z.string(), at: z.number(), watchId, source: z.enum(['session', 'quota', 'overview', 'squad', 'landing']),
  sessionId: z.string().optional(), title: z.string().optional(), machine: z.string().optional(),
  machineId: z.string().optional(), state: z.string(), text: z.string(),
});
export type WatchEvent = z.infer<typeof eventSchema>;
export const batchSchema = z.object({
  sessionID: z.string(), id: z.string(), text: z.string(), description: z.string(), early: z.literal(true).optional(),
  metadata: z.object({
    source: z.literal('openchamber-watch'), watchId, batchId: z.string(), count: z.number(),
    kind: z.enum(['batch', 'overview', 'quota']),
  }),
});
export type Batch = z.infer<typeof batchSchema>;
