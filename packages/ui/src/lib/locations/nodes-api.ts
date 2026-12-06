import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';

const nodesPath = '/api/openchamber/nodes';
const routeKind = z.enum(['direct', 'ssh', 'relay']);
const slots = z.object({
  total: z.number().int().positive(),
  busy: z.number().int().nonnegative(),
  free: z.number().int().nonnegative(),
});
const machine = z.object({
  id: z.string(),
  name: z.string(),
  serverId: z.string(),
  source: z.string(),
  routes: z.array(z.object({ kind: routeKind, label: z.string(), url: z.string().nullable().optional() })),
  auto: z.boolean(),
  addedAt: z.string(),
  lastSeenAt: z.string().nullable(),
  last: z.object({ version: z.string(), platform: z.string(), capabilities: z.array(z.string()) }).nullable(),
  reach: z.enum(['checking', 'online', 'unreachable', 'needs_update', 'refused']),
  route: routeKind.nullable(),
  error: z.string().nullable(),
  errorCode: z.string().nullable().default(null),
  slots: slots.nullable(),
  projects: z.array(z.object({
    directory: z.string(),
    name: z.string(),
    identity: z.string().nullable(),
    defaultBranch: z.string().nullable(),
    worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })),
  })).nullable(),
  checkedAt: z.string().nullable(),
});
const serverError = z.object({ error: z.string(), code: z.string().optional() });

export type Machine = z.infer<typeof machine>;
export type AddMachineRequest =
  | { method: 'pairing'; link: string }
  | { method: 'password'; url: string; password?: string }
  | { method: 'ssh'; destination: string; port: number; command?: string; install?: boolean };

export class MachineRequestError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

async function request<T>(path: string, schema: z.ZodType<T>, init?: RequestInit): Promise<T> {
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

const machinePath = (id: string) => `${nodesPath}/${encodeURIComponent(id)}`;

export async function listMachines(signal: AbortSignal): Promise<Machine[]> {
  const result = await request(nodesPath, z.object({ nodes: z.array(machine) }), { signal });
  return result.nodes;
}

export function addMachine(input: AddMachineRequest) {
  return request(nodesPath, z.object({ node: machine, updated: z.boolean() }), {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateMachine(id: string, input: { name: string } | { auto: boolean }) {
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

export async function readAgentSlots(signal: AbortSignal): Promise<number> {
  const result = await request('/api/openchamber/node/status', z.object({ slots }), { signal });
  return result.slots.total;
}
