import { z } from 'zod';
import { parseMetadata } from '@/lib/metadataParse';
import type { Metadata } from '@/lib/opencode/model';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { MachineRequestError } from './nodes-api';

const nodesPath = '/api/openchamber/nodes';
const serverError = z.object({ error: z.string(), code: z.string().optional() });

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

const loginSchema = z.object({ provider: z.string(), account: z.string(), label: z.string(), instance: z.string().nullable() });
const provisionJobSchema = z.object({
  nodeId: z.string(),
  state: z.enum(['running', 'done', 'failed', 'cancelled']),
  awaitingConsent: z.boolean().default(false),
  signIn: z.object({ userCode: z.string(), verificationUri: z.string(), verificationUriComplete: z.string().nullable(), expiresAt: z.number() }).passthrough().nullable(),
  account: z.object({ accountId: z.string(), email: z.string() }).nullable(),
  storageNotSetUp: z.boolean(),
  enrolment: z.object({ code: z.string(), link: z.string(), expiresAt: z.number(), match: z.string().nullable() }).passthrough().nullable(),
  invited: z.boolean(),
  awaitingMatch: z.boolean().default(false),
  keysReady: z.boolean(),
  syncing: z.array(z.string()).nullable(),
  synced: z.object({ kinds: z.number(), held: z.number() }).nullable(),
  logins: z.array(loginSchema),
  syncOff: z.boolean(),
  error: z.object({ code: z.string(), message: z.string() }).nullable(),
  startedAt: z.number(),
});
const jobAnswer = z.object({ job: provisionJobSchema.nullable() });

export type MachineProvisionJob = z.infer<typeof provisionJobSchema>;

export const readMachineAccountJob = (id: string, signal?: AbortSignal) => request(`${machinePath(id)}/account`, jobAnswer, { signal });
export const startMachineAccountJob = (id: string) => request(`${machinePath(id)}/account`, jobAnswer, { method: 'POST' });
export const confirmMachineAccountMatch = (id: string) => request(`${machinePath(id)}/account/match-seen`, jobAnswer, { method: 'POST' });
export const cancelMachineAccountJob = (id: string) => request(`${machinePath(id)}/account`, jobAnswer, { method: 'DELETE' });

const consentPath = '/api/openchamber/node/account-consent';
const consentRequestSchema = z.object({ id: z.string(), hub: z.string(), email: z.string().nullable(), expiresAt: z.number() });

export type AccountConsentRequest = z.infer<typeof consentRequestSchema>;

export const readAccountConsentRequests = async (signal?: AbortSignal) => (
  await request(consentPath, z.object({ requests: z.array(consentRequestSchema) }), { signal })
).requests;
export const answerAccountConsent = (id: string, allow: boolean) => (
  request(`${consentPath}/${encodeURIComponent(id)}`, z.object({ ok: z.literal(true) }), { method: 'POST', body: JSON.stringify({ allow }) })
);

const machineAccessPath = '/api/openchamber/node/machine-access';
const machineAccessSchema = z.object({ allowAccountHubs: z.boolean() });

export const readMachineAccess = async (signal?: AbortSignal) => (await request(machineAccessPath, machineAccessSchema, { signal })).allowAccountHubs;
export const saveMachineAccess = async (allowAccountHubs: boolean) => (
  await request(machineAccessPath, machineAccessSchema, { method: 'PUT', body: JSON.stringify({ allowAccountHubs }) })
).allowAccountHubs;

const carryCandidatesSchema = z.object({
  files: z.array(z.object({ path: z.string(), size: z.number(), suggested: z.boolean() })),
  truncated: z.boolean(),
});
const checkoutSchema = z.object({ directory: z.string(), name: z.string() });
const moveDestinationSchema = z.enum(['existing', 'worktree']);
const moveCheckoutHolderSchema = z.object({
  directory: z.string(),
  dirty: z.boolean(),
  headMatchesCommit: z.boolean(),
  diverged: z.boolean(),
});
const moveCheckoutSchema = checkoutSchema.extend({
  holder: moveCheckoutHolderSchema.nullable().optional(),
  branchDiverged: z.boolean().optional(),
  branchClash: z.boolean().optional(),
});
const projectMatchSchema = z.object({
  identity: z.string(),
  checkouts: z.array(checkoutSchema),
  routeIsSecure: z.boolean(),
  kept: z.boolean().default(false),
  fileSealError: z.enum(['machine_key_changed', 'unavailable']).optional(),
});
const sentProjectSchema = z.object({ directory: z.string(), key: z.string(), identity: z.string(), cloned: z.boolean(), written: z.number(), kept: z.array(z.string()).default([]) });
const movePlanSchema = z.object({
  identity: z.string(),
  branch: z.string().nullable(),
  commit: z.string(),
  needsPush: z.boolean(),
  canPush: z.boolean(),
  uncommitted: z.boolean(),
  newFiles: z.array(z.string()),
  worktreeSupported: z.boolean().optional().default(false),
  checkouts: z.array(moveCheckoutSchema),
});
const movedSchema = z.object({
  nodeId: z.string().nullable(), machine: z.string(), sessionId: z.string(), directory: z.string(), key: z.string(), at: z.number(), pushed: z.boolean(),
});

export type CarryCandidate = z.infer<typeof carryCandidatesSchema>['files'][number];
export type MoveDestination = z.infer<typeof moveDestinationSchema>;
export type SessionMovePlan = z.infer<typeof movePlanSchema>;

const query = (directory: string) => `directory=${encodeURIComponent(directory)}`;

export const readCarryCandidates = (directory: string, signal?: AbortSignal) => request(`${nodesPath}/carry-candidates?${query(directory)}`, carryCandidatesSchema, { signal });
export const matchProjectOnMachine = (id: string, directory: string, signal?: AbortSignal) => request(`${machinePath(id)}/projects/match?${query(directory)}`, projectMatchSchema, { signal });
export const sendProjectToMachine = (id: string, body: { directory: string; files: string[]; target: { kind: 'existing'; directory: string } | { kind: 'clone' } }) => (
  request(`${machinePath(id)}/projects/send`, sentProjectSchema, { method: 'POST', body: JSON.stringify(body) })
);
const sessionMovePath = (target: string, sessionId: string, source: string | null) =>
  `${machinePath(target)}/sessions/${encodeURIComponent(sessionId)}/move${source ? `?source=${encodeURIComponent(source)}` : ''}`;

export const planSessionMove = (id: string, sessionId: string, source: string | null, signal?: AbortSignal) => request(sessionMovePath(id, sessionId, source), movePlanSchema, { signal });
export const moveSessionToMachine = (id: string, sessionId: string, source: string | null, body: { projectDirectory: string; push: boolean; destination?: MoveDestination }) => (
  request(sessionMovePath(id, sessionId, source), movedSchema, { method: 'POST', body: JSON.stringify(body) })
);
const redirectSchema = z.object({ redirect: z.object({ sessionId: z.string(), machine: z.string(), key: z.string().nullable() }).nullable() });
export const readSessionMoveRedirect = async (id: string) =>
  (await request(`${nodesPath}/session-moves/${encodeURIComponent(id)}`, redirectSchema)).redirect;

const movedToSchema = z.object({
  nodeId: z.string(), machine: z.string(), sessionId: z.string(), directory: z.string(), key: z.string(), at: z.number(),
  sourceSessionId: z.string().optional(),
});
const movedToMetadataSchema = z.object({ openchamber: z.object({ movedTo: movedToSchema }) });
type SessionMovedTo = z.infer<typeof movedToSchema>;

export const movedToOf = (metadata: Metadata | undefined, sessionId: string | null): SessionMovedTo | null => {
  const movedTo = parseMetadata(movedToMetadataSchema, metadata).data?.openchamber.movedTo;
  return movedTo && (movedTo.sourceSessionId === undefined || movedTo.sourceSessionId === sessionId) ? movedTo : null;
};

const accountMachineSchema = z.object({
  deviceId: z.string(),
  instanceId: z.string().nullable(),
  serverId: z.string().nullable(),
  name: z.string(),
  surface: z.string(),
  nodeId: z.string().nullable(),
  state: z.enum(['connected', 'connecting', 'not-connected', 'offline', 'needs-keys', 'failed', 'removed', 'no-route', 'not-a-server']),
  error: z.string().nullable(),
});
const accountMachinesAnswer = z.object({ machines: z.array(accountMachineSchema) });

export type AccountMachine = z.infer<typeof accountMachineSchema>;

export const listAccountMachines = async (signal?: AbortSignal) => (await request(`${nodesPath}/account-machines`, accountMachinesAnswer, { signal })).machines;
export const connectAccountMachine = async (serverId: string) => (await request(`${nodesPath}/account-machines/${encodeURIComponent(serverId)}/connect`, accountMachinesAnswer, { method: 'POST' })).machines;
