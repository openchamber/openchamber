import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { readAnswerText } from '../../machine-answer.js';
import { parseExtensionLinkOperation } from '../openchamber-sessions/session-linked-issues.js';
import { NodeError } from './errors.js';
import type { StartSessionResult } from '@openchamber/sdk';
import type * as API from '../../../contracts/lib/nodes/guest-session.js';

const text = z.string();
const project = z.object({ directory: text, projectId: text.optional(),
  worktrees: z.array(z.object({ directory: text, branch: text.nullable() })) });
const catalog = z.object({ guests: z.array(z.unknown()) });
const folders = z.object({ projects: z.array(project) });
const installation = z.object({ id: text, storageId: text, enabled: z.boolean().optional(),
  capabilities: z.object({ requested: z.array(text), granted: z.array(text) }) });
const created = z.object({ sessionId: text.regex(/^[A-Za-z0-9_-]+$/), directory: text, promptDispatched: z.boolean(),
  worktree: z.object({ path: text, name: text, branch: text }).optional() });
const partial = z.object({ partialAction: z.literal('worktree-created'), directory: text });
type Project = z.output<typeof project>;
const choose = binding<(projects: Project[], path: string, key?: string) => Project | null>('spaces.remoteGuestProject');
const scope = binding<(guest: z.output<typeof installation> | undefined, storageId: string, prompt?: string) =>
  'NOT_GRANTED' | 'UNSUPPORTED' | null>('spaces.remoteGuestScope');
const denied = () => new NodeError('UNSUPPORTED', 'Chat access has not been allowed.');
export const startMachineGuestSession: typeof API.startMachineGuestSession = async (host, target, request) => {
  const { nodeId, guestId } = target;
  async function send(path: string, body?: string, timeoutMs = 20000) {
    const response = await host.request(nodeId, { path, timeoutMs, method: body ? 'POST' : 'GET',
      headers: body ? { accept: 'application/json', 'content-type': 'application/json' } : { accept: 'application/json' },
      body: body ? Buffer.from(body) : null });
    const raw = await readAnswerText(response.body, 2 * 1024 * 1024);
    return { status: response.status, data: z.json().parse(JSON.parse(raw)) };
  }
  const [list, roots] = await Promise.all([send('/api/guests'), send('/api/openchamber/node/projects')]);
  if (list.status !== 200 || roots.status !== 200) {
    throw new NodeError('node_unreachable', 'The machine did not return its extensions and projects.');
  }
  const guest = catalog.parse(list.data).guests.map(row => installation.safeParse(row).data).find(row => row?.id === guestId);
  const failure = scope(guest, target.storageId, request.text);
  if (failure === 'UNSUPPORTED') throw denied();
  if (!guest || failure) throw new NodeError('NOT_GRANTED', 'The machine has not allowed this extension to start the requested chat.');
  const selected = choose(folders.parse(roots.data).projects, target.directory, request.projectId);
  if (!selected) throw new NodeError('NO_DIRECTORY', 'Choose a project on this machine.');
  const tree = request.worktree;
  const use = tree && tree !== true && tree.kind === 'existing' ? tree : null;
  const existing = use && selected.worktrees.find(entry => entry.directory === use.directory);
  if (use && !existing) throw new NodeError('NOT_FOUND', 'The worktree does not belong to the selected project.');
  const custom = tree && tree !== true && tree.kind === 'new' ? tree : null;
  const slug = request.id.replace(/[^a-zA-Z0-9]+/g, '-').slice(0, 80).replace(/^-+|-+$/g, '').toLowerCase();
  const pull = request.kind === 'pull';
  const name = custom?.name ?? `${pull ? 'pr' : 'issue'}-${slug || 'guest'}-${randomUUID().slice(0, 8)}`;
  const title = request.title.trim() || request.id;
  const providerId = `node:${nodeId}:${guestId}`;
  const link = parseExtensionLinkOperation({
    operation: 'link', extension: { id: guestId, storageId: guest.storageId },
    entry: { id: `guest:${providerId}:${request.id}`, identifier: request.id, providerId, title, url: request.url,
      kind: 'guest', thread: request.kind ?? 'issue', author: request.author, data: request.data, linkedAt: Date.now(),
      head: pull ? request.branches?.head : undefined, base: pull ? request.branches?.base : undefined },
  });
  if (!link.success) throw new NodeError('HOST_REJECTED', 'The extension item cannot be linked.');
  const allowed = async () => {
    const decision = (await host.extensionChatPermissions(nodeId))[guestId];
    return decision?.allowed && decision.storageId === guest.storageId;
  };
  if (!await allowed()) throw denied();
  const answer = await send('/api/openchamber/sessions', JSON.stringify({
    directory: existing?.directory ?? (request.projectId || tree ? selected.directory : target.directory),
    title: `${request.id} ${title}`.trim(),
    worktree: tree === true || custom ? { name, branchName: name, startRef: custom?.baseBranch } : undefined,
  }), 250000);
  const failed = partial.safeParse(answer.data).data;
  if (failed) return { sessionId: null, sent: 'skipped', directory: failed.directory, failure: 'bootstrap-failed',
    worktree: { directory: failed.directory, name, branch: name, status: 'invalid' } };
  if (answer.status !== 200) throw new NodeError('HOST_REJECTED', 'The machine could not start the chat.');
  const { sessionId, directory, worktree } = created.parse(answer.data);
  const post = (action: string, body: string) => send(`/api/openchamber/sessions/${sessionId}/${action}`, body)
    .then(response => response.status === 200, () => false);
  const linked = Boolean(await allowed()) && await post('links', JSON.stringify({ ...link.data, directory }));
  const result: StartSessionResult = { sessionId, directory, sent: 'skipped', linked };
  if (request.text && linked && await allowed()) {
    result.sent = await post('send', JSON.stringify({ directory, prompt: request.text })) ? 'sent' : 'failed';
  }
  if (worktree) result.worktree = { directory: worktree.path, name: worktree.name, branch: worktree.branch, status: 'ready' };
  else if (existing) result.worktree = { directory: existing.directory, name: existing.directory.split('/').pop() || existing.directory,
    branch: existing.branch ?? '', status: 'ready' };
  return result;
};
