import { z } from 'zod';

import { isPlainObject } from '../shared/guards.js';
import type { JsonValue } from '../shared/json-values.js';

const MAX_ARGS = 20;
const ARG_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,39}$/;
const ENUM_TYPES = new Set(['string', 'number', 'integer', 'array']);

const choiceSchema = z.union([z.string().max(200), z.number().finite()]);
const argSpecSchema = z.strictObject({
  type: z.enum(['string', 'text', 'number', 'integer', 'boolean', 'array']),
  description: z.string().trim().max(300).optional(),
  required: z.boolean().optional(),
  default: z.json().optional(),
  enum: z.array(choiceSchema).min(1).max(50).optional(),
  items: z.enum(['string', 'number', 'integer']).optional(),
});
const argsMetaSchema = z.record(z.string(), argSpecSchema);

export type WorkflowArgSpec = z.output<typeof argSpecSchema>;
export type WorkflowArgsSpec = Record<string, WorkflowArgSpec>;
type ArgsObject = { [key: string]: JsonValue | undefined };

export class WorkflowArgsError extends Error {}

const ARGS_META_HELP = "meta.args maps each argument name to { type, description, required, default, enum, items }: type is 'string', 'text' (several lines), 'number', 'integer', 'boolean' or 'array' (items 'string', 'number' or 'integer')";

const scalarSchema = (type: 'string' | 'text' | 'number' | 'integer') => {
  if (type === 'integer') return z.number().int();
  if (type === 'number') return z.number().finite();
  return z.string();
};

const typeSchema = (spec: WorkflowArgSpec) => {
  if (spec.type === 'boolean') return z.boolean();
  if (spec.type === 'array') return z.array(scalarSchema(spec.items ?? 'string'));
  return scalarSchema(spec.type);
};

const choicesSchema = (spec: WorkflowArgSpec) => {
  const choices = spec.enum;
  if (!choices) return null;
  const allowed = choiceSchema.refine((choice) => choices.includes(choice));
  return spec.type === 'array' ? z.array(allowed) : allowed;
};

const typeText = (spec: WorkflowArgSpec) => {
  if (spec.type === 'array') return `a list of ${spec.items ?? 'string'} values`;
  if (spec.type === 'integer') return 'an integer';
  if (spec.type === 'boolean') return 'true or false';
  return `a ${spec.type === 'text' ? 'string' : spec.type}`;
};

const mismatch = (name: string, spec: WorkflowArgSpec, value: JsonValue): string | null => {
  if (!typeSchema(spec).safeParse(value).success) return `args.${name} must be ${typeText(spec)}`;
  const choices = choicesSchema(spec);
  if (choices && !choices.safeParse(value).success) return `args.${name} must be one of ${(spec.enum ?? []).map((choice) => JSON.stringify(choice)).join(', ')}`;
  return null;
};

const isArgsObject = (value: JsonValue): value is ArgsObject => isPlainObject(value);

export const readArgsMeta = (declared: JsonValue | undefined): WorkflowArgsSpec | null => {
  if (declared === undefined) return null;
  if (!isArgsObject(declared)) throw new WorkflowArgsError(ARGS_META_HELP);
  const names = Object.keys(declared);
  if (names.length > MAX_ARGS) throw new WorkflowArgsError(`meta.args declares ${names.length} arguments; the limit is ${MAX_ARGS}`);
  const badName = names.find((name) => !ARG_NAME.test(name));
  if (badName) throw new WorkflowArgsError(`meta.args.${badName}: an argument name is letters, digits and underscores, starting with a letter`);
  const parsed = argsMetaSchema.safeParse(declared);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new WorkflowArgsError(`meta.args.${issue?.path.join('.') ?? ''}: ${issue?.message ?? 'not readable'}. ${ARGS_META_HELP}`);
  }
  for (const [name, arg] of Object.entries(parsed.data)) {
    if (arg.enum && !ENUM_TYPES.has(arg.type)) throw new WorkflowArgsError(`meta.args.${name}.enum is for 'string', 'number', 'integer' and 'array' arguments`);
    if (arg.items && arg.type !== 'array') throw new WorkflowArgsError(`meta.args.${name}.items is only for an 'array' argument`);
    const wrong = arg.default === undefined ? null : mismatch(name, arg, arg.default);
    if (wrong) throw new WorkflowArgsError(`meta.args.${name}.default does not fit its type: ${wrong}`);
  }
  return parsed.data;
};

export const applyWorkflowArgs = (spec: WorkflowArgsSpec, given: JsonValue | undefined, mode: 'check' | 'defaults'): ArgsObject => {
  if (given !== undefined && given !== null && !isArgsObject(given)) {
    throw new WorkflowArgsError(`args must be an object with the arguments meta.args declares: ${Object.keys(spec).join(', ')}`);
  }
  const args: ArgsObject = given ? { ...given } : {};
  if (mode === 'check') {
    const undeclared = Object.keys(args).find((key) => !Object.hasOwn(spec, key));
    if (undeclared) throw new WorkflowArgsError(`args.${undeclared} is not declared in meta.args; it declares ${Object.keys(spec).join(', ')}`);
  }
  for (const [name, arg] of Object.entries(spec)) {
    const value = args[name];
    if (value === undefined || value === null) {
      if (arg.default !== undefined) args[name] = structuredClone(arg.default);
      else if (mode === 'check' && arg.required) throw new WorkflowArgsError(`args.${name} is required${arg.description ? `: ${arg.description}` : ''}`);
      else delete args[name];
      continue;
    }
    const wrong = mode === 'check' ? mismatch(name, arg, value) : null;
    if (wrong) throw new WorkflowArgsError(wrong);
  }
  return args;
};
