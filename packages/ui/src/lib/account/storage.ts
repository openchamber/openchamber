import { z } from 'zod';

import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { isCapacitorApp } from '@/lib/platform';
import { runtimeFetch } from '@/lib/runtime-fetch';


const BASE = '/api/openchamber-account';

const keyStateSchema = z.enum([
  'checking', 'offline', 'needs-setup', 'needs-enrolment', 'waiting-approval', 'ready', 'rotating',
  'keys-unreadable', 'revoked', 'fork-detected', 'incarnation-changed', 'unsupported-format',
]);

const accountKeysSchema = z.object({
  accountId: z.string(),
  keys: keyStateSchema,
  syncs: z.boolean(),
  draft: z.enum(['setup', 'new-kit']).nullable(),
  enrolment: z.object({ code: z.string(), expiresAt: z.number(), link: z.string().optional(), check: z.string().nullable().optional(), match: z.string().nullable().optional(), matchConfirmed: z.boolean().optional() }).nullable(),
  enrolmentEnded: z.enum(['denied', 'expired', 'failed', 'cancelled', 'gone']).nullable(),
  pendingEnrolments: z.array(z.object({
    id: z.string(), deviceId: z.string(), deviceName: z.string().nullable(), kind: z.string().nullable(), createdAt: z.number(),
    match: z.union([
      z.object({ state: z.literal('waiting') }), z.object({ state: z.literal('choose'), choices: z.array(z.string()) }), z.object({ state: z.literal('elsewhere') }), z.object({ state: z.literal('lost') }),
    ]).nullable().optional(),
  })),
  invitation: z.object({ link: z.string(), expiresAt: z.number() }).nullable().optional(),
  joined: z.object({ deviceId: z.string(), at: z.number() }).nullable().optional(),
  devices: z.array(z.object({ id: z.string(), name: z.string().nullable(), kind: z.string(), current: z.boolean() })),
  generation: z.number(),
  waitingRevocations: z.number(),
  error: z.string().nullable(),
  safetyCode: z.string().min(1).optional().catch(undefined),
  safetyRoot: z.string().min(1).optional().catch(undefined),
});
export type AccountKeys = z.infer<typeof accountKeysSchema>;

export const accountKeysListSchema = z.object({ accounts: z.array(accountKeysSchema) });

const namespaceStateSchema = z.enum([
  'disabled', 'blocked-by-policy', 'retired', 'needs-choice', 'idle', 'dirty', 'syncing', 'conflict', 'needs-confirmation', 'needs-update', 'error',
]);

export const syncSnapshotSchema = z.object({
  state: z.enum(['idle', 'syncing', 'error', 'paused']),
  lastSyncedAt: z.number().nullable(),
  namespaces: z.record(z.string(), z.object({
    state: namespaceStateSchema,
    lastSyncedAt: z.number().nullable(),
    pending: z.number(),
    conflicts: z.array(z.object({ key: z.string(), title: z.string() })),
    deferred: z.array(z.object({ key: z.string(), title: z.string().optional(), reason: z.string() })).catch([]),
    skipped: z.array(z.object({ key: z.string(), title: z.string(), reason: z.string() })),
    rejected: z.array(z.object({ oid: z.string(), reason: z.string() })),
    pendingDeletes: z.object({ token: z.string(), keys: z.array(z.string()) }).nullable().catch(null),
    error: z.object({ code: z.string(), message: z.string(), at: z.number() }).nullable(),
  })),
});
export type SyncSnapshot = z.infer<typeof syncSnapshotSchema>;
export type NamespaceSyncState = z.infer<typeof namespaceStateSchema>;

const syncStatusSchema = z.object({
  configured: z.boolean(),
  policy: z.object({ accountSync: z.boolean(), accountSyncSecrets: z.boolean() }),
  kinds: z.record(z.string(), z.object({ enabled: z.boolean(), secret: z.boolean() })),
  status: syncSnapshotSchema.nullable(),
});
export type SyncStatus = z.infer<typeof syncStatusSchema>;

export class StorageRequestError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'StorageRequestError';
    this.code = code;
  }
}

const errorSchema = z.object({ error: z.string().optional(), code: z.string().optional() });

type RequestBody = Record<string, string | boolean>;

const request = async <Schema extends z.ZodType>(method: string, route: string, schema: Schema, body?: RequestBody): Promise<z.output<Schema>> => {
  const init: RequestInit = { method, headers: { Accept: 'application/json' } };
  if (body !== undefined) {
    init.headers = { Accept: 'application/json', 'Content-Type': 'application/json' };
    init.body = JSON.stringify(body);
  }
  const response = await runtimeFetch(`${BASE}${route}`, init);
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = errorSchema.safeParse(json);
    throw new StorageRequestError(parsed.success ? parsed.data.code ?? 'failed' : 'failed', parsed.success ? parsed.data.error ?? '' : '');
  }
  return schema.parse(json);
};

const keysRoute = (accountId: string, suffix: string) => `/accounts/${encodeURIComponent(accountId)}/keys${suffix}`;
const kitSchema = z.object({ kit: z.string() });

const planConflictSchema = z.object({
  key: z.string(),
  token: z.string(),
  local: z.string(),
  chunks: z.array(z.discriminatedUnion('type', [
    z.object({ type: z.literal('ok'), lines: z.array(z.string()) }),
    z.object({ type: z.literal('conflict'), base: z.array(z.string()), local: z.array(z.string()), remote: z.array(z.string()) }),
  ])),
});
export type PlanConflict = z.infer<typeof planConflictSchema>;

const serverStorageApi = {
  keys: () => request('GET', '/keys', accountKeysListSchema),
  refreshKeys: () => request('POST', '/keys/refresh', accountKeysListSchema),
  beginSetup: (accountId: string) => request('POST', keysRoute(accountId, '/setup'), kitSchema),
  beginNewKit: (accountId: string) => request('POST', keysRoute(accountId, '/new-kit'), kitSchema),
  draft: (accountId: string) => request('GET', keysRoute(accountId, '/draft'), z.object({ kind: z.enum(['setup', 'new-kit']), kit: z.string() })),
  discardDraft: (accountId: string) => request('DELETE', keysRoute(accountId, '/draft'), accountKeysListSchema),
  confirmDraft: (accountId: string, check: string) => request('POST', keysRoute(accountId, '/draft/confirm'), accountKeysListSchema, { check }),
  startEnrolment: (accountId: string, code?: string) => request('POST', keysRoute(accountId, '/enrol'), z.union([z.object({ code: z.string(), expiresAt: z.number() }), accountKeysListSchema]), code ? { code } : {}),
  confirmMatchSeen: (accountId: string) => request('POST', keysRoute(accountId, '/enrol/match-seen'), accountKeysListSchema, {}),
  openInvitation: (accountId: string) => request('POST', keysRoute(accountId, '/invitation'), accountKeysListSchema, {}),
  closeInvitation: (accountId: string) => request('DELETE', keysRoute(accountId, '/invitation'), accountKeysListSchema),
  startMatch: (accountId: string, enrolmentId: string) => request('POST', keysRoute(accountId, `/enrolments/${encodeURIComponent(enrolmentId)}/match`), accountKeysListSchema, {}),
  confirmMatch: (accountId: string, enrolmentId: string, code: string) =>
    request('POST', keysRoute(accountId, `/enrolments/${encodeURIComponent(enrolmentId)}/match/confirm`), z.object({ approved: z.boolean(), reason: z.string().optional() }), { code }),
  cancelEnrolment: (accountId: string) => request('DELETE', keysRoute(accountId, '/enrol'), accountKeysListSchema),
  approve: (accountId: string, enrolmentId: string, code: string) =>
    request('POST', keysRoute(accountId, `/enrolments/${encodeURIComponent(enrolmentId)}/approve`), z.object({ approved: z.boolean(), attemptsLeft: z.boolean().optional() }), { code }),
  checkCode: (accountId: string, enrolmentId: string, code: string) =>
    request('POST', keysRoute(accountId, `/enrolments/${encodeURIComponent(enrolmentId)}/check`), z.object({ check: z.string().nullable() }), { code }),
  deny: (accountId: string, enrolmentId: string) => request('POST', keysRoute(accountId, `/enrolments/${encodeURIComponent(enrolmentId)}/deny`), accountKeysListSchema, {}),
  restore: (accountId: string, kit: string) => request('POST', keysRoute(accountId, '/restore'), accountKeysListSchema, { kit }),
  rejoin: (accountId: string) => request('POST', keysRoute(accountId, '/rejoin'), accountKeysListSchema, {}),
  syncStatus: () => request('GET', '/sync/status', syncStatusSchema),
  setKind: (namespace: string, enabled: boolean) => request('PUT', '/sync/kinds', z.object({ kinds: z.record(z.string(), z.boolean()) }), { [namespace]: enabled }),
  chooseFirstSync: (choice: 'account' | 'local') => request('POST', '/sync/first-sync', z.object({ ok: z.boolean() }), { choice }),
  confirmDeletes: (namespace: string, token: string) => request('POST', '/sync/confirm-deletes', z.object({ ok: z.boolean() }), { namespace, token }),
  exportArchive: async (includeSecrets: boolean): Promise<{ blob: Blob; filename: string }> => {
    const response = await runtimeFetch(`${BASE}/sync/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ includeSecrets }),
    });
    if (!response.ok) {
      const parsed = errorSchema.safeParse(await response.json().catch(() => null));
      throw new StorageRequestError(parsed.success ? parsed.data.code ?? 'failed' : 'failed', parsed.success ? parsed.data.error ?? '' : '');
    }
    const named = /filename="([^"]+)"/.exec(response.headers.get('content-disposition') ?? '');
    return { blob: await response.blob(), filename: named?.[1] ?? 'openchamber-export.tar.gz' };
  },
  syncNow: () => request('POST', '/sync/now', z.object({ status: syncSnapshotSchema }), {}),
  setRetired: (namespace: string, retired: boolean) => request('POST', '/sync/retire', z.object({ ok: z.boolean() }), { namespace, retired }),
  planConflict: (key: string) => request('GET', `/sync/plan-conflict?key=${encodeURIComponent(key)}`, planConflictSchema),
  resolvePlan: (key: string, token: string, local: string, text: string) => request('POST', '/sync/plan-resolve', z.object({ ok: z.boolean() }), { key, token, local, text }),
};

export type AccountStorageHandlers = { keys: (accounts: AccountKeys[]) => void; sync?: (status: SyncSnapshot) => void; stale?: () => void };

export type AccountStorageBackend = { [Method in keyof typeof serverStorageApi]: (...args: Parameters<(typeof serverStorageApi)[Method]>) => ReturnType<(typeof serverStorageApi)[Method]> } & {
  kind: 'server' | 'phone';
  subscribe: (handlers: AccountStorageHandlers) => () => void;
};

const serverStorageBackend: AccountStorageBackend = {
  ...serverStorageApi,
  kind: 'server',
  subscribe: (handlers) => subscribeOpenchamberEvents((event) => {
    if (event.type === 'account-keys-changed') handlers.keys(event.accounts);
    else if (event.type === 'account-sync-changed') handlers.sync?.(event.status);
    else if (event.type === 'event-stream-ready') handlers.stale?.();
  }),
};

let phoneBackend: Promise<AccountStorageBackend> | null = null;

export const accountStorageBackend = (): Promise<AccountStorageBackend> => {
  if (!isCapacitorApp()) return Promise.resolve(serverStorageBackend);
  phoneBackend ??= import('./phoneStorage').then((module) => module.createPhoneStorageBackend());
  return phoneBackend;
};
