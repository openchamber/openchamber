import { z } from 'zod';

export const accountSummarySchema = z.object({
  id: z.string().min(1),
  email: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  hasAvatar: z.boolean(),
  managedBy: z.string().nullable(),
  siteUrl: z.string().url(),
  signedInAt: z.number(),
  checkedAt: z.number(),
  owner: z.boolean().catch(false),
});

export const signInStateSchema = z.object({
  userCode: z.string().min(1),
  verificationUri: z.string().url(),
  verificationUriComplete: z.string().url().nullable(),
  expiresAt: z.number(),
  state: z.enum(['waiting', 'denied', 'expired', 'failed']),
});

export const accountStatusSchema = z.discriminatedUnion('available', [
  z.object({ available: z.literal(false), reason: z.enum(['not_launched', 'enterprise_mode']) }),
  z.object({
    available: z.literal(true),
    apiHost: z.string(),
    production: z.boolean(),
    accounts: z.array(accountSummarySchema),
    signIn: signInStateSchema.nullable(),
    reachable: z.boolean(),
    machine: z.object({ instanceId: z.string().nullable(), relay: z.enum(['none', 'claimed', 'conflict']) }).nullable().catch(null),
  }),
]);

export const accountChangedPropertiesSchema = z.object({
  status: accountStatusSchema,
  signedOutRemotely: z.array(z.string()),
});

export type AccountSummary = z.infer<typeof accountSummarySchema>;
export type SignInState = z.infer<typeof signInStateSchema>;
export type AccountStatus = z.infer<typeof accountStatusSchema>;
export type AccountChanged = z.infer<typeof accountChangedPropertiesSchema>;
