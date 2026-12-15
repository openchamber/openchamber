import { randomUUID } from 'node:crypto';
import type { StartSessionResult } from '@openchamber/sdk';
import type { guestMessageSchema } from '@openchamber/sdk/schemas';
import { z } from 'zod';

import type { NodesHost } from './host.js';
import { readAnswerText } from './transport.js';
import { NodeError } from './errors.js';
import { parseExtensionLinkOperation } from '../openchamber-sessions/session-linked-issues.js';

const projectList = z.object({ projects: z.array(z.object({
  directory: z.string(), projectId: z.string().optional(),
  worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })),
})) });
const capabilities = z.object({ requested: z.array(z.string()), granted: z.array(z.string()) });
const installation = z.object({ id: z.string(), storageId: z.string(), enabled: z.boolean().optional(), capabilities });
const installed = z.object({ guests: z.array(z.unknown()) });
const createdSession = z.object({
  sessionId: z.string().regex(/^[A-Za-z0-9_-]+$/), directory: z.string(), promptDispatched: z.boolean(),
  worktree: z.object({ path: z.string(), name: z.string(), branch: z.string() }).optional(),
});

type SessionPayload = Extract<z.infer<typeof guestMessageSchema>, { type: 'start-session' }>['payload'];

export async function startMachineGuestSession(host: NodesHost, target: { nodeId: string; guestId: string; storageId: string; directory: string }, request: SessionPayload): Promise<StartSessionResult> {
  const { nodeId, guestId } = target;
  const call = async (path: string, body?: string, timeoutMs = 20_000) => {
    const response = await host.request(nodeId, {
      path, method: body ? 'POST' : 'GET', headers: body ? { accept: 'application/json', 'content-type': 'application/json' } : { accept: 'application/json' },
      body: body ? Buffer.from(body) : null, timeoutMs,
    });
    const text = await readAnswerText(response.body, 2 * 1024 * 1024);
    return { status: response.status, data: z.json().parse(JSON.parse(text)) };
  };
  const [catalog, folders] = await Promise.all([call('/api/guests'), call('/api/openchamber/node/projects')]);
  if (catalog.status !== 200 || folders.status !== 200) throw new NodeError('node_unreachable', 'The machine did not return its extensions and projects.');
  const guest = installed.parse(catalog.data).guests.map((row) => installation.safeParse(row).data).find((row) => row?.id === guestId);
  if (guest && guest.storageId !== target.storageId) throw new NodeError('UNSUPPORTED', 'Chat access has not been allowed.');
  if (!guest || guest.enabled === false || !guest.capabilities.requested.every((permission) => guest.capabilities.granted.includes(permission))
    || !guest.capabilities.granted.includes('sessions') || (request.text && !guest.capabilities.granted.includes('prompt'))) {
    throw new NodeError('NOT_GRANTED', 'The machine has not allowed this extension to start the requested chat.');
  }
  const projects = projectList.parse(folders.data).projects;
  const current = projects.find((project) => project.directory === target.directory || project.worktrees.some((tree) => tree.directory === target.directory));
  const project = request.projectId ? projects.find((candidate) => (candidate.projectId ?? candidate.directory) === request.projectId) : current;
  if (!current || !project) throw new NodeError('NO_DIRECTORY', 'Choose a project on this machine.');
  const tree = request.worktree;
  const existing = tree && tree !== true && tree.kind === 'existing' ? project.worktrees.find((entry) => entry.directory === tree.directory) : null;
  if (tree && tree !== true && tree.kind === 'existing' && !existing) throw new NodeError('NOT_FOUND', 'The worktree does not belong to the selected project.');
  const custom = tree && tree !== true && tree.kind === 'new' ? tree : null;
  const slug = request.id.replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '').toLowerCase();
  const name = custom?.name ?? `${request.kind === 'pull' ? 'pr' : 'issue'}-${slug || 'guest'}-${randomUUID().slice(0, 8)}`;
  const directory = existing?.directory ?? (request.projectId || tree ? project.directory : target.directory);
  const title = request.title.trim() || request.id;
  const providerId = `node:${nodeId}:${guestId}`;
  const link = parseExtensionLinkOperation({
    operation: 'link', extension: { id: guestId, storageId: guest.storageId },
    entry: { id: `guest:${providerId}:${request.id}`, identifier: request.id, providerId, title, url: request.url,
      kind: 'guest', thread: request.kind ?? 'issue', author: request.author, data: request.data, linkedAt: Date.now(),
      head: request.kind === 'pull' ? request.branches?.head : undefined, base: request.kind === 'pull' ? request.branches?.base : undefined },
  });
  if (!link.success) throw new NodeError('HOST_REJECTED', 'The extension item cannot be linked.');
  const allowed = async () => {
    const decision = (await host.extensionChatPermissions(nodeId))[guestId];
    return decision?.allowed && decision.storageId === guest.storageId;
  };
  if (!await allowed()) throw new NodeError('UNSUPPORTED', 'Chat access has not been allowed.');
  const answer = await call('/api/openchamber/sessions', JSON.stringify({
    directory, title: `${request.id} ${title}`.trim(),
    worktree: tree === true || custom ? { name, branchName: name, startRef: custom?.baseBranch } : undefined,
  }), 250_000);
  const partial = z.object({ partialAction: z.literal('worktree-created'), directory: z.string() }).safeParse(answer.data).data;
  if (partial) return { sessionId: null, sent: 'skipped', directory: partial.directory, worktree: { directory: partial.directory, name, branch: name, status: 'invalid' }, failure: 'bootstrap-failed' };
  if (answer.status !== 200) throw new NodeError('HOST_REJECTED', 'The machine could not start the chat.');
  const created = createdSession.parse(answer.data);
  const worktree = created.worktree ? { directory: created.worktree.path, name: created.worktree.name, branch: created.worktree.branch }
    : existing ? { directory: existing.directory, name: existing.directory.split('/').pop() || existing.directory, branch: existing.branch ?? '' } : undefined;
  const sessionPath = `/api/openchamber/sessions/${created.sessionId}`;
  const linked = Boolean(await allowed()) && await call(`${sessionPath}/links`, JSON.stringify({ ...link.data, directory: created.directory })).then((response) => response.status === 200, () => false);
  let sent: StartSessionResult['sent'] = 'skipped';
  if (request.text && linked && await allowed()) {
    sent = await call(`${sessionPath}/send`, JSON.stringify({ directory: created.directory, prompt: request.text })).then(
      (response) => response.status === 200 ? 'sent' : 'failed', () => 'failed');
  }
  const result: StartSessionResult = { sessionId: created.sessionId, directory: created.directory, sent, linked };
  if (worktree) result.worktree = { ...worktree, status: 'ready' };
  return result;
}
