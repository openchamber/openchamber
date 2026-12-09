import { z } from 'zod';
import { toNumber, toTimestamp } from '../utils/index.js';
import type { UsageLimitReset } from '../utils/contracts.js';

export interface CodexLimitResetFields {
  rate_limit_reset_credits?: unknown;
  available_count?: unknown;
  credits?: unknown;
  status?: unknown;
  expires_at?: unknown;
}

export const CODEX_RESET_CREDITS_URL = 'https://chatgpt.com/backend-api/wham/rate-limit-reset-credits';
export const CODEX_RESET_CREDITS_TIMEOUT_MS = 5_000;

const hasFields = (value: unknown): value is CodexLimitResetFields => value !== null && typeof value === 'object';
const asFields = z.custom<CodexLimitResetFields | null>(hasFields).catch(null).parse;
export const codexLimitResetFieldsOf = asFields;
const isList = (value: unknown): value is unknown[] => Array.isArray(value);
const asList = z.custom<unknown[]>(isList).catch(() => []).parse;

const nearestExpiryOf = (inventory: CodexLimitResetFields | null, now: number) => {
  const expiries: number[] = [];
  for (const entry of asList(inventory?.credits)) {
    const credit = asFields(entry);
    const expiresAt = toTimestamp(credit?.expires_at);
    if (credit?.status === 'available' && expiresAt !== null && expiresAt > now) expiries.push(expiresAt);
  }
  return expiries.length > 0 ? Math.min(...expiries) : null;
};

export const codexLimitResetsOf = async (
  usage: CodexLimitResetFields | null,
  readInventory: () => Promise<CodexLimitResetFields | null>,
): Promise<UsageLimitReset[]> => {
  const count = Math.floor(toNumber(asFields(usage?.rate_limit_reset_credits)?.available_count) ?? 0);
  if (count < 1) return [];
  const inventory = await readInventory().catch(() => null);
  return [{ kind: 'general', count, expiresAt: nearestExpiryOf(asFields(inventory), Date.now()), spendable: true }];
};
