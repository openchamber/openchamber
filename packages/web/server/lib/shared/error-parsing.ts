import { isRecord } from './object-guards.js';

export const parseErrorCode = (cause: unknown): string | null => {
  if (!isRecord(cause)) return null;
  return typeof cause.code === 'string' ? cause.code : null;
};
