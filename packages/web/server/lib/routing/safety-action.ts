import { z } from 'zod';

import type { JsonObject, JsonValue } from '../shared/json-values.js';

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema),
]));
export const jsonObjectSchema = z.record(z.string(), jsonValueSchema);

export interface SafetyAction {
  type: string;
  metadata: JsonObject;
  patterns?: string[];
}

export interface PermissionEventFields {
  action: string;
  resources: string[];
  metadata?: JsonObject | undefined;
}

export interface ToolCallInput {
  name: string;
  input: JsonObject;
}

const DIFF_SIDE_LIMIT = 1500;

const textSchema = z.string().catch('');
const fileDiffSchema = z.object({ patch: z.string() });

const cut = (text: string) => (text.length <= DIFF_SIDE_LIMIT
  ? text
  : `${text.slice(0, DIFF_SIDE_LIMIT)}\n... (${text.length - DIFF_SIDE_LIMIT} more characters)`);

const diffLines = (sign: '-' | '+', text: string) => cut(text).split('\n').map((line) => `${sign} ${line}`).join('\n');

const textOf = (value: JsonValue | undefined) => textSchema.parse(value);

const hasOnly = (metadata: JsonObject, keys: readonly string[]) => Object.keys(metadata).every((key) => keys.includes(key));

const BUILTIN_TOOLS = new Set(['shell', 'edit', 'write', 'webfetch', 'read', 'grep', 'glob', 'skill', 'todowrite', 'subagent', 'question', 'execute', 'websearch']);

const TOOL_ACTIONS = { shell: 'shell', edit: 'edit', write: 'edit', webfetch: 'webfetch' } satisfies Record<string, string>;

const isToolWithAction = (name: string): name is keyof typeof TOOL_ACTIONS => Object.hasOwn(TOOL_ACTIONS, name);

export const actionFromToolCall = ({ name, input }: ToolCallInput): SafetyAction | null => {
  if (name === 'shell') {
    const command = textOf(input.command);
    return command ? { type: 'bash', metadata: { command } } : null;
  }
  if (name === 'edit') {
    return {
      type: 'edit',
      metadata: {
        filePath: textOf(input.path) || textOf(input.filePath),
        diff: `${diffLines('-', textOf(input.oldString))}\n${diffLines('+', textOf(input.newString))}`,
      },
    };
  }
  if (name === 'write') {
    return { type: 'edit', metadata: { filePath: textOf(input.path) || textOf(input.filePath), diff: diffLines('+', textOf(input.content)) } };
  }
  if (name === 'webfetch') {
    const url = textOf(input.url);
    return url ? { type: 'webfetch', metadata: { url } } : null;
  }
  if (BUILTIN_TOOLS.has(name)) return null;
  return { type: 'mcp', metadata: { tool: name, arguments: input } };
};

const webfetchAction = (resources: string[], metadata: JsonObject): SafetyAction => {
  const action: SafetyAction = { type: 'webfetch', metadata: { url: resources[0] ?? textOf(metadata.url) } };
  const method = textOf(metadata.method).toUpperCase();
  if (method && method !== 'GET') action.metadata.method = method;
  return action;
};

export const actionFromPermissionEvent = ({ action, resources, metadata = {} }: PermissionEventFields): SafetyAction => {
  if (action === 'shell' && hasOnly(metadata, ['reason'])) return { type: 'bash', metadata: { command: resources.join('\n') } };
  if (action === 'edit' && hasOnly(metadata, ['files'])) {
    const files = Array.isArray(metadata.files) ? metadata.files : [];
    const diff = files.map((file) => fileDiffSchema.safeParse(file).data?.patch ?? '').filter(Boolean).join('\n');
    return { type: 'edit', metadata: { filePath: resources.length === 1 ? resources[0] ?? '' : resources, diff: cut(diff) } };
  }
  if (action === 'webfetch' && hasOnly(metadata, ['url', 'method'])) return webfetchAction(resources, metadata);
  const mcpInput = jsonObjectSchema.safeParse(metadata.input);
  if (mcpInput.success && hasOnly(metadata, ['input'])) return { type: 'mcp', metadata: { tool: action, arguments: mcpInput.data } };
  return { type: action, patterns: resources, metadata };
};

export const safetyActionFor = (event: PermissionEventFields, call: ToolCallInput | null): SafetyAction => {
  const fromCall = call && (isToolWithAction(call.name) ? TOOL_ACTIONS[call.name] : call.name) === event.action
    ? actionFromToolCall(call)
    : null;
  return fromCall ?? actionFromPermissionEvent(event);
};
