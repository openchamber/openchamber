import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { DispatchResultMessage } from '../dispatch-results/message.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Query } from '../shared/http-contracts.js';
import { isRecord } from '../shared/guards.js';

export const LEAD_WATCH = 'lead-default';
const note = z.string().trim().min(1).max(500).optional();
export const wakeChoice = z.union([
  z.literal(true).transform(() => ({})),
  z.strictObject({ note }),
]).pipe(z.object({ note }));
export const storedChoice = z.union([
  wakeChoice,
  z.strictObject({ note, group: z.string().trim().min(1).max(100), total: z.number().int().min(1).max(200) }),
]).pipe(z.object({ note, group: z.string().optional(), total: z.number().optional() }));
export type WakeChoice = z.output<typeof storedChoice>;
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
const silence = z.object({ poolId: z.string(), at: z.number() });
const squadQuestion = z.object({ poolId: z.string(), key: z.string(), attempt: z.number(), question: z.string() });
export interface SquadNote {
  id: string; squad: string; kind: 'result' | 'stall' | 'question' | 'failed' | 'missing'; text: string;
  key?: string | undefined;
  silence?: z.infer<typeof silence>;
  pending?: z.infer<typeof squadQuestion>;
}
export type WatchReports = {
  replaceChild?: (owner: string, previous: string, next: string) => void;
  accept: (owner: string, id: string, message: DispatchResultMessage, wake: boolean) => Promise<boolean>;
  matches: (owner: string, child: string) => boolean;
  pendingChildren: (owner: string) => string[];
  acceptNote: (owner: string, note: SquadNote) => Promise<boolean>;
  check: (owner: string) => void;
  isLead: (owner: string) => Promise<boolean>;
  completed: (owner: string, child: string, machine?: string) => boolean;
  observeSessions: (read: (owner: string) => Promise<boolean | null>) => void;
};
export const eventSchema = z.object({
  id: z.string(), at: z.number(), watchId, source: z.enum(['session', 'quota', 'overview', 'squad']),
  sessionId: z.string().optional(), title: z.string().optional(), machine: z.string().optional(),
  machineId: z.string().optional(), state: z.string(), text: z.string(),
});
export type WatchEvent = z.infer<typeof eventSchema>;
export const batchSchema = z.object({
  silence: silence.optional(),
  parts: z.array(z.object({ text: z.string(), pending: squadQuestion.optional() })).optional(),
  sealed: z.boolean().optional(),
  stoppedAt: z.number().optional(),
  sessionID: z.string(), id: z.string(), text: z.string(), description: z.string(), early: z.literal(true).optional(),
  metadata: z.object({
    source: z.literal('openchamber-watch'), watchId, batchId: z.string(), count: z.number(),
    kind: z.enum(['batch', 'overview', 'quota', 'alarm']),
  }),
});
export type Batch = z.infer<typeof batchSchema>;
