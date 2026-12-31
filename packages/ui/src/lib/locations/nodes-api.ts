import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { machineIcon, type MachineIconId } from './machine-icons';

export const nodesPath = '/api/openchamber/nodes';
const routeKind = z.enum(['direct', 'ssh', 'relay']);
const activity = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('disk'), bytes: z.number().nonnegative() }),
  z.object({ kind: z.literal('running'), count: z.number().int().positive() }),
  z.object({ kind: z.enum(['idle', 'unknown', 'busy']) }),
]).optional().catch(undefined);
export type MachineActivity = z.infer<typeof activity>;
const slots = z.object({
  total: z.number().int().positive(),
  busy: z.number().int().nonnegative(),
  free: z.number().int().nonnegative(),
});
const satelliteProject = z.object({
  identity: z.string(),
  files: z.array(z.string()),
  state: z.enum(['cloning', 'ready', 'needs_sign_in', 'failed', 'unknown', 'sending_files', 'files_refused', 'removing']),
  directory: z.string().nullable(),
  fetchedAt: z.string().nullable(),
  error: z.string().nullable(),
  refusedFiles: z.array(z.object({ path: z.string(), reason: z.string(), code: z.literal('insecure_route').optional() })).optional(),
  keptFiles: z.array(z.string()).optional(),
});
const machine = z.object({
  icon: machineIcon.optional().catch(undefined),
  id: z.string(),
  linked: z.boolean().default(true),
  removal: z.literal('pending').nullable().default(null),
  name: z.string(),
  serverId: z.string(),
  source: z.string(),
  routes: z.array(z.object({ kind: routeKind, label: z.string(), url: z.string().nullable().optional() })),
  auto: z.boolean(),
  agents: z.boolean().default(true),
  showInSidebar: z.boolean().default(true),
  addedAt: z.string(),
  lastSeenAt: z.string().nullable(),
  last: z.object({ version: z.string(), platform: z.string(), capabilities: z.array(z.string()) }).nullable(),
  reach: z.enum(['checking', 'online', 'unreachable', 'needs_update', 'refused']),
  route: routeKind.nullable(),
  error: z.string().nullable(),
  errorCode: z.string().nullable().default(null),
  running: z.number().int().nonnegative().nullable().optional(),
  activity,
  slots: slots.nullable(),
  projects: z.array(z.object({
    directory: z.string(),
    name: z.string(),
    identity: z.string().nullable(),
    defaultBranch: z.string().nullable(),
    worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })),
  })).nullable(),
  satellite: z.array(satelliteProject).default([]),
  checkedAt: z.string().nullable(),
});
const serverError = z.object({ error: z.string(), code: z.string().optional() });

export type Machine = z.infer<typeof machine>;
export type SatelliteProject = z.infer<typeof satelliteProject>;
export type AddMachineRequest =
  | { method: 'pairing'; link: string }
  | { method: 'password'; url: string; password?: string }
  | { method: 'ssh'; destination: string; port: number; command?: string; install?: boolean };

export class MachineRequestError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

export async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
  const response = await runtimeFetch(path, {
    ...init,
    headers: init?.body == null
      ? { Accept: 'application/json' }
      : { Accept: 'application/json', 'Content-Type': 'application/json' },
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const parsed = serverError.safeParse(payload);
    if (parsed.success) throw new MachineRequestError(parsed.data.error, parsed.data.code);
    throw new Error(`Machine request failed (${response.status})`);
  }
  return schema.parse(payload);
}

export const machinePath = (id: string) => `${nodesPath}/${encodeURIComponent(id)}`;

export async function listMachines(signal: AbortSignal, reportedOnly = false) {
  return request(reportedOnly ? `${nodesPath}?reported=1` : nodesPath, z.object({ nodes: z.array(machine), localActivity: activity }), { signal });
}

export function addMachine(input: AddMachineRequest) {
  return request(nodesPath, z.object({ node: machine, updated: z.boolean() }), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateMachine(id: string, input: { name: string } | { auto: boolean } | { agents: boolean } | { showInSidebar: boolean } | { icon: MachineIconId }) {
  return request(machinePath(id), z.object({ ok: z.literal(true) }), {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function retryMachine(id: string) {
  return request(`${machinePath(id)}/retry`, z.object({ node: machine }), { method: 'POST' });
}

export function removeMachine(id: string) {
  return request(machinePath(id), z.object({ removed: z.literal(true), revoked: z.boolean() }), { method: 'DELETE' });
}

const autoChoice = z.object({
  reason: z.enum(['only', 'pressure', 'fewer', 'headroom', 'unknown']).optional().catch(undefined),
  target: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('local') }),
    z.object({ kind: z.literal('node'), nodeId: z.string(), name: z.string() }),
  ]).nullable(),
  directory: z.string().nullable().optional(),
  passed: z.array(z.object({ name: z.string(), reason: z.string() })),
});

export type AutoChoice = z.infer<typeof autoChoice>;
export function chooseAutoTarget(directory: string, model: string | null, signal?: AbortSignal) {
  return request(`${nodesPath}/auto`, autoChoice, { method: 'POST', body: JSON.stringify({ directory, model }), signal });
}

export function confirmAutoTarget(directory: string, model: string | null, selected: { id: string; directory: string }, signal: AbortSignal) {
  return request(`${nodesPath}/auto/confirm`, autoChoice, { method: 'POST', body: JSON.stringify({ directory, model, selected }), signal });
}

const satelliteAnswer = z.object({ satellite: z.array(satelliteProject) });

export function bindSatelliteProject(id: string, input: { directory: string; files: string[] }) {
  return request(`${machinePath(id)}/satellite`, satelliteAnswer, { method: 'PUT', body: JSON.stringify(input) });
}

export function unbindSatelliteProject(id: string, identity: string) {
  return request(`${machinePath(id)}/satellite?identity=${encodeURIComponent(identity)}`, satelliteAnswer, { method: 'DELETE' });
}

