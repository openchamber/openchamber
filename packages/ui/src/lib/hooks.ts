import { z } from 'zod';
import { HOOK_EVENT_NAMES, type HookEventName } from './hook-events';
import { remoteDirectoryHeaders } from './locations/location';
import { runtimeFetch } from './runtime-fetch';

export class HookSettingsError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = 'HookSettingsError';
  }
}

export { HOOK_EVENT_NAMES, type HookEventName };
export type HookMatcherTarget = 'agent' | 'tool' | 'permissionAction' | 'model' | 'reason';
export type HookScope = 'global' | 'project';

const hookEventInfoSchema = z.object({
  event: z.enum(HOOK_EVENT_NAMES),
  blocking: z.boolean(),
  experimental: z.boolean(),
  matcherTarget: z.enum(['agent', 'tool', 'permissionAction', 'model', 'reason']).nullable(),
});

const hookDefinitionSchema = z.object({
  id: z.string(),
  name: z.string(),
  event: z.enum(HOOK_EVENT_NAMES),
  matcher: z.string(),
  command: z.string(),
  timeoutMs: z.number(),
  enabled: z.boolean(),
});

const hookViewSchema = hookDefinitionSchema.extend({
  scope: z.enum(['global', 'project']),
  approved: z.boolean(),
});

const hookScopeStateSchema = z.union([
  z.object({ status: z.literal('ok'), revision: z.string().min(1), hooks: z.array(hookViewSchema) }),
  z.object({ status: z.literal('invalid'), reason: z.string() }),
]);

const hooksResponseSchema = z.object({
  version: z.literal(1),
  events: z.array(hookEventInfoSchema),
  approvals: z.union([
    z.object({ status: z.literal('ok') }),
    z.object({ status: z.literal('invalid'), reason: z.string() }),
  ]),
  global: hookScopeStateSchema,
  project: z.object({
    id: z.string(),
    path: z.string(),
    file: z.string(),
    scope: hookScopeStateSchema,
  }).optional(),
});

export type HookEventInfo = z.infer<typeof hookEventInfoSchema>;
export type HookDefinition = z.infer<typeof hookDefinitionSchema>;
export type HookView = z.infer<typeof hookViewSchema>;
export type HookScopeState = z.infer<typeof hookScopeStateSchema>;
export type HooksResponse = z.infer<typeof hooksResponseSchema>;

const errorPayloadSchema = z.object({ error: z.string().min(1), code: z.string().optional() });

const requestHooks = async <T>(
  path: string,
  init: { method: 'GET' | 'PUT'; query?: Record<string, string>; body?: string; directory?: string | null },
  schema: z.ZodType<T>,
  failureMessage: string,
): Promise<T> => {
  const headers = new Headers(remoteDirectoryHeaders(init.directory) ?? undefined);
  headers.set('Accept', 'application/json');
  if (init.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await runtimeFetch(path, {
    method: init.method,
    headers,
    body: init.body,
    query: init.query,
    cache: 'no-store',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const error = errorPayloadSchema.safeParse(payload);
    throw new HookSettingsError(error.data?.error ?? failureMessage, error.data?.code ?? null);
  }
  const parsed = schema.safeParse(payload);
  if (!parsed.success) throw new HookSettingsError(`${failureMessage}: unexpected response`);
  return parsed.data;
};

export const fetchHooks = async ({ projectId, directory }: { projectId?: string | null; directory?: string | null } = {}): Promise<HooksResponse> => {
  const init = { method: 'GET' as const, directory };
  if (projectId) Object.assign(init, { query: { projectId } });
  return requestHooks('/api/hooks', init, hooksResponseSchema, 'Failed to load hooks');
};

export const saveHooks = async ({
  scope,
  revision,
  projectId,
  hooks,
  approveIds,
  directory,
}: {
  scope: HookScope;
  revision: string;
  projectId?: string | null;
  hooks: readonly HookDefinition[];
  approveIds?: readonly string[];
  directory?: string | null;
}): Promise<HooksResponse> => {
  const query = { scope };
  if (projectId) Object.assign(query, { projectId });
  const body = { revision, hooks };
  if (approveIds && approveIds.length > 0) Object.assign(body, { approveIds });
  const init = { method: 'PUT' as const, query, body: JSON.stringify(body), directory };
  return requestHooks('/api/hooks', init, hooksResponseSchema, 'Failed to save hooks');
};

export const createHookId = (): string => {
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) return `hook_${uuid.replace(/-/g, '').slice(0, 16)}`;
  return `hook_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
};
