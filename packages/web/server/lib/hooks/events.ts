import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { JsonObject, JsonValue } from '../magic-prompts/runtime.js';

export const HOOK_EVENT_NAMES = [
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PermissionRequest',
  'PreCompact',
  'SessionStart',
  'SubagentStart',
  'Interrupt',
  'SessionEnd',
  'Stop',
  'ModelRequest',
  'ModelResolve',
] as const;

export type HookEventName = (typeof HOOK_EVENT_NAMES)[number];

export type HookMatcherTarget = 'agent' | 'tool' | 'permissionAction' | 'model' | 'reason';

export interface HookEventInfo {
  event: HookEventName;
  blocking: boolean;
  experimental: boolean;
  matcherTarget: HookMatcherTarget | null;
}

export const HOOK_EVENT_CATALOG: readonly HookEventInfo[] = [
  { event: 'UserPromptSubmit', blocking: true, experimental: true, matcherTarget: 'agent' },
  { event: 'PreToolUse', blocking: true, experimental: false, matcherTarget: 'tool' },
  { event: 'PostToolUse', blocking: false, experimental: false, matcherTarget: 'tool' },
  { event: 'PermissionRequest', blocking: true, experimental: false, matcherTarget: 'permissionAction' },
  { event: 'PreCompact', blocking: false, experimental: true, matcherTarget: 'model' },
  { event: 'SessionStart', blocking: false, experimental: true, matcherTarget: 'agent' },
  { event: 'SubagentStart', blocking: false, experimental: true, matcherTarget: 'agent' },
  { event: 'Interrupt', blocking: false, experimental: true, matcherTarget: 'reason' },
  { event: 'SessionEnd', blocking: false, experimental: true, matcherTarget: null },
  { event: 'Stop', blocking: false, experimental: true, matcherTarget: null },
  { event: 'ModelRequest', blocking: false, experimental: true, matcherTarget: 'model' },
  { event: 'ModelResolve', blocking: false, experimental: true, matcherTarget: 'model' },
];

export const DEFAULT_HOOK_TIMEOUT_MS = 60_000;
export const MIN_HOOK_TIMEOUT_MS = 1_000;
export const MAX_HOOK_TIMEOUT_MS = 300_000;
export const MAX_HOOKS_PER_SCOPE = 100;
export const HOOKS_RUN_BUDGET_MS = 840_000;
export const MAX_HOOK_NAME_LENGTH = 120;
export const MAX_HOOK_MATCHER_LENGTH = 500;
export const MAX_HOOK_COMMAND_LENGTH = 20_000;

const HOOK_ID_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;

export interface HookDefinition {
  id: string;
  name: string;
  event: HookEventName;
  matcher: string;
  command: string;
  timeoutMs: number;
  enabled: boolean;
}

export class HookValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'HookValidationError';
  }
}

export const validateHookMatcher = (matcher: string): string | null => {
  if (matcher.length > MAX_HOOK_MATCHER_LENGTH) {
    return `Matcher must be at most ${MAX_HOOK_MATCHER_LENGTH} characters`;
  }
  if (matcher.trim() === '') return null;
  try {
    new RegExp(matcher);
    return null;
  } catch {
    return 'Matcher must be a valid regular expression';
  }
};

const idSchema = z.string().regex(HOOK_ID_PATTERN, 'id must match A-Za-z0-9._- (1 to 80 characters)');
const matcherSchema = z.string()
  .trim()
  .max(MAX_HOOK_MATCHER_LENGTH)
  .refine((matcher) => validateHookMatcher(matcher) === null, { message: 'matcher must be a valid regular expression' })
  .default('');
const hookFieldsSchema = z.object({
  name: z.string().trim().min(1).max(MAX_HOOK_NAME_LENGTH),
  event: z.enum(HOOK_EVENT_NAMES),
  matcher: matcherSchema,
  command: z.string().trim().min(1).max(MAX_HOOK_COMMAND_LENGTH),
  timeoutMs: z.number().int().min(MIN_HOOK_TIMEOUT_MS).max(MAX_HOOK_TIMEOUT_MS).default(DEFAULT_HOOK_TIMEOUT_MS),
  enabled: z.boolean().default(true),
});
const storedHookSchema = hookFieldsSchema.extend({ id: idSchema });
const inputHookSchema = hookFieldsSchema.extend({ id: idSchema.optional() });

const parseWith = <T>(schema: z.ZodType<T>, value: JsonValue | undefined, label: string): T => {
  const parsed = schema.safeParse(value);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0];
  const field = issue?.path.length ? `${String(issue.path.join('.'))}: ` : '';
  throw new HookValidationError(`${label}${field}${issue?.message ?? 'is invalid'}`);
};

export const parseStoredHook = (value: JsonValue | undefined, index: number): HookDefinition => (
  parseWith(storedHookSchema, value, `Hook ${index + 1}: `)
);

export const parseStoredHooks = (value: JsonValue | undefined): HookDefinition[] => {
  const hooks = parseWith(z.array(storedHookSchema).max(MAX_HOOKS_PER_SCOPE), value, '');
  const seen = new Set<string>();
  for (const hook of hooks) {
    if (seen.has(hook.id)) throw new HookValidationError(`Duplicate hook id ${JSON.stringify(hook.id)}`);
    seen.add(hook.id);
  }
  return hooks;
};

export const normalizeHookInput = (value: JsonValue | undefined, index: number, idFactory: () => string): HookDefinition => {
  const parsed = parseWith(inputHookSchema, value, `Hook ${index + 1}: `);
  return { ...parsed, id: parsed.id ?? idFactory() };
};

export const normalizeHookInputs = (value: JsonValue | undefined, idFactory: () => string): HookDefinition[] => {
  const entries = parseWith(z.array(inputHookSchema).max(MAX_HOOKS_PER_SCOPE), value, '');
  const seen = new Set<string>();
  const hooks: HookDefinition[] = [];
  for (const entry of entries) {
    const hook = { ...entry, id: entry.id ?? idFactory() };
    if (seen.has(hook.id)) throw new HookValidationError(`Duplicate hook id ${JSON.stringify(hook.id)}`);
    seen.add(hook.id);
    hooks.push(hook);
  }
  return hooks;
};

export const isHookEventName = (value: JsonValue | undefined): value is HookEventName => (
  HOOK_EVENT_NAMES.some((name) => name === value)
);

export const hookFingerprint = (hook: HookDefinition) => createHash('sha256')
  .update(JSON.stringify([1, hook.id, hook.name, hook.event, hook.matcher, hook.command, hook.timeoutMs, hook.enabled]))
  .digest('hex');

const isJsonObject = (value: JsonValue | undefined): value is JsonObject => (
  value !== null && typeof value === 'object' && !Array.isArray(value)
);

const isJsonString = (value: JsonValue | undefined): value is string => typeof value === 'string';

const readStringField = (data: JsonObject, key: string) => {
  const value = data[key];
  return isJsonString(value) ? value : '';
};

const readModelTarget = (data: JsonObject) => {
  const model = data.model;
  if (!isJsonObject(model)) return '';
  const providerID = isJsonString(model.providerID) ? model.providerID : '';
  const id = isJsonString(model.id) ? model.id : '';
  return providerID || id ? `${providerID}/${id}` : '';
};

export const hookMatchTarget = (event: HookEventName, data: JsonObject) => {
  switch (event) {
    case 'UserPromptSubmit':
    case 'SessionStart':
    case 'SubagentStart':
      return readStringField(data, 'agent');
    case 'PreToolUse':
    case 'PostToolUse':
      return readStringField(data, 'tool_name');
    case 'PermissionRequest':
      return readStringField(data, 'action');
    case 'PreCompact':
    case 'ModelRequest':
    case 'ModelResolve':
      return readModelTarget(data);
    case 'Interrupt':
      return readStringField(data, 'reason');
    case 'SessionEnd':
    case 'Stop':
      return '';
  }
};

export const hookMatches = (hook: Pick<HookDefinition, 'matcher'>, target: string) => {
  const matcher = hook.matcher.trim();
  if (!matcher) return true;
  try {
    return new RegExp(matcher).test(target);
  } catch {
    return false;
  }
};
