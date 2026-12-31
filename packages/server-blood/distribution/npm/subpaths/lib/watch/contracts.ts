import { z } from 'zod';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isRecord } from '../shared/guards.js';
import type * as API from '../../../contracts/lib/watch/contracts.js';
export type { WatchQuery, WakeChoice, WatchEvent, Config, QuotaConfig } from '../../../contracts/lib/watch/contracts.js';
export type WatchReports = API.WatchReports & {
  replaceChild?: (owner: string, previous: string, next: string) => void;
};

export const LEAD_WATCH = 'lead-default';
const note = z.string().trim().min(1).max(500).optional();
const watchId = z.string().trim().min(1).max(100);
export const wakeChoice: typeof API.wakeChoice = z.union([
  z.literal(true).transform(() => ({})), z.strictObject({ note }),
  z.strictObject({ note, group: watchId, total: z.number().int().min(2).max(200) }),
]).pipe(z.object({ note, group: z.string().optional(), total: z.number().optional() }));
export const storedChoice = z.union([
  wakeChoice, z.strictObject({ note, group: watchId, total: z.number().int().min(1).max(200) }),
]).pipe(z.object({ note, group: z.string().optional(), total: z.number().optional() }));
const minutes = z.number().int().min(1).max(1440);
const reports = z.object({ childIds: z.array(z.string().regex(/^ses_[A-Za-z0-9_-]+$/)).min(1).max(200).optional() });
const name = z.string().trim().min(1);
const config = z.discriminatedUnion('mode', [
  reports.extend({ mode: z.literal('immediate') }).strict(),
  reports.extend({ mode: z.literal('batch'), minutes }).strict(),
  z.strictObject({ mode: z.literal('quota'), minutes: minutes.default(5), providerId: name, window: name,
    remainingPercent: z.number().min(0).max(100).optional(), reset: z.boolean().optional() }),
]).refine(row => row.mode !== 'quota' || row.reset || row.remainingPercent !== undefined, 'Choose reset or remainingPercent');
export const configSchema: typeof API.configSchema = z.preprocess(value =>
  isRecord(value) && value.mode === undefined ? { ...value, mode: 'batch' } : value, config);
const retired = reports.extend({ mode: z.enum(['intervention', 'overview']), minutes: minutes.default(20) })
  .transform(row => ({ ...row, mode: 'batch' as const }));
export const storedConfigSchema: typeof API.storedConfigSchema = z.union([config, retired]);
export const selector = z.object({ watchId: watchId.optional() });
export const page = selector.extend({
  cursor: z.string().regex(/^\d+$/).transform(Number).pipe(z.number().int().nonnegative().safe()).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(10),
});
export const parseInput: typeof API.parseInput = result => {
  if (!result.success) throw new OpenChamberControlError(result.error.message, 400);
  return result.data;
};
const optional = z.string().optional();
export const eventSchema = z.object({
  id: z.string(), at: z.number(), watchId, source: z.enum(['session', 'quota', 'overview', 'squad']),
  sessionId: optional, title: optional, machine: optional, machineId: optional, state: z.string(), text: z.string(),
});
const silence = z.object({ poolId: z.string(), at: z.number() });
const question = z.object({ poolId: z.string(), key: z.string(), attempt: z.number(), question: z.string() });
export type SquadNote = API.SquadNote & {
  silence?: z.output<typeof silence>;
  pending?: z.output<typeof question>;
};
export const batchSchema = z.object({
  silence: silence.optional(),
  parts: z.array(z.object({ text: z.string(), pending: question.optional() })).optional(),
  sealed: z.boolean().optional(),
  stoppedAt: z.number().optional(), sessionID: z.string(), id: z.string(), text: z.string(),
  description: z.string(), early: z.literal(true).optional(),
  metadata: z.object({ source: z.literal('openchamber-watch'), watchId, batchId: z.string(), count: z.number(),
    kind: z.enum(['batch', 'overview', 'quota', 'alarm']) }),
});
export type Batch = z.output<typeof batchSchema>;
