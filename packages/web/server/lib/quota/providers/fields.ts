import { z } from 'zod';
import { toUsageWindow } from '../utils/formatters.js';
import type { UsageWindowInput } from '../utils/contracts.js';

export const hasObjectFields = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object';

export interface AuthFields {
  key?: unknown;
  token?: unknown;
  type?: unknown;
  access?: unknown;
  orgID?: unknown;
  server?: unknown;
}

export const asAuthFields = z.custom<AuthFields>(hasObjectFields).nullish().parse;

export const propertySource = z.unknown().transform((value): object | null => value == null ? null : Object(value)).parse;

interface ProviderFields {
  billingCycleEnd?: unknown;
  enabled?: unknown;
  individualUsage?: unknown;
  limit?: unknown;
  limit_window_seconds?: unknown;
  overall?: unknown;
  primary_window?: unknown;
  rate_limit?: unknown;
  reset_at?: unknown;
  secondary_window?: unknown;
  sub?: unknown;
  used?: unknown;
  used_percent?: unknown;
}

export type FieldSource<Key extends keyof ProviderFields> = Pick<ProviderFields, Key>;

export const readField = <Key extends keyof ProviderFields>(source: FieldSource<NoInfer<Key>> | null | undefined, key: Key) => source?.[key];

export type NumericWindowInput = UsageWindowInput & { usedPercent: number | null; resetAt: number | null };

export const numericUsageWindow = (input: NumericWindowInput) => ({
  ...toUsageWindow(input),
  usedPercent: input.usedPercent,
  resetAt: input.resetAt,
});
