import { asNonEmptyString } from '../shared/object-guards.js';
export { isString } from '../shared/object-guards.js';

export const isStoreInput = (value: unknown): value is object => typeof value === 'object' && value !== null;
export const isStoredInput = (value: unknown) => isStoreInput(value);
export const isInputArray = (value: unknown) => Array.isArray(value);
export const hasChmod = (io: { chmod?: unknown }) => typeof io.chmod === 'function';
export const normalizeOptionalString = (value?: string | null) => asNonEmptyString(value);
export function normalizeTimestamp(value?: string | null) {
  const text = normalizeOptionalString(value);
  if (!text) return null;
  const date = new Date(text);
  return Number.isFinite(date.valueOf()) ? date.toISOString() : null;
}
export function safeJsonParse(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    return isStoreInput(parsed) ? parsed : null;
  } catch {
    return null;
  }
}
export function constantTimeEqual(left: string, right: string, crypto: Pick<typeof import('node:crypto'), 'timingSafeEqual'>) {
  const a = Buffer.from(left, 'hex');
  const b = Buffer.from(right, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
