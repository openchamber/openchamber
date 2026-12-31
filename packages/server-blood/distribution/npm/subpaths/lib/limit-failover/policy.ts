import { z } from 'zod';
import { binding } from '../../native.js';
import type * as Policy from '../../../contracts/lib/limit-failover/policy.js';
export const DEFAULT_EXHAUSTION_MS = 60 * 60_000;

export const LIMIT_ERROR_TYPES: ReadonlySet<string> = new Set([
  'provider.quota',
  'provider.free-limit',
  'provider.budget-limit',
  'provider.model-budget-limit',
  'provider.go-limit',
  'provider.chatgpt-limit',
  'provider.chatgpt-workspace-limit',
  'provider.rate-limit',
]);

const epochMs = (value: number) => (value < 1e10 ? value * 1000 : value);
const resetAtSchema = z.union([
  z.number().positive().transform(epochMs),
  z.string().regex(/^\d+(\.\d+)?$/).transform(Number).pipe(z.number().positive()).transform(epochMs),
  z.string().transform((text) => Date.parse(text)).pipe(z.number().finite()),
]);
const waitSecondsSchema = z.coerce.number().positive();

const hintFields = {
  resets_at: resetAtSchema.optional().catch(undefined),
  reset_at: resetAtSchema.optional().catch(undefined),
  resetsAt: resetAtSchema.optional().catch(undefined),
  resetAt: resetAtSchema.optional().catch(undefined),
  retry_after: waitSecondsSchema.optional().catch(undefined),
  retryAfter: waitSecondsSchema.optional().catch(undefined),
  resets_in_seconds: waitSecondsSchema.optional().catch(undefined),
  reset_in_seconds: waitSecondsSchema.optional().catch(undefined),
};
const hintsSchema = z.object(hintFields);
const limitBodySchema = z
  .string()
  .transform((text, context) => {
    try {
      return JSON.parse(text);
    } catch {
      context.addIssue({ code: 'custom', message: 'not JSON' });
      return z.NEVER;
    }
  })
  .pipe(hintsSchema.extend({
    error: hintsSchema.optional().catch(undefined),
    response: z.object({ error: hintsSchema.optional().catch(undefined) }).optional().catch(undefined),
  }));

const credentialSchema = z
  .object({ id: z.string().min(1), label: z.string().optional().catch(undefined) })
  .transform((credential) => ({ id: credential.id, label: credential.label || credential.id }));

export const reportSchema = z.object({
  sessionID: z.string().min(1),
  providerID: z.string().min(1),
  modelID: z.string().min(1),
  error: z.object({
    type: z.string().min(1),
    message: z.string().catch(''),
    body: z.string().nullable().catch(null).default(null),
    retryAfterMs: z.number().finite().nonnegative().optional().catch(undefined),
  }),
  proposed: z
    .union([
      z.object({ retry: z.literal(true), delay: z.number().finite().nonnegative() }),
      z.object({ retry: z.literal(false) }),
    ])
    .catch({ retry: false }),
  credentials: z
    .array(z.unknown())
    .catch([])
    .transform((items) => items.flatMap((item) => {
      const credential = credentialSchema.safeParse(item);
      return credential.success ? [credential.data] : [];
    })),
  activeCredentialID: z.string().min(1).optional().catch(undefined),
});

export type LimitReport = z.output<typeof reportSchema>;
export type LimitReportInput = z.input<typeof reportSchema>;
export const parseModelSetting = binding<typeof Policy.parseModelSetting>('failover.model');
export const isLimitFailoverConfigured = binding<typeof Policy.isLimitFailoverConfigured>('failover.configured');
const reset = binding<(...args: [...Parameters<typeof Policy.parseLimitResetAt>, typeof limitBodySchema]) => number | null>('failover.reset');
export const parseLimitResetAt: typeof Policy.parseLimitResetAt = (error, now) => reset(error, now, limitBodySchema);
const classify = binding<(report: LimitReport, now: number, errors: ReadonlySet<string>, schema: typeof limitBodySchema) => Policy.LimitFailure | null>('failover.classify');
export const classifyLimitFailure: typeof Policy.classifyLimitFailure = (report, now) => classify(report, now, LIMIT_ERROR_TYPES, limitBodySchema);
