import { z } from 'zod';
import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/agent-tool/accepted-input.js';
import type { JsonValue } from '../shared/json-values.js';
export type * from '../../../contracts/lib/agent-tool/accepted-input.js';

const fields = z.record(z.string(), z.json().optional());
function parse(value: string): JsonValue {
  if (!/^\s*[[{]/.test(value)) return value;
  try { return JSON.parse(value); } catch { return value; }
}
const split = (value: string) => value.split(/[\s,]+/).filter(Boolean);
type Input = API.AcceptedInput['input'];
const normalize = binding<(action: string, values: z.output<typeof fields>, original: Input,
  decode: typeof parse, tokens: typeof split) => Input>('core.acceptInput');
export const acceptInput: typeof API.acceptInput = (action, given) => {
  const parsed = fields.safeParse(given);
  return { input: parsed.success ? normalize(action, parsed.data, given, parse, split) : given };
};
