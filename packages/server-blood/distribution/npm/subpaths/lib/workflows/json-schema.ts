import { binding } from '../../native.js';
import { isBoolean, isPlainObject, isString } from '../shared/guards.js';
import type * as Schema from '../../../contracts/lib/workflows/json-schema.js';

type Answer = Parameters<typeof Schema.validateJsonSchema>[1];
const checks = {
  object: isPlainObject, array: Array.isArray, string: isString, number: Number.isFinite,
  integer: Number.isInteger, boolean: isBoolean, null: (input: Answer) => input === null,
};
const check = binding<(schema: Answer, answer: Answer, path: readonly unknown[], contradiction: boolean,
  plain: typeof isPlainObject, types: typeof checks) => string | null>('spaces.answerSchema');
export const validateJsonSchema: typeof Schema.validateJsonSchema = (schema, answer, path = []) =>
  check(schema, answer, path, false, isPlainObject, checks);
export const findSchemaContradiction: typeof Schema.findSchemaContradiction = (schema, path = []) =>
  check(schema, null, path, true, isPlainObject, checks);
export const parseJsonAnswer: typeof Schema.parseJsonAnswer = text => {
  const blocks = Array.from(text.matchAll(/```(?:json)?\s*\n([\s\S]*?)```/g), match => match[1]?.trim());
  blocks.push(text.trim());
  for (const candidate of blocks.reverse()) {
    if (!candidate) continue;
    try { return { value: JSON.parse(candidate) }; } catch { continue; }
  }
  return null;
};
