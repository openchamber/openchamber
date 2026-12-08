import { z } from 'zod';

import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { machinePathOf, nodeDirectoryKey, nodeIdOfLocation } from '@/lib/locations/location';
import { workflowArgsSpecSchema, type WorkflowArgs } from './args';
import {
  workflowAgentDetailSchema,
  workflowRunDetailSchema,
  workflowRunListSchema,
  type WorkflowAgentDetail,
  type WorkflowRun,
  type WorkflowRunDetail,
} from './model';

const errorSchema = z.object({ error: z.string().min(1) }).catch({ error: '' });

export type WorkflowRunAction = 'approve' | 'decline' | 'stop' | 'resume';

const failure = async (response: Response, fallback: string): Promise<Error> => {
  const payload = errorSchema.parse(await response.json().catch(() => null));
  return new Error(payload.error || `${fallback} (${response.status})`);
};

export async function fetchWorkflowRuns(sessionId: string): Promise<WorkflowRun[]> {
  const isCurrent = captureRuntimeInstance();
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  if (!isCurrent()) throw new Error('Runtime changed before reading workflow runs');
  const directory = useSessionUIStore.getState().getDirectoryForSession(sessionId);
  const response = await runtimeFetch('/api/openchamber/workflows', { directory, query: { sessionId } });
  if (!response.ok) throw await failure(response, 'Could not read workflow runs');
  const { runs } = workflowRunListSchema.parse(await response.json());
  const node = nodeIdOfLocation(directory);
  return node ? runs.filter((run) => run.parentSessionId === sessionId).map((run) => machineWorkflowRun(node, run)) : runs;
}

export const machineWorkflowRun = (node: string, run: WorkflowRun): WorkflowRun => ({
  ...run, directory: nodeDirectoryKey(node, run.directory),
  agents: run.agents.map((agent) => agent.directory ? { ...agent, directory: nodeDirectoryKey(node, agent.directory) } : agent),
});

export async function fetchProjectWorkflowRuns(directories: readonly string[]): Promise<WorkflowRun[]> {
  const directory = directories[0];
  const node = nodeIdOfLocation(directory);
  if (directories.some((path) => nodeIdOfLocation(path) !== node)) throw new Error('A workflow project must belong to one machine.');
  const query = new URLSearchParams();
  for (const path of directories) query.append('directory', path);
  const response = await runtimeFetch(`/api/openchamber/workflows?${query.toString()}`, { directory });
  if (!response.ok) throw await failure(response, 'Could not read workflow runs');
  const { runs } = workflowRunListSchema.parse(await response.json());
  return node ? runs.map((run) => machineWorkflowRun(node, run)) : runs;
}

const savedTriggerSchema = z.union([
  z.object({ cron: z.string(), timezone: z.string().optional() }),
  z.object({ event: z.string(), args: z.record(z.string(), z.unknown()).optional() }),
  z.object({ webhook: z.string(), events: z.array(z.string()).optional(), readOnly: z.boolean().optional() }),
]).and(z.object({ nextFireAt: z.number().nullable().optional(), error: z.string().nullable().optional() }));

const savedWorkflowListSchema = z.object({
  workflows: z.array(z.object({
    name: z.string().min(1),
    description: z.string().optional(),
    error: z.string().optional(),
    phases: z.array(z.string()).optional().catch(undefined),
    args: workflowArgsSpecSchema.nullable().optional().catch(null),
    triggers: z.array(savedTriggerSchema).optional().catch(undefined),
    approval: z.enum(['off', 'on', 'outdated']).optional().catch(undefined),
    fingerprint: z.string().optional().catch(undefined),
    queued: z.number().optional().catch(undefined),
    webhook: z.object({
      provider: z.string().nullable(),
      relayUrl: z.string().nullable(),
      directPath: z.string(),
      secret: z.string().nullable(),
      secretFromService: z.boolean(),
      readOnly: z.boolean(),
      github: z.string().nullable(),
      blocked: z.boolean(),
      relayError: z.string().nullable(),
      log: z.array(z.object({
        at: z.number(),
        outcome: z.string(),
        event: z.string().optional(),
        deliveryId: z.string().optional(),
        runId: z.string().optional(),
        reason: z.string().optional(),
      })),
    }).nullable().optional().catch(null),
    lastFire: z.object({
      at: z.number(),
      outcome: z.enum(['started', 'skipped', 'failed', 'queued']),
      runId: z.string().optional(),
      reason: z.string().optional(),
    }).nullable().optional().catch(null),
  })),
});

export type SavedWorkflow = z.infer<typeof savedWorkflowListSchema>['workflows'][number];
export type SavedWorkflowTrigger = z.infer<typeof savedTriggerSchema>;
export type SavedWorkflowWebhook = NonNullable<SavedWorkflow['webhook']>;
export type WebhookTrigger = Extract<SavedWorkflowTrigger, { webhook: string }>;
export const isWebhookTrigger = (trigger: SavedWorkflowTrigger): trigger is WebhookTrigger => 'webhook' in trigger;

type WebhookTarget = { directory: string; name: string; secret?: string };

const postWebhook = async (path: string, body: WebhookTarget, fallback: string) => {
  const response = await runtimeFetch(`/api/openchamber/workflows/saved/webhook/${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw await failure(response, fallback);
  return response.json();
};

const rotatedSchema = z.object({ githubError: z.string().nullable().optional() });
const registeredSchema = z.object({ repository: z.string() });

export const rotateWorkflowWebhook = async (input: { directory: string; name: string }) =>
  rotatedSchema.parse(await postWebhook('rotate', input, 'Could not replace the webhook address'));

export const setWorkflowWebhookSecret = async (input: { directory: string; name: string; secret: string }) => {
  await postWebhook('secret', input, 'Could not save the webhook secret');
};

export const registerWorkflowWebhookOnGitHub = async (input: { directory: string; name: string }) =>
  registeredSchema.parse(await postWebhook('github', input, 'Could not register the webhook on GitHub'));

export async function fetchSavedWorkflows(directory: string): Promise<SavedWorkflow[]> {
  const response = await runtimeFetch('/api/openchamber/workflows/saved', { query: { directory } });
  if (!response.ok) throw await failure(response, 'Could not read saved workflows');
  return savedWorkflowListSchema.parse(await response.json()).workflows;
}

export async function setSavedWorkflowTriggers(input: { directory: string; name: string; enabled: boolean; fingerprint?: string | undefined }): Promise<void> {
  const response = await runtimeFetch('/api/openchamber/workflows/saved/triggers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await failure(response, 'Could not change the workflow triggers');
}

const startedSchema = z.object({ runId: z.string().min(1), sessionId: z.string().min(1) });

export async function startSavedWorkflow(input: { directory: string; scriptDirectory: string; sessionId: string | null; name: string; args?: WorkflowArgs | undefined }): Promise<z.infer<typeof startedSchema>> {
  const response = await runtimeFetch('/api/openchamber/workflows/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw await failure(response, 'Could not start the workflow');
  return startedSchema.parse(await response.json());
}

const rerunSchema = z.object({ runId: z.string().min(1), sessionId: z.string().min(1).nullable() });

const scriptPath = (directory: string, path?: string | null) =>
  path && nodeIdOfLocation(directory) === nodeIdOfLocation(path) ? machinePathOf(path) : undefined;

export async function rerunWorkflowRun(run: WorkflowRun, input: { scriptDirectory: string | null; args?: WorkflowArgs | undefined }): Promise<z.infer<typeof rerunSchema>> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}/rerun`, {
    directory: run.directory,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ scriptDirectory: scriptPath(run.directory, input.scriptDirectory), args: input.args }),
  });
  if (!response.ok) throw await failure(response, 'Could not run the workflow again');
  return rerunSchema.parse(await response.json());
}

export async function fetchWorkflowRunDetail(run: Pick<WorkflowRun, 'id' | 'directory'>, scriptDirectory?: string | null): Promise<WorkflowRunDetail> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}`, { directory: run.directory, query: { scriptDirectory: scriptPath(run.directory, scriptDirectory) } });
  if (!response.ok) throw await failure(response, 'Could not read the workflow run');
  return workflowRunDetailSchema.parse(await response.json());
}

export async function fetchWorkflowAgentDetail(run: Pick<WorkflowRun, 'id' | 'directory'>, key: string): Promise<WorkflowAgentDetail> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}/agents/${encodeURIComponent(key)}`, { directory: run.directory });
  if (!response.ok) throw await failure(response, 'Could not read the workflow agent');
  return workflowAgentDetailSchema.parse(await response.json());
}

export async function deleteWorkflowRun(run: WorkflowRun): Promise<void> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}`, { method: 'DELETE', directory: run.directory });
  if (!response.ok) throw await failure(response, 'Could not delete the workflow run');
}

export async function answerWorkflowQuestion(run: WorkflowRun, answer: { key: string; choice: string | null; note: string }): Promise<void> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}/answer`, {
    directory: run.directory,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(answer),
  });
  if (!response.ok) throw await failure(response, 'The workflow did not take the answer');
}

export async function sendWorkflowRunAction(run: WorkflowRun, action: WorkflowRunAction): Promise<void> {
  const response = await runtimeFetch(`/api/openchamber/workflows/${encodeURIComponent(run.id)}/${action}`, {
    directory: run.directory,
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!response.ok) throw await failure(response, 'The workflow did not accept the action');
}
