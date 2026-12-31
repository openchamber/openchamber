import { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type * as API from '../../../contracts/lib/watch/quota.js';
export type { ProviderReading, Sample } from '../../../contracts/lib/watch/quota.js';

export const FAILURES_TOLD = 3;
export const sampleSchema = z.object({ at: z.number(), remaining: z.number().nullable(), resetAt: z.number().nullable() });
const window = z.object({
  remainingPercent: z.number().nullable(),
  resetAt: z.union([z.number().transform(value => value < 1e12 ? value * 1000 : value), z.string().transform(value => Date.parse(value))]).nullish(),
  resetAfterSeconds: z.number().nullish(),
});
const provider = z.object({
  ok: z.literal(true), fetchedAt: z.number(), usage: z.object({ windows: z.record(z.string(), window) }),
});
export const readSample: typeof API.readSample = (config, raw) => {
  const data = provider.safeParse(raw).data;
  if (!data) throw new OpenChamberControlError('Usage is unavailable for this provider', 503);
  const { fetchedAt: at, usage: { windows } } = data;
  const row = Object.hasOwn(windows, config.window) ? windows[config.window] : undefined;
  if (!row) throw new OpenChamberControlError(`Choose a usage window: ${Object.keys(windows).join(', ')}`, 400);
  const stamp = row.resetAt ?? NaN;
  const resetAt = Number.isFinite(stamp) ? stamp : row.resetAfterSeconds == null ? null : at + 1000 * row.resetAfterSeconds;
  const remaining = row.remainingPercent;
  if ((config.reset && resetAt === null) || (config.remainingPercent !== undefined && remaining === null)) {
    throw new OpenChamberControlError('This usage window does not report the requested limit or reset', 400);
  }
  return { at, resetAt, remaining };
};
export const quotaNews: typeof API.quotaNews = binding<typeof API.quotaNews>('watch.quota');
