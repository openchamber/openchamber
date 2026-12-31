import { z } from 'zod';
import { binding } from '../../native.js';
import { isPlainObject } from '../shared/guards.js';
import type * as Args from '../../../contracts/lib/workflows/args.js';

export class WorkflowArgsError extends Error {}
const help = "meta.args maps each argument name to { type, description, required, default, enum, items }: type is 'string', 'text' (several lines), 'number', 'integer', 'boolean' or 'array' (items 'string', 'number' or 'integer')";
const choice = z.union([z.string().max(200), z.number().finite()]);
const meta = z.record(z.string(), z.strictObject({
  type: z.enum(['string', 'text', 'number', 'integer', 'boolean', 'array']),
  description: z.string().trim().max(300).optional(), required: z.boolean().optional(), default: z.json().optional(),
  enum: z.array(choice).min(1).max(50).optional(), items: z.enum(['string', 'number', 'integer']).optional(),
}));
const types = { boolean: z.boolean(), number: z.number().finite(), integer: z.number().int(), text: z.string(), string: z.string() };
const labels = { boolean: 'true or false', number: 'a number', integer: 'an integer', text: 'a string', string: 'a string' };
function mismatch(name: string, arg: Args.WorkflowArgSpec, value: unknown) {
  const item = arg.items ?? 'string';
  const schema = arg.type === 'array' ? z.array(types[item]) : types[arg.type];
  if (!schema.safeParse(value).success) {
    const expected = arg.type === 'array' ? `a list of ${item} values` : labels[arg.type];
    return `args.${name} must be ${expected}`;
  }
  const allowed = arg.enum;
  if (allowed) {
    const filter = choice.refine(v => allowed.includes(v));
    if (!(arg.type === 'array' ? z.array(filter) : filter).safeParse(value).success) {
      return `args.${name} must be one of ${allowed.map(v => JSON.stringify(v)).join(', ')}`;
    }
  }
  return null;
}
function fail(message: string): never { throw new WorkflowArgsError(message); }
const validate = binding<(spec: Args.WorkflowArgsSpec, error: typeof fail,
  check: typeof mismatch) => Args.WorkflowArgsSpec>('spaces.validateArgs');
const apply = binding<(spec: Args.WorkflowArgsSpec, error: typeof fail,
  check: typeof mismatch, given: ReturnType<typeof Args.applyWorkflowArgs>, mode: string) => ReturnType<typeof Args.applyWorkflowArgs>>('spaces.applyArgs');

export const readArgsMeta: typeof Args.readArgsMeta = declared => {
  if (declared === undefined) return null;
  if (!isPlainObject(declared)) return fail(help);
  const names = Object.keys(declared);
  if (names.length > 20) return fail(`meta.args declares ${names.length} arguments; the limit is 20`);
  const bad = names.find(name => !/^[A-Za-z_][A-Za-z0-9_]{0,39}$/.test(name));
  if (bad) return fail(`meta.args.${bad}: an argument name is letters, digits and underscores, starting with a letter`);
  const parsed = meta.safeParse(declared);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(`meta.args.${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not readable'}. ${help}`);
  }
  return validate(parsed.data, fail, mismatch);
};
export const applyWorkflowArgs: typeof Args.applyWorkflowArgs = (spec, given, mode) => {
  if (given != null && !isPlainObject(given)) {
    return fail(`args must be an object with the arguments meta.args declares: ${Object.keys(spec).join(', ')}`);
  }
  return apply(spec, fail, mismatch, { ...given }, mode);
};
