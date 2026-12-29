import { z } from 'zod';
import { GUEST_STORAGE_KEY_MAX, GUEST_STORAGE_VALUE_BYTES, GUEST_STORAGE_KEYS_MAX, GUEST_PROJECT_ICON_DATA_URL_MAX } from './workspace.ts';

export const guestSessionContextSchema = z.object({
  tokens: z.number().nonnegative(), limit: z.number().positive().nullable(),
});
export const guestSessionTokenTotalsSchema = z.object({
  prompt: z.number().nonnegative(),
  output: z.number().nonnegative(),
  reasoning: z.number().nonnegative(),
  cacheRead: z.number().nonnegative(),
  cacheWrite: z.number().nonnegative(),
  cacheHitPercent: z.number().min(0).max(100).nullable(),
});

const identity = z.string().trim().min(1).max(1024);
const state = z.enum(['loading', 'ready', 'error']);
const worktree = z.object({
  directory: identity, name: z.string(), branch: z.string(),
  status: z.enum(['ready', 'pending', 'invalid', 'missing']),
});
export const guestWorkspaceQuerySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('projects') }).strict(),
  z.object({ kind: z.literal('workstreams') }).strict(),
  z.object({ kind: z.literal('worktrees'), projectId: identity }).strict(),
  z.object({ kind: z.literal('sessions'), projectId: identity }).strict(),
]);
export const guestWorkspaceSnapshotSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('projects'), state, projects: z.array(z.object({ id: identity, name: z.string(), directory: identity })) }),
  z.object({ kind: z.literal('workstreams'), state, workstreams: z.array(z.object({ id: identity, name: z.string() })) }),
  z.object({ kind: z.literal('worktrees'), projectId: identity, state, worktrees: z.array(worktree) }),
  z.object({ kind: z.literal('sessions'), projectId: identity, state,
    coverage: z.array(z.object({ directory: identity, state })),
    sessions: z.array(z.object({
      id: identity, title: z.string(), projectId: identity, directory: identity,
      workstreamId: identity.nullable().optional(),
      agent: z.string().optional(),
      parentId: identity.nullable(),
      createdAt: z.number(), updatedAt: z.number(), archivedAt: z.number().nullable(), worktree: worktree.nullable(),
      activity: z.enum(['unknown', 'idle', 'running', 'retrying', 'waiting-permission', 'waiting-question']),
      outcome: z.enum(['completed', 'failed']).nullable(), items: z.array(z.object({ id: identity, data: z.json().optional() })),
      links: z.array(z.object({ title: z.string(), url: z.string(), kind: z.enum(['issue', 'change']), linkedAt: z.number() })).optional(),
      inWork: z.boolean().optional(),
      unread: z.boolean().optional(),
      tool: z.object({ name: z.string(), target: z.string().nullable() }).nullable().optional(),
      context: guestSessionContextSchema.nullable().optional(),
      tokens: guestSessionTokenTotalsSchema.nullable().optional(),
    })),
  }),
]);
export const guestSessionWorktreeSchema = z.union([
  z.boolean(),
  z.object({ kind: z.literal('existing'), directory: identity }).strict(),
  z.object({ kind: z.literal('new'), name: z.string().trim().min(1).max(200).optional(), baseBranch: z.string().trim().min(1).max(200).optional() }).strict(),
]);
export const guestProjectIconSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('image'),
    mime: z.string().trim().min(1).max(100),
    dataUrl: z.string().min(1).max(GUEST_PROJECT_ICON_DATA_URL_MAX),
    background: z.string().trim().min(1).max(64).nullable(),
  }).strict(),
  z.object({
    kind: z.literal('symbol'),
    symbol: z.string().trim().min(1).max(64),
    color: z.string().trim().min(1).max(64).nullable(),
  }).strict(),
]);
const storageKey = z.string().min(1).max(GUEST_STORAGE_KEY_MAX);
export const guestStorageRequestSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('get'), key: storageKey, scope: z.enum(['instance', 'device']).optional() }).strict(),
  z.object({ op: z.literal('delete'), key: storageKey, scope: z.enum(['instance', 'device']).optional() }).strict(),
  z.object({ op: z.literal('set'), key: storageKey, value: z.json().refine((value) => new TextEncoder().encode(JSON.stringify(value)).length <= GUEST_STORAGE_VALUE_BYTES), scope: z.enum(['instance', 'device']).optional() }).strict(),
  z.object({ op: z.literal('keys'), scope: z.enum(['instance', 'device']).optional() }).strict(),
]);
export const guestStorageResultSchema = z.union([
  z.object({ storage: z.literal(true), op: z.literal('get'), found: z.literal(false) }),
  z.object({ storage: z.literal(true), op: z.literal('get'), found: z.literal(true), value: z.json() }),
  z.object({ storage: z.literal(true), op: z.enum(['set', 'delete']) }),
  z.object({ storage: z.literal(true), op: z.literal('keys'), keys: z.array(storageKey).max(GUEST_STORAGE_KEYS_MAX) }),
]);
