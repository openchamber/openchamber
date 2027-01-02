import { readFileSync } from 'node:fs';

export const orElse = <T>(work: () => T, other: T): T => {
  try { return work(); } catch { return other; }
};
export const textOrNothing = (file: string): string => orElse(() => readFileSync(file, 'utf8'), '');
