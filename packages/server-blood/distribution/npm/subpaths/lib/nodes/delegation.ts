import { z } from 'zod';
import type * as API from '../../../contracts/lib/nodes/delegation.js';
import { binding } from '../../native.js';
import { isJsonObject } from '../event-stream/guards.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { HOLDER_AGENT_ACTIONS, NODE_AGENT_ROUTE, TARGETED_AGENT_ACTIONS } from './agent-actions.js';
import { failureCode, isRouteRefusal } from './errors.js';
import { nodeKeyOf, parseNodeKey } from './paths.js';
import { parseJsonOrNull, readAnswerText } from './transport.js';
export type { Delegation, ResolvedTarget, WorkTarget } from '../../../contracts/lib/nodes/delegation.js';
export { parseWorkTarget } from '../../work-target.js';

type Delegation = API.Delegation;
type Start = Parameters<Delegation['start']>[0];
const admission = binding<(options: Start, prompt: boolean) => {
  deliver: boolean; error?: string; owner?: { sessionId: string; authority?: string; teamRules?: string;
    chosenByAuto?: true; ownWork?: false; returnResult?: false };
}>('spaces.remoteStart');
const text = z.string().optional().catch(undefined);
const flag = z.boolean().optional().catch(undefined);
const name = z.string().trim().min(1);
const forward = z.object({
  prompt: text, title: text, model: text, agent: text, variant: text, worktree: text, branch: text, startRef: text, existingBranch: text,
  setUpstream: flag, goal: flag, pullRequest: z.number().int().positive().optional().catch(undefined),
  goalTokenBudget: z.number().optional().catch(undefined),
});
const failure = z.object({ error: z.string(), code: z.string().optional() });
const created = z.looseObject({ sessionId: z.string().min(1), directory: z.string().min(1), promptDispatched: z.boolean().optional() });
const projects = z.object({ projects: z.array(z.object({
  directory: z.string(), name: z.string(), identity: z.string().nullable(), defaultBranch: z.string().nullable(),
  worktrees: z.array(z.object({ directory: z.string(), branch: z.string().nullable() })),
})) });
export const RESULT_PENDING_NOTE = 'The session runs on that machine in the background. Its answer will be delivered to you automatically as a message when its turn ends, and you will continue from there; every later answer of it comes the same way until it is archived. Do not poll, sleep, or call session.messages to wait for it; carry on with other work or end your turn.';
export const RESULT_NOT_SCHEDULED = {
  status: 'not-scheduled', note: 'The machine did not dispatch the prompt, so no answer is scheduled for this request.',
} as const;
export class MachineCallError extends OpenChamberControlError {
  constructor(message: string, status: number, code: string | null, readonly transportFailure = false) {
    super(message, status, code ? { code } : {});
  }
}
export const agentsOff: typeof API.agentsOff = node => new MachineCallError(
  `Agents are turned off for ${node.name}. The person can turn them on in Settings > Machines.`, 403, 'agents_off');
const invalid = (message: string) => new OpenChamberControlError(message, 400);
export const createDelegation: typeof API.createDelegation = ({ host, delegations, readIdentity, holderOf, isHubSession, drain }) => {
  const callJson: Delegation['callJson'] = async (id, { method, path, body, timeoutMs }) => {
    host.want(id);
    let status: number;
    let payload: ReturnType<typeof parseJsonOrNull>;
    try {
      const answer = await host.request(id, {
        method, path, timeoutMs, headers: { accept: 'application/json', ...(body && { 'content-type': 'application/json' }) },
        body: body ? Buffer.from(JSON.stringify(body)) : null,
      });
      status = answer.status;
      payload = parseJsonOrNull(await readAnswerText(answer.body));
    } catch (error) {
      const reason = failureCode(error);
      const code = isRouteRefusal(reason) || reason === 'node_answer_too_large' ? reason : 'node_unreachable';
      throw new MachineCallError(error instanceof Error ? error.message : 'The machine cannot be reached right now',
        503, code, code === 'node_unreachable');
    }
    if (status >= 200 && status < 300) return payload;
    const details = failure.safeParse(payload).data;
    throw new MachineCallError(details?.error ?? `The machine answered with ${status}`, status >= 500 ? 503 : status, details?.code ?? null);
  };
  const control: Delegation['control'] = async (id, action, input, timeoutMs = 120000) => {
    const targeted = TARGETED_AGENT_ACTIONS.has(action) || HOLDER_AGENT_ACTIONS.has(action);
    const answer = await callJson(id, { method: 'POST', path: targeted ? NODE_AGENT_ROUTE : '/api/openchamber/control',
      timeoutMs, body: { action, input } });
    if (!isJsonObject(answer)) throw new MachineCallError('The machine answered in a shape this hub does not read', 502, null);
    return answer;
  };
  const resolveNodeForAgents: Delegation['resolveNodeForAgents'] = async reference => {
    const nodes = await host.known();
    const id = nodes.find(node => node.id === reference);
    const matches = id ? [id] : nodes.filter(node => node.name.toLowerCase() === reference.trim().toLowerCase());
    if (matches.length > 1) throw invalid(`Several machines are called ${reference}; name one by its id from machines.list`);
    const node = matches[0];
    if (!node) {
      const names = nodes.filter(item => item.agents).map(item => item.name).join(', ');
      throw invalid(`There is no machine called ${reference}. Machines: ${names || 'none'}`);
    }
    if (!node.agents) throw agentsOff(node);
    return node;
  };
  const projectsOf: Delegation['projectsOf'] = async id => host.liveOf(id).projects ??
    projects.safeParse(await callJson(id, { method: 'GET', path: '/api/openchamber/node/projects', timeoutMs: 15000 })).data?.projects ?? [];
  const callerIdentity: Delegation['callerIdentity'] = async path => path ? readIdentity(path).catch(() => null) : null;
  const matchingFolders: Delegation['matchingFolders'] = (list, identity) => list.filter(entry => entry.identity === identity);
  const folderOn: Delegation['folderOn'] = async (node, input, directory) => {
    const named = name.safeParse(input.directory).data;
    const key = named && parseNodeKey(named);
    if (key) {
      if (key.nodeId !== node.id) throw invalid(`${named} is a folder of another machine`);
      return key.path;
    }
    if (input.projectId !== undefined) throw invalid('On another machine, name the folder with directory (a key from machines.list) or leave it out to use the project of this session');
    const origin = await callerIdentity(named ?? directory);
    if (!origin) throw invalid('This project has no git origin, so no machine can be matched to it; name the folder on the machine with directory (a key from machines.list)');
    const folders = matchingFolders(await projectsOf(node.id), origin);
    if (!folders[0]) throw invalid(`${node.name} doesn't have this project yet. Use the project menu → Use on a machine…`);
    if (folders.length === 1) return folders[0].directory;
    const keys = folders.map(item => nodeKeyOf(node.id, item.directory)).join(', ');
    throw invalid(`${node.name} has this project in several folders: ${keys}. Pass one as directory`);
  };
  const start: Delegation['start'] = async options => {
    const { node, input, owned, parentSessionId, contextDirectory, chosenBy = 'caller' } = options;
    const { error, deliver, owner } = admission(options, name.safeParse(input.prompt).success);
    if (error) throw invalid(error);
    const directory = await folderOn(node, input, contextDirectory);
    const fields = forward.parse(input);
    await delegations.load();
    const response = await control(node.id, 'session.create', {
      ...fields, directory, ...(options.requireSlot && { requireSlot: true }), ...(owner && { remoteOwner: owner }),
    });
    const item = created.safeParse(response).data;
    if (!item) throw new OpenChamberControlError(`${node.name} answered the new session in a shape this hub does not read`, 502);
    const { sessionId, directory: workDirectory } = item;
    const target = { kind: 'node', nodeId: node.id, name: node.name, chosenBy } as const;
    const answer = { ...item, directory: nodeKeyOf(node.id, workDirectory), workDirectory, target };
    const partial = { partial: true, partialAction: 'session-created', sessionId, directory: answer.directory };
    if (await isHubSession(sessionId) || (holderOf(sessionId) ?? node.id) !== node.id || delegations.nodeOf(sessionId) !== null) {
      throw new OpenChamberControlError(`${node.name} answered the new session with the id of a session this hub already knows, so the hub recorded nothing for it; work may be running on ${node.name}`, 502, partial);
    }
    if (!owner || !parentSessionId) return answer;
    const scheduled = deliver && item.promptDispatched === true;
    if (!owned && !scheduled) return { ...answer, resultDelivery: RESULT_NOT_SCHEDULED };
    try {
      if (scheduled) options.bindWake?.(`${node.id}:${sessionId}`);
      await delegations.add({ sessionId, nodeId: node.id, parentSessionId, recipient: { kind: 'session', sessionId: parentSessionId },
        ...(!owned && { owned: false }), ...(!scheduled && { returnResult: false }), ...(fields.title && { title: fields.title }) });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      throw new OpenChamberControlError(`The session started on ${node.name}, but this hub could not record it, so it will not nest under you: ${detail}`, 500, partial);
    }
    drain(node.id);
    if (!deliver) return answer;
    const note = owned ? RESULT_PENDING_NOTE : 'The result of this turn will be delivered automatically when it ends.';
    return { ...answer, resultDelivery: scheduled ? { status: 'pending', note } : RESULT_NOT_SCHEDULED };
  };
  return { callJson, control, resolveNodeForAgents, projectsOf, callerIdentity, matchingFolders, folderOn, start };
};
