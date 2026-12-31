import type { z } from 'zod';
import { binding } from '../../native.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { parseSquadInput as Parse } from '../../../contracts/lib/pools/input.js';

const explain = binding<(action: string, issues: z.core.$ZodIssue[]) => string>('pools.inputError');
export const parseSquadInput: typeof Parse = (action, schema, raw) => {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) throw new OpenChamberControlError(explain(action, parsed.error.issues), 400);
  return parsed.data;
};
