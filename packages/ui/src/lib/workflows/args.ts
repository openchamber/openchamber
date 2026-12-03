import { z } from 'zod';

import type { JsonValue } from '@/lib/opencode/model';

const choiceSchema = z.union([z.string(), z.number()]);

const argSpecSchema = z.object({
  type: z.enum(['string', 'text', 'number', 'integer', 'boolean', 'array']),
  description: z.string().optional(),
  required: z.boolean().optional(),
  default: z.json().optional(),
  enum: z.array(choiceSchema).optional(),
  items: z.enum(['string', 'number', 'integer']).optional(),
});

export const workflowArgsSpecSchema = z.record(z.string(), argSpecSchema);

export type WorkflowArgSpec = z.infer<typeof argSpecSchema>;
export type WorkflowArgsSpec = z.infer<typeof workflowArgsSpecSchema>;
export type WorkflowArgs = { [key: string]: JsonValue };

export type WorkflowArgDraft = { text: Record<string, string>; flags: Record<string, boolean> };

const argsSchema = z.record(z.string(), z.json());
const numberListTextSchema = z.array(z.number()).transform((items) => items.join(', '));
const textListTextSchema = z.array(z.string()).transform((items) => items.join('\n'));
const scalarTextSchema = choiceSchema.transform(String);

export const workflowArgsOf = (value: JsonValue | undefined): WorkflowArgs => {
  const parsed = argsSchema.safeParse(value);
  return parsed.success ? parsed.data : {};
};

const textOf = (spec: WorkflowArgSpec, value: JsonValue | undefined): string => {
  if (value === undefined || value === null) return '';
  const parsed = (spec.type !== 'array' ? scalarTextSchema : spec.items === 'number' || spec.items === 'integer' ? numberListTextSchema : textListTextSchema).safeParse(value);
  return parsed.success ? parsed.data : JSON.stringify(value);
};

export const draftWorkflowArgs = (spec: WorkflowArgsSpec, from?: JsonValue): WorkflowArgDraft => {
  const source = workflowArgsOf(from);
  const draft: WorkflowArgDraft = { text: {}, flags: {} };
  for (const [name, arg] of Object.entries(spec)) {
    const value = Object.hasOwn(source, name) ? source[name] : arg.default;
    if (arg.type === 'boolean') draft.flags[name] = z.literal(true).safeParse(value).success;
    else draft.text[name] = textOf(arg, value);
  }
  return draft;
};

export type WorkflowArgsProblem = { name: string; kind: 'required' | 'number' | 'integer' | 'choice' };

const parseNumber = (text: string, integer: boolean): number | null => {
  const value = Number(text);
  if (!text || !Number.isFinite(value) || (integer && !Number.isInteger(value))) return null;
  return value;
};

const parseItem = (type: 'string' | 'text' | 'number' | 'integer', text: string): string | number | null => (
  type === 'string' || type === 'text' ? text : parseNumber(text, type === 'integer')
);

export const readWorkflowArgs = (
  spec: WorkflowArgsSpec,
  draft: WorkflowArgDraft,
): { args: WorkflowArgs; problem: null } | { args: null; problem: WorkflowArgsProblem } => {
  const args: WorkflowArgs = {};
  for (const [name, arg] of Object.entries(spec)) {
    if (arg.type === 'boolean') {
      args[name] = draft.flags[name] === true;
      continue;
    }
    const text = (draft.text[name] ?? '').trim();
    if (!text) {
      if (arg.required && arg.default === undefined) return { args: null, problem: { name, kind: 'required' } };
      delete args[name];
      continue;
    }
    const itemType = arg.type === 'array' ? arg.items ?? 'string' : arg.type;
    const parts = arg.type !== 'array' ? [text] : text.split(itemType === 'string' ? /\n/ : /[,\n]/).map((part) => part.trim()).filter(Boolean);
    const values: (string | number)[] = [];
    for (const part of parts) {
      const value = parseItem(itemType, part);
      if (value === null) return { args: null, problem: { name, kind: itemType === 'integer' ? 'integer' : 'number' } };
      if (arg.enum && !arg.enum.includes(value)) return { args: null, problem: { name, kind: 'choice' } };
      values.push(value);
    }
    args[name] = arg.type === 'array' ? values : values[0] ?? '';
  }
  return { args, problem: null };
};

export const hasWorkflowArgs = (spec: WorkflowArgsSpec | null | undefined): spec is WorkflowArgsSpec => Boolean(spec && Object.keys(spec).length > 0);
