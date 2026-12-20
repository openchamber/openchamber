
import { z } from 'zod';

import { TRACKER_PROVIDER_HEALTH_REASON_MAX } from '@openchamber/sdk';

import type { RuntimeFetchOptions } from '@openchamber/ui/lib/runtime-fetch';
import type {
  TrackerAccount,
  TrackerAuthStart,
  TrackerAuthStatus,
  TrackerComment,
  TrackerCommentCreateResult,
  TrackerConnectFailureCode,
  TrackerConnectInfo,
  TrackerConnectResult,
  TrackerItem,
  TrackerItemResult,
  TrackerItemSummary,
  TrackerListResult,
  TrackerMappingResult,
  TrackerPerson,
  TrackerPreferences,
  TrackerSavedFiltersResult,
  TrackerSessionStatusPostResult,
  TrackerStatesResult,
  TrackerWorkflowState,
} from '@openchamber/ui/lib/api/types';

export type TrackerFetch = (input: string, init?: RuntimeFetchOptions) => Promise<Response>;

export type TrackerRequest = { method: 'GET' | 'POST' | 'PUT' | 'DELETE'; body?: string };

const errorSchema = z.object({ error: z.string() });


export const failureOf = async (response: Response, fallback: string): Promise<Error> => {
  const failure = errorSchema.safeParse(await response.json().catch(() => null));
  return new Error((failure.success && failure.data.error.trim()) || response.statusText || fallback);
};


export async function requestJson<T>(fetch: TrackerFetch, path: string, request: TrackerRequest, schema: z.ZodType<T>, failure: string): Promise<T> {
  const headers = new Headers({ Accept: 'application/json' });
  if (request.body !== undefined) headers.set('Content-Type', 'application/json');
  const response = await fetch(path, { method: request.method, body: request.body, headers });
  if (!response.ok) throw await failureOf(response, failure);
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new Error(`${failure}: unreadable answer`);
  return parsed.data;
}

const text = z.string().trim().min(1);
const title = z.string().trim().max(4_096).catch('');
const opaqueText = z.string().min(1).max(1_024);
const optionalText = z.string().trim().nullish().catch(null).transform((value) => value || null);

const categorySchema = z.enum(['triage', 'backlog', 'todo', 'in-progress', 'done', 'canceled']);
const prioritySchema = z.enum(['none', 'urgent', 'high', 'medium', 'low']);


const listOf = <T>(schema: z.ZodType<T>) => z.array(z.unknown()).catch([]).transform((values) => values.flatMap((value) => {
  const parsed = schema.safeParse(value);
  return parsed.success ? [parsed.data] : [];
}));

const personSchema: z.ZodType<TrackerPerson | null> = z.object({ name: optionalText, avatarUrl: optionalText })
  .nullish()
  .catch(null)
  .transform((person) => (person && (person.name || person.avatarUrl) ? person : null));

const labelColor = z.string().nullish().catch(null).transform((value) => {
  const hex = value?.trim().replace(/^#/, '') ?? '';
  return /^[0-9a-f]{6}$/i.test(hex) ? `#${hex.toLowerCase()}` : null;
});

const stateSchema = z.object({
  id: optionalText,
  name: z.string().trim().catch(''),
  category: categorySchema.nullable().catch(null),
}).nullish().catch(null).transform((state) => state ?? null);

const progressSchema = z.object({ total: z.number().int().positive(), done: z.number(), more: z.boolean().catch(false) })
  .nullish()
  .catch(null)
  .transform((progress) => (progress ? { ...progress, done: Math.min(Math.max(progress.done, 0), progress.total) } : null));

const containerRefSchema = z.object({ id: text, key: optionalText, name: text });
const containerSchema = containerRefSchema.extend({
  kind: z.enum(['project', 'board', 'sprint']).optional().catch(undefined),
  parent: containerRefSchema.nullish().catch(null),
});

const labelSchema = z.object({ id: text, name: text, color: labelColor });
const fieldSchema = z.object({ id: text, label: text, value: z.string().max(1_024) });
const relatedExtras = {
  labels: listOf(labelSchema).optional(),
  fields: listOf(fieldSchema).optional(),
  progress: progressSchema.optional(),
};

const summaryFields = {
  provider: text,
  instance: z.string().trim().min(1).max(2_048).optional().catch(undefined),
  id: text,
  identifier: text,
  title,
  url: text,
  state: stateSchema,
  priority: prioritySchema.nullish().catch(null),
  assignee: personSchema.optional(),
  container: containerSchema.nullish().catch(null),
  updatedAt: optionalText.optional(),
};


const relatedSchema: z.ZodType<TrackerItemSummary> = z.object({ ...summaryFields, ...relatedExtras });

const summaryObject = z.object({
  ...summaryFields,
  ...relatedExtras,
  parent: relatedSchema.nullish().catch(null),
});
const summarySchema: z.ZodType<TrackerItemSummary> = summaryObject;

const commentSchema: z.ZodType<TrackerComment> = z.object({
  id: text,
  body: z.string().catch(''),
  createdAt: optionalText,
  author: personSchema,
});

const itemSchema: z.ZodType<TrackerItem> = summaryObject.extend({
  description: z.string().nullish().catch(null).transform((value) => value ?? null),
  comments: listOf(commentSchema),
  children: listOf(relatedSchema),
  childrenMore: z.boolean().catch(false),
});

export const disconnected = z.object({ connected: z.literal(false) }).transform(() => ({ connected: false as const }));

export const listResultSchema: z.ZodType<TrackerListResult> = z.union([
  disconnected,
  z.object({
    connected: z.literal(true),
    items: listOf(summarySchema),
    cursor: optionalText,
    hasMore: z.boolean().catch(false),
  }),
]);

export const itemResultSchema: z.ZodType<TrackerItemResult> = z.union([
  disconnected,
  z.object({ connected: z.literal(true), item: itemSchema.nullish().catch(null).transform((item) => item ?? null) }),
]);

const workflowStateSchema: z.ZodType<TrackerWorkflowState> = z.object({
  id: text,
  name: text,
  category: categorySchema.nullable().catch(null),
  position: z.number().catch(0),
});

export const statesResultSchema: z.ZodType<TrackerStatesResult> = z.union([
  disconnected,
  z.object({ connected: z.literal(true), states: listOf(workflowStateSchema) }),
]);

const savedFilterSchema = z.object({ id: opaqueText, name: z.string().min(1).max(256) }).strict();

export const savedFiltersResultSchema: z.ZodType<TrackerSavedFiltersResult> = z.union([
  disconnected,
  z.object({ connected: z.literal(true), filters: z.array(savedFilterSchema).max(100) }),
]);

const accountHealthSchema = z.object({
  state: z.literal('needs-attention'),
  reason: z.string().trim().min(1).max(TRACKER_PROVIDER_HEALTH_REASON_MAX),
  checkedAt: z.number().int().nonnegative(),
});

const accountSchema: z.ZodType<TrackerAccount> = z.object({
  id: text,
  login: z.string().max(256).nullable().optional().catch(undefined),
  name: optionalText,
  instance: z.string().trim().min(1).max(2_048).nullable().optional().catch(undefined),
  user: personSchema.optional(),
  current: z.boolean().catch(false),
  authorizedAt: z.number().nullish().catch(null),

  status: z.enum(['valid', 'invalid']).optional().catch(undefined),
  invalidReason: z.string().trim().min(1).max(256).optional().catch(undefined),
  health: accountHealthSchema.optional().catch(undefined),
  method: z.enum(['oauth', 'token', 'service']).optional().catch(undefined),
});


const connectInfoSchema: z.ZodType<TrackerConnectInfo> = z.object({
  instance: z.string().trim().min(1).max(2_048).nullable().catch(null),
  instances: z.union([
    z.object({ kind: z.literal('fixed'), origin: z.string().trim().min(1).max(2_048) }),
    z.object({ kind: z.literal('user'), label: z.string().trim().min(1).max(64), placeholder: z.string().trim().min(1).max(256).optional() }),
  ]),
  hasClient: z.boolean().catch(false),
  clients: z.array(z.string().trim().min(1).max(2_048)).catch([]).optional(),
  redirectUri: z.string().trim().min(1).max(2_048).nullable().catch(null),
});

export const authStatusSchema: z.ZodType<TrackerAuthStatus> = z.union([
  z.object({ connected: z.literal(false), accounts: listOf(accountSchema).optional(), connect: connectInfoSchema.optional().catch(undefined) }),
  z.object({
    connected: z.literal(true),
    account: accountSchema.nullish().catch(null),
    accounts: listOf(accountSchema),
    connect: connectInfoSchema.optional().catch(undefined),
  }),
]);

const CONNECT_FAILURES = ['UNSUPPORTED', 'INSTANCE_REQUIRED', 'INSTANCE_INVALID', 'INSTANCE_MISMATCH', 'UNSUPPORTED_INSTANCE', 'TOKEN_REQUIRED', 'TOKEN_REFUSED', 'USERNAME_REQUIRED', 'USERNAME_INVALID', 'CLIENT_MISSING', 'CONNECT_SUPERSEDED', 'ACCOUNT_MISMATCH', 'ACCOUNT_NOT_FOUND', 'TRACKER_UNAVAILABLE'] as const satisfies readonly TrackerConnectFailureCode[];
const connectFailureSchema = z.object({ error: z.string().optional(), code: z.string().optional() });


export const connectResultOf = async (response: Response): Promise<TrackerConnectResult> => {
  if (response.ok) return { ok: true };
  const failure = connectFailureSchema.safeParse(await response.json().catch(() => null));
  if (!failure.success) return { ok: false, code: 'failed', message: null };
  const known = z.enum(CONNECT_FAILURES).safeParse(failure.data.code);
  return { ok: false, code: known.success ? known.data : 'failed', message: failure.data.error?.trim() || null };
};

export const authStartSchema: z.ZodType<TrackerAuthStart> = z.object({
  authorizationUrl: text,
  expiresIn: z.number().positive(),
  attempt: z.string().trim().min(1).max(128).optional().catch(undefined),
});

export const mappingResultSchema: z.ZodType<TrackerMappingResult> = z.union([
  disconnected,
  z.object({
    connected: z.literal(true),
    defaultProjectPath: optionalText,
    containers: listOf(containerSchema.extend({ projectPath: optionalText })),
  }),
]);

export const preferencesSchema: z.ZodType<TrackerPreferences> = z.object({ sessionComments: z.boolean() });

export const commentResultSchema: z.ZodType<TrackerCommentCreateResult> = z.union([
  disconnected,
  z.object({ connected: z.literal(true), comment: z.object({ id: text }).nullable() }),
]);

export const sessionStatusResultSchema: z.ZodType<TrackerSessionStatusPostResult> = z.union([
  disconnected,
  z.object({ connected: z.literal(true), posted: z.literal(true), commentId: optionalText }),
  z.object({
    connected: z.literal(true),
    posted: z.literal(false),
    skipped: z.enum(['already-posted', 'issue-not-found', 'not-started', 'disabled', 'origin-not-public', 'other-server', 'instance-unknown', 'account-not-connected']),
  }),
]);
