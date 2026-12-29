import { z } from 'zod';

import type { JsonObject } from '../event-stream/contracts.js';
import { isJsonObject } from '../event-stream/guards.js';
import { isString } from '../shared/guards.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { Delegations } from './delegations.js';
import { failureCode, isRouteRefusal } from './errors.js';
import { NODE_AGENT_ROUTE, TARGETED_AGENT_ACTIONS, HOLDER_AGENT_ACTIONS } from './agent-actions.js';
import type { NodeLiveStatus, NodeProjectEntry, NodeReach } from './host.js';
import { nodeKeyOf, parseNodeKey } from './paths.js';
import type { NodeRecord, NodeRoute } from './registry.js';
import { parseJsonOrNull, readAnswerText, type StreamAnswer, type StreamRequest } from './transport.js';

export type WorkTarget = { kind: 'local' } | { kind: 'node'; node: string } | { kind: 'auto' };
export type ResolvedTarget = { kind: 'local' } | { kind: 'node'; nodeId: string; name: string; chosenBy: 'caller' | 'auto' };

const targetSchema = z.object({ kind: z.string() }).passthrough();
const nodeTargetSchema = z.object({ kind: z.literal('node'), node: z.string().trim().min(1) });

export const parseWorkTarget = (value: ControlInput['target']): WorkTarget | null => {
  if (value === undefined || value === null) return null;
  const parsed = targetSchema.safeParse(value);
  if (!parsed.success) throw new OpenChamberControlError('target is an object: { kind: "local" }, { kind: "node", node: "<machine id or name>" } or { kind: "auto" }', 400);
  if (parsed.data.kind === 'local' || parsed.data.kind === 'auto') return { kind: parsed.data.kind };
  if (parsed.data.kind === 'node') {
    const node = nodeTargetSchema.safeParse(value);
    if (!node.success) throw new OpenChamberControlError('target { kind: "node" } names the machine: { kind: "node", node: "<machine id or name>" }; machines.list lists them', 400);
    return node.data;
  }
  throw new OpenChamberControlError(`target.kind ${JSON.stringify(parsed.data.kind)} is unknown: use local, node or auto`, 400);
};

const CONTROL_TIMEOUT_MS = 120_000;
const MAX_CONTROL_ANSWER_BYTES = 8 * 1024 * 1024;
const PROJECTS_TIMEOUT_MS = 15_000;

const failureSchema = z.object({ error: z.string(), code: z.string().optional() }).passthrough();
const projectsSchema = z.object({ projects: z.array(z.object({ directory: z.string(), name: z.string(), identity: z.string().nullable(), defaultBranch: z.string().nullable(), worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })) })) });
const createdSchema = z.object({ sessionId: z.string().min(1), directory: z.string().min(1), promptDispatched: z.boolean().optional() }).passthrough();

const text = z.string().optional().catch(undefined);
const forwardedCreateSchema = z.object({
  prompt: text, title: text, model: text, agent: text, variant: text, worktree: text, branch: text, startRef: text, existingBranch: text,
  setUpstream: z.boolean().optional().catch(undefined),
  pullRequest: z.number().int().positive().optional().catch(undefined),
  goal: z.boolean().optional().catch(undefined),
  goalTokenBudget: z.number().optional().catch(undefined),
});

type MachineCreateInput = z.infer<typeof forwardedCreateSchema> & { directory: string; requireSlot?: true; remoteOwner?: { sessionId: string; ownWork?: false; returnResult?: false; chosenByAuto?: true; authority?: string; teamRules?: string } };

export const RESULT_PENDING_NOTE = 'The session runs on that machine in the background. Its answer will be delivered to you automatically as a message when its turn ends, and you will continue from there; every later answer of it comes the same way until it is archived. Do not poll, sleep, or call session.messages to wait for it; carry on with other work or end your turn.';
export const RESULT_NOT_SCHEDULED = { status: 'not-scheduled', note: 'The machine did not dispatch the prompt, so no answer is scheduled for this request.' } as const;

interface DelegationHost {
  known(): Promise<NodeRecord[]>;
  liveOf(nodeId: string): { reach: NodeReach; route: NodeRoute['kind'] | null; status: NodeLiveStatus | null; projects: NodeProjectEntry[] | null };
  request(nodeId: string, request: StreamRequest): Promise<StreamAnswer>;
  want(nodeId: string): void;
}

export class MachineCallError extends OpenChamberControlError {
  readonly transportFailure: boolean;

  constructor(message: string, statusCode: number, code: string | null, transportFailure = false) {
    super(message, statusCode, code ? { code } : {});
    this.transportFailure = transportFailure;
  }
}

export const agentsOff = (node: Pick<NodeRecord, 'name'>) => new MachineCallError(
  `Agents are turned off for ${node.name}. The person can turn them on in Settings > Machines.`, 403, 'agents_off',
);

export function createDelegation({ host, delegations, readIdentity, holderOf, isHubSession, drain }: {
  host: DelegationHost;
  delegations: Delegations;
  readIdentity: (directory: string) => Promise<string | null>;
  holderOf: (sessionId: string) => string | null;
  isHubSession: (sessionId: string) => Promise<boolean>;
  drain: (nodeId: string) => void;
}) {
  const callJson = async (nodeId: string, request: { method: string; path: string; body?: object; timeoutMs: number }) => {
    host.want(nodeId);
    let answer: StreamAnswer;
    let text: string;
    try {
      answer = await host.request(nodeId, {
        method: request.method,
        path: request.path,
        headers: request.body ? { accept: 'application/json', 'content-type': 'application/json' } : { accept: 'application/json' },
        body: request.body ? Buffer.from(JSON.stringify(request.body), 'utf8') : null,
        timeoutMs: request.timeoutMs,
      });
      text = await readAnswerText(answer.body, MAX_CONTROL_ANSWER_BYTES);
    } catch (error) {
      const failure = failureCode(error);
      const code = isRouteRefusal(failure) || failure === 'node_answer_too_large' ? failure : 'node_unreachable';
      throw new MachineCallError(error instanceof Error ? error.message : 'The machine cannot be reached right now', 503, code, code === 'node_unreachable');
    }
    const payload = parseJsonOrNull(text);
    if (answer.status >= 200 && answer.status < 300) return payload;
    const failure = failureSchema.safeParse(payload);
    throw new MachineCallError(failure.success ? failure.data.error : `The machine answered with ${answer.status}`, answer.status === 401 || answer.status === 403 ? answer.status : answer.status >= 500 ? 503 : answer.status, failure.success ? failure.data.code ?? null : null);
  };

  const control = async (nodeId: string, action: string, input: ControlInput | MachineCreateInput, timeoutMs = CONTROL_TIMEOUT_MS): Promise<JsonObject> => {
    const path = TARGETED_AGENT_ACTIONS.has(action) || HOLDER_AGENT_ACTIONS.has(action) ? NODE_AGENT_ROUTE : '/api/openchamber/control';
    const answer = await callJson(nodeId, { method: 'POST', path, body: { action, input }, timeoutMs });
    if (answer === null || !isJsonObject(answer)) throw new MachineCallError('The machine answered in a shape this hub does not read', 502, null);
    return answer;
  };

  const resolveNodeForAgents = async (reference: string) => {
    const nodes = await host.known();
    const wanted = reference.trim().toLowerCase();
    const match = nodes.find((node) => node.id === reference) ?? nodes.filter((node) => node.name.toLowerCase() === wanted);
    const found = Array.isArray(match) ? (match.length === 1 ? match[0] : null) : match;
    if (found && !found.agents) throw agentsOff(found);
    if (found) return found;
    const names = nodes.filter((node) => node.agents).map((node) => node.name).join(', ') || 'none';
    throw new OpenChamberControlError(Array.isArray(match) && match.length > 1
      ? `Several machines are called ${reference}; name one by its id from machines.list`
      : `There is no machine called ${reference}. Machines: ${names}`, 400);
  };

  const projectsOf = async (nodeId: string) => {
    const live = host.liveOf(nodeId).projects;
    if (live) return live;
    const parsed = projectsSchema.safeParse(await callJson(nodeId, { method: 'GET', path: '/api/openchamber/node/projects', timeoutMs: PROJECTS_TIMEOUT_MS }));
    return parsed.success ? parsed.data.projects : [];
  };

  const callerIdentity = async (directory: string | null) => (directory ? readIdentity(directory).catch(() => null) : null);

  const matchingFolders = (projects: readonly NodeProjectEntry[], identity: string) => projects.filter((project) => project.identity === identity);

  const folderOn = async (node: NodeRecord, input: ControlInput, contextDirectory: string | null) => {
    const named = z.string().trim().min(1).safeParse(input.directory).data ?? null;
    const key = named ? parseNodeKey(named) : null;
    if (key) {
      if (key.nodeId !== node.id) throw new OpenChamberControlError(`${named} is a folder of another machine`, 400);
      return key.path;
    }
    if (input.projectId !== undefined) throw new OpenChamberControlError('On another machine, name the folder with directory (a key from machines.list) or leave it out to use the project of this session', 400);
    const identity = await callerIdentity(named ?? contextDirectory);
    if (!identity) throw new OpenChamberControlError('This project has no git origin, so no machine can be matched to it; name the folder on the machine with directory (a key from machines.list)', 400);
    const folders = matchingFolders(await projectsOf(node.id), identity);
    const [only] = folders;
    if (folders.length === 1 && only) return only.directory;
    if (folders.length > 1) {
      throw new OpenChamberControlError(`${node.name} has this project in several folders: ${folders.map((folder) => nodeKeyOf(node.id, folder.directory)).join(', ')}. Pass one as directory`, 400);
    }
    throw new OpenChamberControlError(`${node.name} doesn't have this project yet. Use the project menu → Use on a machine…`, 400);
  };

  const isKnownSession = async (nodeId: string, sessionId: string) => {
    if (await isHubSession(sessionId)) return true;
    return (holderOf(sessionId) ?? nodeId) !== nodeId || delegations.nodeOf(sessionId) !== null;
  };

  const start = async ({ node, chosenBy, parentSessionId, input, contextDirectory, owned, requireSlot, bindWake }: {
    bindWake?: ((item: string) => void) | undefined;
    node: NodeRecord;
    chosenBy: 'caller' | 'auto';
    parentSessionId: string | null;
    input: ControlInput;
    contextDirectory: string | null;
    owned: boolean;
    requireSlot: boolean;
  }) => {
    const hasPrompt = z.string().trim().min(1).safeParse(input.prompt).success;
    const returnResult = input.returnResult === true || (owned && input.returnResult === undefined && hasPrompt);
    if ((owned || returnResult) && !parentSessionId) throw new OpenChamberControlError('ownWork and returnResult on another machine need a calling session', 400);
    if (returnResult && !hasPrompt) throw new OpenChamberControlError('returnResult on another machine requires prompt', 400);
    const directory = await folderOn(node, input, contextDirectory);
    const forwarded: MachineCreateInput = { ...forwardedCreateSchema.parse(input), directory };
    if (requireSlot) forwarded.requireSlot = true;
    if ((owned || returnResult) && parentSessionId) {
      forwarded.remoteOwner = { sessionId: parentSessionId };
      if (owned && isString(input.authority)) forwarded.remoteOwner.authority = input.authority;
      if (owned && input.teamRules) forwarded.remoteOwner.teamRules = input.teamRules;
      if (!owned) forwarded.remoteOwner.ownWork = false;
      if (!returnResult) forwarded.remoteOwner.returnResult = false;
      if (chosenBy === 'auto') forwarded.remoteOwner.chosenByAuto = true;
    }
    await delegations.load();
    const created = createdSchema.safeParse(await control(node.id, 'session.create', forwarded));
    if (!created.success) throw new OpenChamberControlError(`${node.name} answered the new session in a shape this hub does not read`, 502);
    const target: ResolvedTarget = { kind: 'node', nodeId: node.id, name: node.name, chosenBy };
    const answer = { ...created.data, directory: nodeKeyOf(node.id, created.data.directory), workDirectory: created.data.directory, target };
    const started = { partial: true, partialAction: 'session-created', sessionId: created.data.sessionId, directory: answer.directory };
    if (await isKnownSession(node.id, created.data.sessionId)) {
      throw new OpenChamberControlError(`${node.name} answered the new session with the id of a session this hub already knows, so the hub recorded nothing for it; work may be running on ${node.name}`, 502, started);
    }
    if ((!owned && !returnResult) || !parentSessionId) return answer;
    const scheduled = returnResult && created.data.promptDispatched === true;
    if (!owned && !scheduled) return { ...answer, resultDelivery: RESULT_NOT_SCHEDULED };
    const record: Parameters<typeof delegations.add>[0] = { sessionId: created.data.sessionId, nodeId: node.id, parentSessionId, recipient: { kind: 'session', sessionId: parentSessionId } };
    if (!owned) record.owned = false;
    if (!scheduled) record.returnResult = false;
    if (forwarded.title) record.title = forwarded.title;
    try {
      if (scheduled) bindWake?.(`${node.id}:${created.data.sessionId}`);
      await delegations.add(record);
    } catch (error) {
      throw new OpenChamberControlError(`The session started on ${node.name}, but this hub could not record it, so it will not nest under you: ${error instanceof Error ? error.message : String(error)}`, 500, started);
    }
    drain(node.id);
    if (!returnResult) return answer;
    if (!scheduled) return { ...answer, resultDelivery: RESULT_NOT_SCHEDULED };
    return { ...answer, resultDelivery: { status: 'pending', note: owned ? RESULT_PENDING_NOTE : 'The result of this turn will be delivered automatically when it ends.' } };
  };

  return { control, callJson, resolveNodeForAgents, projectsOf, callerIdentity, matchingFolders, folderOn, start };
}

export type Delegation = ReturnType<typeof createDelegation>;
