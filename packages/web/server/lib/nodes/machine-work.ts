import { z } from 'zod';

import { OpenChamberControlError, asControlError, controlErrorFields } from '../openchamber-control/error.js';
import { checkDispatchFlags } from '../openchamber-control/dispatch-flags.js';
import { positiveInteger } from '../openchamber-control/session-listing.js';
import type { ControlInput } from '../openchamber-control/contracts.js';
import type { MachineAnswer } from '../openchamber-control/remote-children.js';
import type { JsonObject } from '../event-stream/contracts.js';
import type { SlotReservation } from '../node-self/slots.js';
import { autoCandidates, passedOverText, refusesAgentsOf } from './auto.js';
import type { AutoLive, AutoSources } from './auto.js';
import { MachineCallError, RESULT_NOT_SCHEDULED, agentsOff, RESULT_PENDING_NOTE, parseWorkTarget } from './delegation.js';
import type { Delegation, ResolvedTarget } from './delegation.js';
import type { Delegations } from './delegations.js';
import { NODE_SESSION_READ_TIMEOUT_MS } from './host.js';
import { nodeKeyOf, parseNodeKey } from './paths.js';
import type { NodeRecord } from './registry.js';
import { HOLDER_AGENT_ACTIONS, TARGETED_AGENT_ACTIONS, SCHEDULER_ACTIONS, NODE_AGENT_TOOLS_CAPABILITY, NODE_SCHEDULE_APPROVAL_CAPABILITY } from './agent-actions.js';
import { NODE_QUOTA_CAPABILITY } from '../node-self/status.js';

export const MACHINE_ACTIONS = new Set(['machines.list']);
const TARGETED_ACTIONS = new Set(['session.create', 'models.search', ...TARGETED_AGENT_ACTIONS]);
const BY_ID_ACTIONS = new Set(['session.send', 'session.fork', 'session.status', 'session.messages', 'session.archive', 'session.stop', ...HOLDER_AGENT_ACTIONS]);
const STATUS_TIMEOUT_MS = 5_000;

const createdSchema = z.object({ sessionId: z.string().min(1), promptDispatched: z.boolean().optional() }).passthrough();
const listedRecordSchema = z.object({
  id: z.string(),
  title: z.string().nullable().optional(),
  directory: z.string().optional(),
  archived: z.number().optional(),
  updated: z.number().optional(),
  lead: z.boolean().optional(),
  inWork: z.boolean().optional(),
}).passthrough();
const statusSchema = z.object({
  directory: z.string().optional(),
  sessionStatus: z.object({ type: z.string() }).passthrough(),
  session: listedRecordSchema.optional(),
});
const listSchema = z.object({ sessions: z.array(listedRecordSchema), directory: z.string().nullable().optional() }).passthrough();
const mineCursor = z.tuple([z.string().nullable(), z.string().nullable()]);
function readMineCursor(cursor: string | null): [string | null, string | null] {
  if (!cursor?.startsWith('mine:')) return [cursor, null];
  try { return mineCursor.parse(JSON.parse(Buffer.from(cursor.slice(5), 'base64url').toString())); }
  catch { throw new OpenChamberControlError('Invalid session.list cursor', 400); }
}
const directoryFieldSchema = z.object({ directory: z.string() }).passthrough();
const machineStatusSchema = z.object({ serverId: z.string().min(1), capabilities: z.array(z.string()) });

interface MachineWorkContext {
  bindWake?: ((item: string) => void) | undefined;
  contextSessionId: string | null;
  contextDirectory: string | null;
}

interface MachineWorkDependencies {
  host: {
    known(): Promise<NodeRecord[]>;
    liveOf(nodeId: string): AutoLive;
    isBlocked(): boolean;
  };
  delegation: Delegation;
  delegations: Delegations;
  holderOf: (sessionId: string) => string | null | Promise<string | null>;
  isHubSession: (sessionId: string) => Promise<boolean>;
  autoSources: Omit<AutoSources, 'nodes' | 'liveOf'>;
  reserveLocalSlot: () => Promise<SlotReservation>;
  localName: () => string;
  blockedMessage: string;
  reread: (nodeId: string) => void;
}

type Here<Answer> = (input?: ControlInput, chosenByAuto?: true) => Promise<Answer>;

const withoutFields = (input: ControlInput, fields: readonly (keyof ControlInput)[]) => {
  const copy: ControlInput = { ...input };
  for (const field of fields) delete copy[field];
  return copy;
};

const asKeyed = (nodeId: string, answer: JsonObject): JsonObject => {
  const parsed = directoryFieldSchema.safeParse(answer);
  if (!parsed.success) return answer;
  try {
    return { ...answer, directory: nodeKeyOf(nodeId, parsed.data.directory) };
  } catch {
    return answer;
  }
};

const textOf = (value: ControlInput['model']) => z.string().trim().min(1).safeParse(value).data ?? null;

const CAPABILITY_ID = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)+$/;
const MAX_CAPABILITIES = 32;
const lastReportedStatus = (node: NodeRecord) => (node.last?.platform ? node.last : null);
const sanitizedCapabilities = (reported: readonly string[] | undefined) => {
  if (!reported) return null;
  return reported.filter((name) => name.length <= 64 && CAPABILITY_ID.test(name)).slice(0, MAX_CAPABILITIES);
};

const missingSession = (error: MachineCallError) => error.statusCode === 404 && error.code === 'session_not_found';

export function createMachineWork(dependencies: MachineWorkDependencies) {
  const { host, delegation, delegations, holderOf, isHubSession } = dependencies;

  const refuseWhenBlocked = () => {
    if (host.isBlocked()) throw new OpenChamberControlError(dependencies.blockedMessage, 403, { code: 'enterprise_mode' });
  };

  const requireAgentTools = (node: NodeRecord, action: string) => {
    const capabilities = host.liveOf(node.id).status?.capabilities ?? node.last?.capabilities;
    if (!capabilities?.includes(NODE_AGENT_TOOLS_CAPABILITY) || (action === 'usage.read' && !capabilities.includes(NODE_QUOTA_CAPABILITY))) {
      throw new OpenChamberControlError(`Update OpenChamber on ${node.name} to use ${action} there`, 409, { code: 'needs_update' });
    }
  };

  const requireScheduleApproval = async (node: NodeRecord) => {
    const status = machineStatusSchema.safeParse(await delegation.callJson(node.id, { method: 'GET', path: '/api/openchamber/node/status', timeoutMs: NODE_SESSION_READ_TIMEOUT_MS })).data;
    if (status?.serverId === node.serverId && status.capabilities.includes(NODE_SCHEDULE_APPROVAL_CAPABILITY)) return;
    throw new OpenChamberControlError(`Update OpenChamber on ${node.name} to turn its scheduled tasks on from here, or turn this task on in Scheduled tasks on ${node.name}`, 409, { code: 'needs_update' });
  };

  const machinesList = async ({ contextDirectory }: MachineWorkContext) => {
    refuseWhenBlocked();
    const identity = await delegation.callerIdentity(contextDirectory);
    const local = await dependencies.autoSources.local();
    const [nodes, hub] = await Promise.all([host.known(), dependencies.autoSources.agentsOf?.()]);
    return {
      thisComputer: { name: dependencies.localName(), slots: { total: local.total, free: local.free }, auto: local.included },
      machines: nodes.filter((node) => node.agents).map((node) => {
        const live = host.liveOf(node.id);
        const folders = identity ? (live.projects ?? []).filter((project) => project.identity === identity) : [];
        return {
          id: node.id,
          name: node.name,
          reach: live.reach === 'checking' ? 'unreachable' : live.reach,
          route: live.route,
          ...(refusesAgentsOf(live.status, hub) && { refusesAgents: "Its owner turned off agents from this computer, so nothing you send there is accepted" }),
          slots: live.status?.slots ?? null,
          capabilities: sanitizedCapabilities(live.status?.capabilities ?? lastReportedStatus(node)?.capabilities),
          auto: node.auto,
          hasProject: identity ? folders.length > 0 : null,
          directories: folders.map((folder) => nodeKeyOf(node.id, folder.directory)),
        };
      }),
    };
  };

  const createOn = (node: NodeRecord, chosenBy: 'caller' | 'auto', input: ControlInput, context: MachineWorkContext, requireSlot: boolean) => {
    if (checkDispatchFlags('session.create', input)) throw new OpenChamberControlError('A lead runs on this computer; create it without target', 400);
    if (input.folder !== undefined) throw new OpenChamberControlError('Sidebar folders are kept on this computer; create a session on another machine without folder', 400);
    if (input.wait === true) throw new OpenChamberControlError('wait is not available for a session on another machine', 400);
    const owned = input.ownWork === true;
    return delegation.start({ node, chosenBy, parentSessionId: context.contextSessionId, input, contextDirectory: context.contextDirectory, owned, requireSlot, bindWake: context.bindWake })
      .then((answer) => {
        dependencies.reread(node.id);
        return answer;
      });
  };

  const createLocally = async <Answer,>(here: Here<Answer>, input: ControlInput, reservation: SlotReservation | null) => {
    try {
      const result = await here(withoutFields(input, ['target']), reservation ? true : undefined);
      const created = createdSchema.safeParse(result);
      if (created.success && created.data.promptDispatched === true) reservation?.bind(created.data.sessionId);
      else reservation?.release();
      const target: ResolvedTarget = { kind: 'local' };
      return created.success ? { ...created.data, target } : result;
    } catch (error) {
      reservation?.release();
      throw error;
    }
  };

  const isNoFreeSlot = (error: Error) => controlErrorFields(error)?.code === 'no_free_slot';

  const createAuto = async <Answer,>(input: ControlInput, context: MachineWorkContext, here: Here<Answer>) => {
    refuseWhenBlocked();
    const identity = await delegation.callerIdentity(textOf(input.directory) ?? context.contextDirectory);
    const model = textOf(input.model);
    const { candidates, passed } = await autoCandidates({ ...dependencies.autoSources, nodes: host.known, liveOf: host.liveOf }, { identity, model, localName: dependencies.localName(), caller: 'agent' });
    for (const candidate of candidates) {
      if (candidate.kind === 'local') {
        const reservation = await dependencies.reserveLocalSlot().catch((error: Error) => {
          if (isNoFreeSlot(error)) return null;
          throw error;
        });
        if (!reservation) {
          passed.push({ name: dependencies.localName(), reason: 'its last slot was taken meanwhile' });
          continue;
        }
        return createLocally(here, input, reservation);
      }
      try {
        return await createOn(candidate.node, 'auto', input, context, true);
      } catch (error) {
        if (!(error instanceof Error) || !isNoFreeSlot(error)) throw error;
        passed.push({ name: candidate.node.name, reason: 'its last slot was taken meanwhile' });
      }
    }
    throw new OpenChamberControlError(`No machine can take this session now. ${passedOverText(passed) || 'No machine is registered and this computer is left out of auto machine selection'}`, 503, { code: 'no_machine_free' });
  };

  const sessionCreate = async <Answer,>(input: ControlInput, context: MachineWorkContext, here: Here<Answer>) => {
    const target = parseWorkTarget(input.target);
    if (target === null || target.kind === 'local') return target === null ? here() : createLocally(here, input, null);
    if (target.kind === 'auto') return createAuto(input, context, here);
    refuseWhenBlocked();
    return createOn(await delegation.resolveNodeForAgents(target.node), 'caller', withoutFields(input, ['target']), context, false);
  };

  const modelsSearch = async <Answer,>(input: ControlInput, here: Here<Answer>) => {
    const target = parseWorkTarget(input.target);
    if (target === null || target.kind === 'local') return target === null ? here() : here(withoutFields(input, ['target']));
    if (target.kind === 'auto') throw new OpenChamberControlError('models.search reads one catalog: target this computer or a machine, not auto', 400);
    refuseWhenBlocked();
    const node = await delegation.resolveNodeForAgents(target.node);
    const forwarded = withoutFields(input, ['target', 'directory', 'projectId']);
    const named = textOf(input.directory);
    const key = named ? parseNodeKey(named) : null;
    if (key && key.nodeId !== node.id) throw new OpenChamberControlError(`${named} is a folder of another machine`, 400);
    if (key) forwarded.directory = key.path;
    return delegation.control(node.id, 'models.search', forwarded);
  };

  const ownedBy = (record: ReturnType<Delegations['find']>, context: MachineWorkContext) => (
    record && record.owned !== false && record.parentSessionId === context.contextSessionId ? record : null
  );

  const bySessionOn = async (nodeId: string, action: string, input: ControlInput, context: MachineWorkContext) => {
    const sessionId = String(input.sessionId);
    const owned = ownedBy(delegations.find(nodeId, sessionId), context);
    if (action === 'session.stop') {
      if (!owned) throw new OpenChamberControlError('Only the owner can stop this session', 403);
      return delegation.control(nodeId, action, { sessionId, remoteOwner: { sessionId: owned.parentSessionId } });
    }
    if (action === 'session.archive') {
      if (!owned) throw new OpenChamberControlError(`${sessionId} is not a session you created with ownWork; only those can be archived here`, 403);
      const answer = await delegation.control(nodeId, 'session.archive', { sessionId });
      await delegations.close(nodeId, sessionId);
      return answer;
    }
    if (input.returnResult === true && action !== 'session.send') throw new OpenChamberControlError('returnResult on another machine works with session.send to a session you created there with ownWork', 400);
    const closed = action === 'session.send' && !owned ? ownedBy(delegations.findClosed(nodeId, sessionId), context) : null;
    const child = owned ?? closed;
    if (input.returnResult === true && !child) throw new OpenChamberControlError(`${sessionId} runs on another machine and was not created by you with ownWork, so its answer cannot come back here`, 400);
    const forwarded = withoutFields(input, ['returnResult', 'ownWork', 'target', 'directory', 'projectId', 'teamRules']);
    const startDelivery = input.returnResult === true && child?.returnResult === false;
    if (input.returnResult === false) forwarded.returnResult = false;
    if (action === 'session.send' && child && (input.returnResult === true || child.returnResult !== false || input.teamRules !== undefined)) {
      forwarded.remoteOwner = {
        sessionId: child.parentSessionId, teamRules: input.teamRules,
        returnResult: input.returnResult === true ? undefined : false,
        rulesOnly: child.returnResult === false && input.returnResult !== true ? true : undefined,
      };
    }
    try {
      if (action === 'session.send') context.bindWake?.(`${nodeId}:${sessionId}`);
      const answer = asKeyed(nodeId, await delegation.control(nodeId, action, forwarded, action === 'session.status' ? STATUS_TIMEOUT_MS : undefined));
      if (action === 'session.status') {
        const { session: _, ...status } = answer;
        return status;
      }
      const { remoteResultScheduled, remoteOwnerConfirmed, baselineIdleRecordId: _idle, baselineAssistantMessageId: _assistant, commandPosition: _position, ...sent } = answer;
      const ownerConfirmed = remoteOwnerConfirmed === true || remoteResultScheduled !== undefined;
      if (closed && ownerConfirmed && sent.promptDispatched === true) await delegations.reopen(nodeId, sessionId);
      if (child && remoteResultScheduled === false && sent.promptDispatched === true) {
        await delegations.deliveryFailed(nodeId, sessionId, child.parentSessionId);
      }
      if (input.returnResult !== true && remoteResultScheduled === undefined) return sent;
      const scheduled = sent.promptDispatched === true && remoteResultScheduled === true;
      if (scheduled && startDelivery) await delegations.enableDelivery(nodeId, sessionId);
      if (!scheduled && sent.promptDispatched === true) return {
        ...sent, resultDelivery: { status: 'not-scheduled', note: 'The prompt was dispatched, but its result could not be scheduled.' },
      };
      return { ...sent, resultDelivery: scheduled ? { status: 'pending', note: RESULT_PENDING_NOTE } : RESULT_NOT_SCHEDULED };
    } catch (error) {
      if (action === 'session.status' && error instanceof MachineCallError) {
        if (missingSession(error)) await delegations.close(nodeId, sessionId);
        if (error.transportFailure) return { sessionId, directory: null, sessionStatus: { type: 'unreachable' } };
      }
      throw error;
    }
  };

  const listMine = async <Answer,>(input: ControlInput, context: MachineWorkContext, here: Here<Answer>, node?: NodeRecord) => {
    if (input.mine !== true || !context.contextSessionId || host.isBlocked()) return here();
    const limit = positiveInteger(input.limit, 10, 'limit');
    const [localAfter, remoteAfter] = readMineCursor(textOf(input.cursor));
    const local = node ? { sessions: [], directory: textOf(input.directory), archived: input.all === true ? 'included' : 'excluded', limit, cursor: null }
      : await here({ ...input, cursor: localAfter ?? undefined });
    const owned = delegations.ownedBy(context.contextSessionId).filter((record) => !node || record.nodeId === node.id);
    const listed = listSchema.safeParse(local);
    if (owned.length === 0 || !listed.success) return local;
    const terms = (textOf(input.query) ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const directory = listed.data.directory;
    if (!node && directory) return local;
    const nodes = new Map((await host.known()).map((node) => [node.id, node]));
    const remote = await Promise.all(owned.map(async (record) => {
      const owner = nodes.get(record.nodeId);
      const capabilities = host.liveOf(record.nodeId).status?.capabilities ?? owner?.last?.capabilities;
      const answer = owner && !owner.agents ? agentsOff(owner) : !capabilities?.includes(NODE_AGENT_TOOLS_CAPABILITY) ? null : await delegation.control(record.nodeId, 'session.status', { sessionId: record.sessionId }, STATUS_TIMEOUT_MS)
        .then((result) => statusSchema.safeParse(result).data ?? null, (error: Error) => {
          if (error instanceof MachineCallError) return error;
          return null;
        });
      if (answer instanceof MachineCallError && answer.statusCode === 403 && node) throw answer;
      if (answer instanceof MachineCallError && missingSession(answer)) {
        await delegations.close(record.nodeId, record.sessionId);
        return [];
      }
      const failedStatus = answer instanceof MachineCallError && answer.transportFailure ? 'unreachable' : 'unknown';
      const live = answer instanceof MachineCallError ? null : answer;
      const session = live?.session;
      const rawDirectory = session?.directory ?? live?.directory;
      const keyedDirectory = rawDirectory ? nodeKeyOf(record.nodeId, rawDirectory) : undefined;
      const title = session?.title ?? record.title ?? null;
      const refusal = answer instanceof MachineCallError && answer.statusCode === 403 ? { type: 'refused', reason: answer.message } : null;
      const status = live?.sessionStatus ?? refusal ?? { type: failedStatus };
      if (input.busy === true && !refusal && status.type !== 'busy' && status.type !== 'waiting') return [];
      if (input.all !== true && session?.archived) return [];
      if (input.leads === true && !refusal && session?.lead !== true) return [];
      if (input.inWork === true && !refusal && session?.inWork !== true) return [];
      if (directory && directory !== keyedDirectory) return [];
      if (!terms.every((term) => title?.toLowerCase().includes(term))) return [];
      return [{ ...session, id: record.sessionId, title, directory: keyedDirectory, machine: owner ? { id: owner.id, name: owner.name } : null, status }];
    }));
    const newest = (left: { updated?: number | undefined }, right: { updated?: number | undefined }) => (right.updated ?? 0) - (left.updated ?? 0);
    const rows = remote.flat().sort(newest);
    const start = remoteAfter ? rows.findIndex(row => row.id === remoteAfter) + 1 : 0;
    if (remoteAfter && !start) throw new OpenChamberControlError('Session cursor expired. Start again without cursor.', 400);
    const merged = [...listed.data.sessions, ...rows.slice(start)].sort(newest);
    const sessions = merged.slice(0, limit);
    const remoteIds = new Set(rows.map(row => row.id));
    const lastLocal = sessions.findLast(row => !remoteIds.has(row.id))?.id ?? localAfter;
    const lastRemote = sessions.findLast(row => remoteIds.has(row.id))?.id ?? remoteAfter;
    const cursor = merged.length > limit || listed.data.cursor
      ? `mine:${Buffer.from(JSON.stringify([lastLocal, lastRemote])).toString('base64url')}` : null;
    return { ...listed.data, limit, sessions, cursor };
  };

  const targeted = async <Answer,>(action: string, input: ControlInput, context: MachineWorkContext, here: Here<Answer>) => {
    const target = parseWorkTarget(input.target);
    const taskId = textOf(input.taskId);
    if (!target && taskId && SCHEDULER_ACTIONS.has(action) && !input.projectId && !input.directory && context.contextSessionId && !host.isBlocked()) {
      try { return await here(); } catch (error) {
        if (controlErrorFields(error)?.code !== 'task_not_found') throw error;
        const nodes = (await host.known()).filter(node => node.agents);
        const matches = await Promise.all(nodes.map(async node => {
          try {
            requireAgentTools(node, action);
            const result = await delegation.control(node.id, 'schedule.list', { taskId }, STATUS_TIMEOUT_MS);
            const projectId = textOf(result.projectId);
            if (result.taskId === taskId && projectId) return { node, projectId };
            throw new OpenChamberControlError(`Cannot locate tasks on ${node.name}`, 409);
          } catch (cause) {
            if (controlErrorFields(cause)?.code === 'task_not_found') return null;
            throw cause;
          }
        }));
        const [match, other] = matches.filter(item => item !== null);
        if (other) throw new OpenChamberControlError('Several machines have this taskId. Choose target.', 409);
        if (!match) throw error;
        if ((action === 'schedule.toggle' || action === 'schedule.update') && input.disabled === false) await requireScheduleApproval(match.node);
        return delegation.control(match.node.id, action, { ...input, projectId: match.projectId });
      }
    }
    if (!target) return action === 'session.list' ? listMine(input, context, here) : here();
    const forwarded = withoutFields(input, ['target']);
    if (target.kind === 'local') return here(forwarded);
    if (target.kind === 'auto') throw new OpenChamberControlError(`${action} needs one machine; target local or node`, 400);
    refuseWhenBlocked();
    const node = await delegation.resolveNodeForAgents(target.node);
    requireAgentTools(node, action);
    if (input.directory != null || (SCHEDULER_ACTIONS.has(action) && input.projectId == null && !taskId)) {
      if (input.projectId != null) throw new OpenChamberControlError('Provide only one of projectId or directory', 400);
      forwarded.directory = await delegation.folderOn(node, input, context.contextDirectory);
    }
    if ((action === 'schedule.toggle' || action === 'schedule.update') && input.disabled === false) await requireScheduleApproval(node);
    if (action === 'session.list' && input.mine === true) {
      if (!context.contextSessionId) throw new OpenChamberControlError('mine needs a calling session', 400);
      if (input.projectId != null) {
        const projects = await delegation.control(node.id, 'projects.list', {});
        const project = z.array(z.object({ id: z.string(), path: z.string() })).parse(projects.projects).find((entry) => entry.id === input.projectId);
        if (!project) throw new OpenChamberControlError('Project not found on the selected machine', 404);
        forwarded.directory = project.path;
      }
      const directory = textOf(forwarded.directory);
      return listMine({ ...forwarded, directory: directory ? nodeKeyOf(node.id, directory) : undefined }, context, here, node);
    }
    const request = action === 'usage.read' ? { providerId: input.providerId } : action === 'projects.list' || action === 'models.list' ? {} : forwarded;
    const answer = await delegation.control(node.id, action, request);
    if (action === 'projects.list') {
      const projects = z.array(z.object({ id: z.string(), label: z.string(), path: z.string() })).parse(answer.projects);
      return { projects: projects.map((project) => ({ ...project, path: nodeKeyOf(node.id, project.path) })) };
    }
    if (action === 'session.list') {
      const list = listSchema.parse(answer);
      return { ...asKeyed(node.id, answer), sessions: list.sessions.map((session) => session.directory ? { ...session, directory: nodeKeyOf(node.id, session.directory) } : session) };
    }
    return asKeyed(node.id, answer);
  };

  const recordedNodeOf = async (sessionId: string) => {
    const nodeId = delegations.nodeOf(sessionId);
    return nodeId && !await isHubSession(sessionId) ? nodeId : null;
  };

  const route = async <Answer,>(action: string, input: ControlInput, context: MachineWorkContext, here: Here<Answer>): Promise<Answer | MachineAnswer> => {
    try {
      if (input.target != null && !TARGETED_ACTIONS.has(action)) throw new OpenChamberControlError(`${action} does not take target`, 400);
      if (action === 'machines.list') return await machinesList(context);
      if (action === 'session.create') return await sessionCreate(input, context, here);
      if (action === 'models.search') return await modelsSearch(input, here);
      if (TARGETED_AGENT_ACTIONS.has(action)) return await targeted(action, input, context, here);
      const sessionId = textOf(input.sessionId) ?? '';
      const nodeId = BY_ID_ACTIONS.has(action) && sessionId ? await holderOf(sessionId) ?? await recordedNodeOf(sessionId) : null;
      if (nodeId) {
        refuseWhenBlocked();
        const node = await delegation.resolveNodeForAgents(nodeId);
        if (HOLDER_AGENT_ACTIONS.has(action)) requireAgentTools(node, action);
        return await bySessionOn(nodeId, action, { ...input, sessionId }, context);
      }
      return await here();
    } catch (error) {
      throw asControlError(error, `Failed to execute ${action}`);
    }
  };

  const ownerOf = async (sessionId: string) => {
    const nodeId = await holderOf(sessionId) ?? await recordedNodeOf(sessionId);
    if (!nodeId) return undefined;
    const record = delegations.find(nodeId, sessionId) ?? delegations.findClosed(nodeId, sessionId);
    return record?.owned === false ? null : record?.parentSessionId ?? null;
  };
  const loadTeam = async () => {
    await delegations.load();
    const pending = delegations.team().filter(entry => entry.deliveryProblemAt !== undefined && !entry.closedAt);
    if (!pending.length || host.isBlocked()) return;
    const nodes = await host.known();
    await Promise.all(pending.map(async entry => {
      const { nodeId, sessionId, parentSessionId } = entry;
      if (!nodes.some(node => node.id === nodeId && node.agents) || host.liveOf(nodeId).reach !== 'online') return;
      const result = await delegation.control(nodeId, 'session.status', {
        sessionId, remoteOwner: { sessionId: parentSessionId },
      }, STATUS_TIMEOUT_MS).catch(() => null);
      if (result?.registered === true) await delegations.deliveryRestored(entry);
    }));
  };
  return { route, ownerOf, loadTeam };
}

