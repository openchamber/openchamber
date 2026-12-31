import { z } from 'zod';
import { binding } from '../../native.js';
import { parseAgentWorkTarget } from '../../work-target.js';
import { NODE_QUOTA_CAPABILITY } from '../node-self/status.js';
import { checkDispatchFlags } from '../openchamber-control/dispatch-flags.js';
import { asControlError, controlErrorFields, OpenChamberControlError } from '../openchamber-control/error.js';
import { positiveInteger } from '../openchamber-control/session-listing.js';
import { HOLDER_AGENT_ACTIONS, NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY, SCHEDULER_ACTIONS, TARGETED_AGENT_ACTIONS } from './agent-actions.js';
import { rejectAutomaticTarget } from './agent-target.js';
import { autoCandidates, passedOverText, refusesAgentsOf } from './auto.js';
import { agentsOff, MachineCallError, parseWorkTarget, RESULT_NOT_SCHEDULED, RESULT_PENDING_NOTE } from './delegation.js';
import { nodeKeyOf, parseNodeKey } from './paths.js';
import type { JsonObject } from '../../../contracts/lib/event-stream/contracts.js';
import type { SlotReservation } from '../../../contracts/lib/node-self/slots.js';
import type { ControlInput } from '../../../contracts/lib/openchamber-control/contracts.js';
import type { NodeRecord } from './registry.js';
import type * as API from '../../../contracts/lib/nodes/machine-work.js';

export const MACHINE_ACTIONS = new Set(['machines.list']);
const withTarget = new Set(['session.create', 'models.search', ...TARGETED_AGENT_ACTIONS]);
const byId = new Set(['session.send', 'session.fork', 'session.status', 'session.messages', 'session.archive', ...HOLDER_AGENT_ACTIONS]);
const statusTime = 5000;
const record = z.looseObject({
  id: z.string(), title: z.string().nullish(), directory: z.string().optional(), archived: z.number().optional(), updated: z.number().optional(),
  lead: z.boolean().optional(), inWork: z.boolean().optional(),
});
const createdAnswer = z.looseObject({ sessionId: z.string().min(1), promptDispatched: z.boolean().optional() });
const statusAnswer = z.object({ directory: z.string().optional(), sessionStatus: z.looseObject({ type: z.string() }), session: record.optional() });
const listing = z.looseObject({ sessions: z.array(record), directory: z.string().nullish() });
const located = z.object({ directory: z.string() });
const machineStatus = z.object({ serverId: z.string().min(1), capabilities: z.array(z.string()) });
const ownProjects = z.array(z.object({ id: z.string(), path: z.string() }));
const projectRows = z.array(z.object({ id: z.string(), label: z.string(), path: z.string() }));
const text = z.string().trim().min(1);
const pageCursor = z.tuple([z.string().nullable(), z.string().nullable()]);
type Deps = Parameters<typeof API.createMachineWork>[0];
type Work = ReturnType<typeof API.createMachineWork>;
type Route = Work['route'];
type Context = Parameters<Route>[2];
type Here<Answer> = (input?: ControlInput, chosenByAuto?: true) => Promise<Answer>;
type Child = ReturnType<Deps['delegations']['find']>;
const isListed = binding<(input: ControlInput, session: z.infer<typeof record> | undefined, status: { type: string }, refused: boolean) => boolean>('spaces.machineListed');
const fail = (message: string, status = 400, code?: string) => new OpenChamberControlError(message, status, code === undefined ? {} : { code });
const textOf = (value: ControlInput['model']) => text.safeParse(value).data ?? null;
const slotTaken = (error: Error) => controlErrorFields(error)?.code === 'no_free_slot';
const isGone = ({ statusCode, code }: MachineCallError) => statusCode === 404 && code === 'session_not_found';
function readCursor(cursor: string | null) {
  if (!cursor?.startsWith('mine:')) return [cursor, null] as const;
  try { return pageCursor.parse(JSON.parse(Buffer.from(cursor.slice(5), 'base64url').toString())); }
  catch { throw fail('Invalid session.list cursor'); }
}
const newest = (a: { updated?: number | undefined }, b: { updated?: number | undefined }) => (b.updated ?? 0) - (a.updated ?? 0);
function without(input: ControlInput, ...fields: (keyof ControlInput)[]) {
  const copy = { ...input };
  for (const field of fields) delete copy[field];
  return copy;
}
const noMachine = (why = '') => fail(
  `No machine can take this session now. ${why || 'No machine is registered and this computer is left out of auto machine selection'}`, 503, 'no_machine_free');
function keyed(node: string, answer: JsonObject): JsonObject {
  const directory = located.safeParse(answer).data?.directory;
  if (directory === undefined) return answer;
  try { return { ...answer, directory: nodeKeyOf(node, directory) }; } catch { return answer; }
}
const needsApproval = (action: string, input: ControlInput) => ['schedule.toggle', 'schedule.update'].includes(action) && input.disabled === false;
const cleanCapabilities = (names?: readonly string[]) =>
  names?.filter(name => name.length <= 64 && /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/.test(name)).slice(0, 32) ?? null;

export const createMachineWork: typeof API.createMachineWork = ({
  host, delegation, delegations, holderOf, isHubSession, autoSources, reserveLocalSlot, agentsOf = autoSources?.agentsOf, version = null, localName,
  blockedMessage, reread,
}) => {
  const readTarget = autoSources ? parseWorkTarget : parseAgentWorkTarget;
  function requireAllowed() { if (host.isBlocked()) throw fail(blockedMessage, 403, 'enterprise_mode'); }
  const capabilitiesOf = (id: string, node?: NodeRecord) => host.liveOf(id).status?.capabilities ?? node?.last?.capabilities;
  function requireTools(node: NodeRecord, action: string) {
    const known = capabilitiesOf(node.id, node);
    const needed = action === 'usage.read' ? [NODE_AGENT_TOOLS_CAPABILITY, NODE_QUOTA_CAPABILITY] : [NODE_AGENT_TOOLS_CAPABILITY];
    if (!needed.every(name => known?.includes(name))) throw fail(`Update OpenChamber on ${node.name} to use ${action} there`, 409, 'needs_update');
  }
  async function requireApproval({ id, name, serverId }: NodeRecord) {
    const answer = await delegation.callJson(id, { method: 'GET', path: '/api/openchamber/node/status', timeoutMs: 30000 });
    const status = machineStatus.safeParse(answer).data;
    if (status?.serverId === serverId && status.capabilities.includes(NODE_SCHEDULE_APPROVAL_CAPABILITY)) return;
    throw fail(`Update OpenChamber on ${name} to turn its scheduled tasks on from here, or turn this task on in Scheduled tasks on ${name}`, 409, 'needs_update');
  }
  async function listMachines({ contextDirectory }: Context) {
    requireAllowed();
    const identity = await delegation.callerIdentity(contextDirectory);
    const local = await autoSources?.local();
    const [nodes, hub] = await Promise.all([host.known(), agentsOf?.()]);
    const machines = nodes.filter(node => node.agents).map(({ id, name, auto, last }) => {
      const { reach, route, status, projects } = host.liveOf(id);
      const folders = identity ? projects?.filter(project => project.identity === identity) ?? [] : [];
      return {
        id, name, reach: reach === 'checking' ? 'unreachable' : reach, route,
        ...(refusesAgentsOf(status, hub) && { refusesAgents: 'Its owner turned off agents from this computer, so nothing you send there is accepted' }),
        ...(local ? { slots: status?.slots ?? null, auto } : { version: status?.version ?? (last?.platform ? last.version : null) }),
        capabilities: cleanCapabilities(status?.capabilities ?? (last?.platform ? last.capabilities : undefined)),
        hasProject: identity ? folders.length > 0 : null, directories: folders.map(folder => nodeKeyOf(id, folder.directory)),
      };
    });
    const here = local ? { slots: { total: local.total, free: local.free }, auto: local.included }
      : { reach: 'online', version, directories: contextDirectory ? [contextDirectory] : [] };
    return { thisComputer: { name: localName(), ...here }, machines };
  }

  async function createOn(node: NodeRecord, chosenBy: 'caller' | 'auto', input: ControlInput, context: Context) {
    if (checkDispatchFlags('session.create', input)) throw fail('A lead runs on this computer; create it without target');
    if (input.folder !== undefined) throw fail('Sidebar folders are kept on this computer; create a session on another machine without folder');
    if (input.wait === true) throw fail('wait is not available for a session on another machine');
    const { contextSessionId: parentSessionId, contextDirectory, bindWake } = context;
    const owned = input.ownWork === true;
    const answer = await delegation.start({ node, chosenBy, parentSessionId, input, contextDirectory, owned, requireSlot: chosenBy === 'auto', bindWake });
    reread(node.id);
    return answer;
  }
  async function createHere<Answer>(here: Here<Answer>, input: ControlInput, slot?: SlotReservation) {
    try {
      const answer = await here(without(input, 'target'), slot && true);
      const created = createdAnswer.safeParse(answer).data;
      if (created?.promptDispatched) slot?.bind(created.sessionId);
      else slot?.release();
      return created ? { ...created, target: { kind: 'local' } } : answer;
    } catch (error) {
      slot?.release();
      throw error;
    }
  }
  async function createAnywhere<Answer>(input: ControlInput, context: Context, here: Here<Answer>) {
    requireAllowed();
    if (!autoSources) throw noMachine();
    const identity = await delegation.callerIdentity(textOf(input.directory) ?? context.contextDirectory);
    const query = { identity, model: textOf(input.model), localName: localName(), caller: 'agent' as const };
    const { candidates, passed } = await autoCandidates({ ...autoSources, nodes: host.known, liveOf: host.liveOf }, query);
    function unlessTaken(error: Error) {
      if (!slotTaken(error)) throw error;
      return null;
    }
    for (const candidate of candidates) {
      if (candidate.kind === 'local') {
        const slot = await reserveLocalSlot?.().catch(unlessTaken);
        if (slot) return createHere(here, input, slot);
      } else {
        const answer = await createOn(candidate.node, 'auto', input, context).catch(unlessTaken);
        if (answer) return answer;
      }
      passed.push({ name: candidate.kind === 'local' ? localName() : candidate.node.name, reason: 'its last slot was taken meanwhile' });
    }
    throw noMachine(passedOverText(passed));
  }
  async function create<Answer>(input: ControlInput, context: Context, here: Here<Answer>) {
    const target = readTarget(input.target);
    if (!target) return here();
    if (target.kind === 'local') return createHere(here, input);
    if (target.kind === 'auto') return createAnywhere(input, context, here);
    requireAllowed();
    return createOn(await delegation.resolveNodeForAgents(target.node), 'caller', without(input, 'target'), context);
  }
  async function searchModels<Answer>(input: ControlInput, here: Here<Answer>) {
    const target = readTarget(input.target);
    if (!target) return here();
    if (target.kind === 'local') return here(without(input, 'target'));
    if (target.kind === 'auto') throw fail('models.search reads one catalog: target this computer or a machine, not auto');
    requireAllowed();
    const { id } = await delegation.resolveNodeForAgents(target.node);
    const folder = textOf(input.directory);
    const key = folder && parseNodeKey(folder);
    if (key && key.nodeId !== id) throw fail(`${folder} is a folder of another machine`);
    return delegation.control(id, 'models.search', { ...without(input, 'target', 'directory', 'projectId'), ...(key && { directory: key.path }) });
  }

  const ownedBy = (child: Child, { contextSessionId }: Context) => child && child.owned !== false && child.parentSessionId === contextSessionId ? child : null;
  async function archive(node: string, sessionId: string, owned: Child) {
    if (!owned) throw fail(`${sessionId} is not a session you created with ownWork; only those can be archived here`, 403);
    const answer = await delegation.control(node, 'session.archive', { sessionId });
    await delegations.close(node, sessionId);
    return answer;
  }
  async function readStatus(node: string, sessionId: string, input: ControlInput) {
    try {
      const { session: _, ...status } = keyed(node, await delegation.control(node, 'session.status', input, statusTime));
      return status;
    } catch (error) {
      if (!(error instanceof MachineCallError)) throw error;
      if (isGone(error)) await delegations.close(node, sessionId);
      if (error.transportFailure) return { sessionId, directory: null, sessionStatus: { type: 'unreachable' } };
      throw error;
    }
  }
  async function onMachine(node: string, action: string, sessionId: string, input: ControlInput, context: Context) {
    const owned = ownedBy(delegations.find(node, sessionId), context);
    if (action === 'session.stop') {
      if (!owned) throw fail('Only the owner can stop this session', 403);
      return delegation.control(node, action, { sessionId, remoteOwner: { sessionId: owned.parentSessionId } });
    }
    if (action === 'session.archive') return archive(node, sessionId, owned);
    const sends = action === 'session.send';
    const wantsResult = input.returnResult === true;
    if (wantsResult && !sends) throw fail('returnResult on another machine works with session.send to a session you created there with ownWork');
    const closed = sends && !owned ? ownedBy(delegations.findClosed(node, sessionId), context) : null;
    const child = owned ?? closed;
    if (wantsResult && !child) throw fail(`${sessionId} runs on another machine and was not created by you with ownWork, so its answer cannot come back here`);
    const forwarded = without(input, 'returnResult', 'ownWork', 'target', 'directory', 'projectId', 'teamRules');
    if (input.returnResult === false) forwarded.returnResult = false;
    if (action === 'session.status') return readStatus(node, sessionId, forwarded);
    const silent = child?.returnResult === false;
    if (sends && child && (wantsResult || !silent || input.teamRules !== undefined)) forwarded.remoteOwner = {
      sessionId: child.parentSessionId, teamRules: input.teamRules, returnResult: wantsResult ? undefined : false, rulesOnly: silent && !wantsResult ? true : undefined,
    };
    if (sends) context.bindWake?.(`${node}:${sessionId}`);
    const {
      remoteResultScheduled: planned, remoteOwnerConfirmed: confirmed, baselineIdleRecordId: _idle, baselineAssistantMessageId: _message, commandPosition: _position, ...sent
    } = keyed(node, await delegation.control(node, action, forwarded));
    const dispatched = sent.promptDispatched === true;
    if (closed && dispatched && (confirmed === true || planned !== undefined)) await delegations.reopen(node, sessionId);
    if (child && dispatched && planned === false) await delegations.deliveryFailed(node, sessionId, child.parentSessionId);
    if (!wantsResult && planned === undefined) return sent;
    if (!dispatched) return { ...sent, resultDelivery: RESULT_NOT_SCHEDULED };
    if (planned !== true) return { ...sent, resultDelivery: { status: 'not-scheduled', note: 'The prompt was dispatched, but its result could not be scheduled.' } };
    if (wantsResult && silent) await delegations.enableDelivery(node, sessionId);
    return { ...sent, resultDelivery: { status: 'pending', note: RESULT_PENDING_NOTE } };
  }

  async function askChild(id: string, sessionId: string, owner?: NodeRecord) {
    if (owner && !owner.agents) return agentsOff(owner);
    if (!capabilitiesOf(id, owner)?.includes(NODE_AGENT_TOOLS_CAPABILITY)) return null;
    try { return statusAnswer.safeParse(await delegation.control(id, 'session.status', { sessionId }, statusTime)).data ?? null; }
    catch (error) { return error instanceof MachineCallError ? error : null; }
  }
  async function describeChild(child: NonNullable<Child>, owner: NodeRecord | undefined, strict: boolean) {
    const { nodeId, sessionId } = child;
    const answer = await askChild(nodeId, sessionId, owner);
    const problem = answer instanceof MachineCallError ? answer : null;
    const live = answer && 'sessionStatus' in answer ? answer : null;
    const refused = problem?.statusCode === 403;
    if (refused && strict) throw problem;
    if (problem && isGone(problem)) {
      await delegations.close(nodeId, sessionId);
      return null;
    }
    const failed = refused ? { type: 'refused', reason: problem.message } : { type: problem?.transportFailure ? 'unreachable' : 'unknown' };
    const folder = live?.session?.directory ?? live?.directory;
    const row = {
      ...live?.session, id: sessionId, title: live?.session?.title ?? child.title ?? null, directory: folder ? nodeKeyOf(nodeId, folder) : undefined,
      machine: owner ? { id: owner.id, name: owner.name } : null, status: live?.sessionStatus ?? failed,
    };
    return { row, session: live?.session, refused };
  }
  async function readOwned(input: ControlInput, listed: z.infer<typeof listing>, owned: NonNullable<Child>[], strict: boolean) {
    const terms = (textOf(input.query) ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const nodes = new Map((await host.known()).map(entry => [entry.id, entry]));
    const children = await Promise.all(owned.map(child => describeChild(child, nodes.get(child.nodeId), strict)));
    return children.flatMap(child => {
      if (!child || !isListed(input, child.session, child.row.status, child.refused)) return [];
      const { title, directory } = child.row;
      const matches = terms.every(term => title?.toLowerCase().includes(term));
      return matches && (!listed.directory || listed.directory === directory) ? [child.row] : [];
    });
  }
  async function pageMine<Answer>(input: ControlInput, context: Context, here: Here<Answer>, node?: NodeRecord) {
    if (input.mine !== true || !context.contextSessionId || host.isBlocked()) return here();
    const limit = positiveInteger(input.limit, 10, 'limit') ?? 10;
    const [localAfter, remoteAfter] = readCursor(textOf(input.cursor));
    const local = node ? { sessions: [], directory: textOf(input.directory), archived: input.all === true ? 'included' : 'excluded', limit, cursor: null }
      : await here({ ...input, cursor: localAfter ?? undefined });
    const owned = delegations.ownedBy(context.contextSessionId).filter(child => !node || child.nodeId === node.id);
    const listed = listing.safeParse(local).data;
    if (!owned.length || !listed || !node && listed.directory) return local;
    const rows = (await readOwned(input, listed, owned, node !== undefined)).sort(newest);
    const start = remoteAfter ? rows.findIndex(row => row.id === remoteAfter) + 1 : 0;
    if (remoteAfter && !start) throw fail('Session cursor expired. Start again without cursor.');
    const merged = [...listed.sessions, ...rows.slice(start)].sort(newest);
    const sessions = merged.slice(0, limit);
    const remote = new Set(rows.map(row => row.id));
    const last = [sessions.findLast(row => !remote.has(row.id))?.id ?? localAfter, sessions.findLast(row => remote.has(row.id))?.id ?? remoteAfter];
    const more = merged.length > limit || Boolean(listed.cursor);
    return { ...listed, limit, sessions, cursor: more ? `mine:${Buffer.from(JSON.stringify(last)).toString('base64url')}` : null };
  }
  async function listMine<Answer>(input: ControlInput, context: Context, here: Here<Answer>, node?: NodeRecord) {
    if (!autoSources) return pageMine(input, context, here, node);
    const limit = node && positiveInteger(input.limit, null, 'limit');
    const local = node ? { sessions: [], directory: textOf(input.directory), archived: input.all === true ? 'included' : 'excluded', limit } : await here();
    if (input.mine !== true || !context.contextSessionId || host.isBlocked()) return local;
    const owned = delegations.ownedBy(context.contextSessionId).filter(child => !node || child.nodeId === node.id);
    const listed = listing.safeParse(local).data;
    if (!owned.length || !listed) return local;
    const most = positiveInteger(input.limit, null, 'limit') ?? Infinity;
    const sessions = [...listed.sessions, ...await readOwned(input, listed, owned, node !== undefined)].sort(newest);
    return { ...listed, sessions: sessions.slice(0, most) };
  }
  async function projectPath(node: string, projectId: string) {
    const { projects } = await delegation.control(node, 'projects.list', {});
    const found = ownProjects.parse(projects).find(project => project.id === projectId);
    if (!found) throw fail('Project not found on the selected machine', 404);
    return found.path;
  }
  async function findTask<Answer>(action: string, taskId: string, input: ControlInput, here: Here<Answer>) {
    try { return await here(); } catch (error) {
      if (controlErrorFields(error)?.code !== 'task_not_found') throw error;
      const nodes = (await host.known()).filter(node => node.agents);
      const found = await Promise.all(nodes.map(async node => {
        requireTools(node, action);
        try {
          const answer = await delegation.control(node.id, 'schedule.list', { taskId }, statusTime);
          const projectId = textOf(answer.projectId);
          if (answer.taskId === taskId && projectId) return [{ node, projectId }];
        } catch (cause) {
          if (controlErrorFields(cause)?.code === 'task_not_found') return [];
          throw cause;
        }
        throw fail(`Cannot locate tasks on ${node.name}`, 409);
      }));
      const [match, other] = found.flat();
      if (other) throw fail('Several machines have this taskId. Choose target.', 409);
      if (!match) throw error;
      if (needsApproval(action, input)) await requireApproval(match.node);
      return delegation.control(match.node.id, action, { ...input, projectId: match.projectId });
    }
  }
  async function targeted<Answer>(action: string, input: ControlInput, context: Context, here: Here<Answer>) {
    const target = readTarget(input.target);
    const taskId = autoSources || !SCHEDULER_ACTIONS.has(action) ? null : textOf(input.taskId);
    if (!target && taskId && !input.projectId && !input.directory && context.contextSessionId && !host.isBlocked()) return findTask(action, taskId, input, here);
    if (!target) return action === 'session.list' ? listMine(input, context, here) : here();
    const forwarded = without(input, 'target');
    if (target.kind === 'local') return here(forwarded);
    if (target.kind === 'auto') throw fail(`${action} needs one machine; target local or node`);
    requireAllowed();
    const node = await delegation.resolveNodeForAgents(target.node);
    requireTools(node, action);
    const { projectId } = input;
    if (input.directory != null || SCHEDULER_ACTIONS.has(action) && projectId == null && !taskId) {
      if (projectId != null) throw fail('Provide only one of projectId or directory');
      forwarded.directory = await delegation.folderOn(node, input, context.contextDirectory);
    }
    if (needsApproval(action, input)) await requireApproval(node);
    if (action === 'session.list' && input.mine === true) {
      if (!context.contextSessionId) throw fail('mine needs a calling session');
      if (projectId != null) forwarded.directory = await projectPath(node.id, String(projectId));
      const directory = textOf(forwarded.directory);
      return listMine({ ...forwarded, directory: directory ? nodeKeyOf(node.id, directory) : undefined }, context, here, node);
    }
    const plain = action === 'projects.list' || action === 'models.list';
    const answer = await delegation.control(node.id, action, action === 'usage.read' ? { providerId: input.providerId } : plain ? {} : forwarded);
    if (action === 'projects.list') return { projects: projectRows.parse(answer.projects).map(project => ({ ...project, path: nodeKeyOf(node.id, project.path) })) };
    if (action !== 'session.list') return keyed(node.id, answer);
    const sessions = listing.parse(answer).sessions.map(session => session.directory ? { ...session, directory: nodeKeyOf(node.id, session.directory) } : session);
    return { ...keyed(node.id, answer), sessions };
  }
  async function machineOf(sessionId: string) {
    const holder = await holderOf(sessionId);
    if (holder) return holder;
    const recorded = delegations.nodeOf(sessionId);
    return recorded && !await isHubSession(sessionId) ? recorded : null;
  }
  const route: Route = async (action, input, context, here) => {
    try {
      if (!autoSources) rejectAutomaticTarget(input.target);
      if (input.target != null && !withTarget.has(action)) throw fail(`${action} does not take target`);
      if (action === 'machines.list') return await listMachines(context);
      if (action === 'session.create') return await create(input, context, here);
      if (action === 'models.search') return await searchModels(input, here);
      if (TARGETED_AGENT_ACTIONS.has(action)) return await targeted(action, input, context, here);
      const known = byId.has(action) || !autoSources && action === 'session.stop';
      const sessionId = known ? textOf(input.sessionId) : null;
      const machine = sessionId && await machineOf(sessionId);
      if (!machine) return await here();
      requireAllowed();
      const node = await delegation.resolveNodeForAgents(machine);
      if (HOLDER_AGENT_ACTIONS.has(action)) requireTools(node, action);
      return await onMachine(machine, action, sessionId, { ...input, sessionId }, context);
    } catch (error) { throw asControlError(error, `Failed to execute ${action}`); }
  };
  const ownerOf: Work['ownerOf'] = async session => {
    const node = await machineOf(session);
    if (!node) return undefined;
    const child = delegations.find(node, session) ?? delegations.findClosed(node, session);
    return child && child.owned !== false ? child.parentSessionId : null;
  };
  async function loadTeam() {
    await delegations.load();
    const failed = delegations.team().filter(child => child.deliveryProblemAt !== undefined && !child.closedAt);
    if (!failed.length || host.isBlocked()) return;
    const reachable = new Set((await host.known()).flatMap(({ id, agents }) => agents && host.liveOf(id).reach === 'online' ? [id] : []));
    await Promise.all(failed.map(async child => {
      const { nodeId, sessionId, parentSessionId } = child;
      if (!reachable.has(nodeId)) return;
      const answer = await delegation.control(nodeId, 'session.status', { sessionId, remoteOwner: { sessionId: parentSessionId } }, statusTime).catch(() => null);
      if (answer?.registered === true) await delegations.deliveryRestored(child);
    }));
  }
  return { route, ownerOf, loadTeam };
};
