import type { StoreDependencies, StoredInput, StoreInput } from './contracts.js';

export const isString = (value: unknown): value is string => typeof value === 'string';

export const isStoredInput = (value: unknown): value is StoredInput =>
  value !== null && typeof value === 'object';

export const isStoreInput = (value: unknown): value is StoreInput =>
  value !== null && typeof value === 'object';

export const isInputArray = (value: unknown): value is unknown[] => Array.isArray(value);

export const isMissingFile = (value: unknown): value is { code: 'ENOENT' } =>
  value !== null && typeof value === 'object' && 'code' in value && value.code === 'ENOENT';

export const hasChmod = (value: StoreDependencies['fsPromises']): value is StoreDependencies['fsPromises'] & {
  chmod: NonNullable<StoreDependencies['fsPromises']['chmod']>;
} => typeof value.chmod === 'function';

export const normalizeOptionalString = (value: string | null | undefined) => {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
};

export const normalizeTimestamp = (value: string | null | undefined) => {
  const normalized = normalizeOptionalString(value);
  if (!normalized) return null;
  const time = Date.parse(normalized);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
};

export const safeJsonParse = (raw: string) => {
  try {
    const payload: unknown = JSON.parse(raw);
    return isStoreInput(payload) ? payload : null;
  } catch {
    return null;
  }
};

export const constantTimeEqual = (left: string, right: string, crypto: StoreDependencies['crypto']) => {
  const leftBuffer = Buffer.from(left, 'hex');
  const rightBuffer = Buffer.from(right, 'hex');
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
};
