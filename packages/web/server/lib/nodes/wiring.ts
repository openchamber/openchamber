import os from 'node:os';
import path from 'node:path';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import { z } from 'zod';

import { HUB_CLIENT_KIND } from '../client-auth/hub-clients.js';
import { areRemoteMachinesBlocked, REMOTE_MACHINES_BLOCKED_ERROR } from '../enterprise-mode.js';
import type { JsonValue } from '../event-stream/contracts.js';
import type { createGlobalMessageStreamHub } from '../event-stream/global-hub.js';
import { getRemotes, getWorktrees, runGitCommand } from '../git/service.js';
import { createNodeProjectsReader } from '../node-self/projects.js';
import type { NodeProject } from '../node-self/projects.js';
import { registerNodeSelfRoutes } from '../node-self/routes.js';
import { createNodeStatusPublisher } from '../node-self/status-publisher.js';
import { createNodeStatusReader } from '../node-self/status.js';
import { registerMachineIntakeRoutes } from '../machine-work/intake.js';
import { createMachineWork } from '../machine-work/server.js';
import type { MachineWorkDependencies } from '../machine-work/server.js';
import { readOpenCodeCatalog } from '../small-model/client.js';
import type { SessionMetadata } from '../openchamber-sessions/session-metadata-store.js';
import { createSpaceFetch } from '../spaces/space-fetch.js';
import type { Application, ExpressFactory, Request, RequestHandler } from '../shared/http-contracts.js';
import { readCappedText } from '../upstreams/event-sources.js';
import type { MergedSessionList } from '../upstreams/session-index.js';
import { createNodeDispatcher } from './dispatcher.js';
import { createNodeEventSources } from './events.js';
import type { NodeUiEvent } from './events.js';
import { createNodesHost } from './host.js';
import { registerNodesRoutes } from './http.js';
import { createNoTransitGuard } from './no-transit.js';
import { admittedSessionOf, createTurnPushGate, createViaRecorder, viaOf } from './push-rule.js';
import { createNodeRegistry } from './registry.js';
import { createNodeSessions, nodeIdOfUpstreamKey } from './sessions.js';

export const readServerLabel = () => {
  try {
    const name = os.hostname();
    return name.trim().length > 0 ? name.trim() : 'OpenChamber';
  } catch {
    return 'OpenChamber';
  }
};

const openRuntimes = new Set<() => void>();

export const closeMachinesRuntimes = () => {
  for (const close of openRuntimes) close();
  openRuntimes.clear();
};

export const refusesHubClients = (kind: string) => kind === HUB_CLIENT_KIND && areRemoteMachinesBlocked();

const machineSettingsSchema = z.object({
  nodeAgentSlots: z.number().int().min(1).max(64).optional().catch(undefined),
  projects: z.array(z.object({ path: z.string().min(1), label: z.string().optional() }).passthrough().nullable().catch(null)).optional().catch(undefined),
  hiddenModels: z.array(z.object({ providerID: z.string(), modelID: z.string() }).passthrough().nullable().catch(null)).optional().catch(undefined),
}).passthrough();

const readMachineSettings = async <Settings,>(readSettings: () => Promise<Settings>) => {
  const parsed = machineSettingsSchema.safeParse(await readSettings());
  return parsed.success ? parsed.data : { nodeAgentSlots: undefined, projects: undefined, hiddenModels: undefined };
};

const projectEntries = (projects: z.infer<typeof machineSettingsSchema>['projects']) => (projects ?? []).flatMap((entry) => (
  entry ? [{ path: entry.path, label: entry.label?.trim() || null }] : []
));

const readDefaultBranch = async (directory: string) => {
  const result = await runGitCommand(directory, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
  const value = result.success ? result.stdout.trim() : '';
  return value.startsWith('origin/') ? value.slice('origin/'.length) : null;
};

const MODELS_TTL_MS = 60_000;
const HUB_PROJECTS_TTL_MS = 60_000;
const METADATA_TIMEOUT_MS = 5_000;
const MAX_METADATA_BYTES = 1024 * 1024;

const catalogModelSchema = z.object({ providerID: z.string().min(1), id: z.string().min(1) }).passthrough();

const cached = <Value,>(ttlMs: number, read: () => Promise<Value>) => {
  let value: { at: number; data: Value } | null = null;
  let pending: Promise<Value> | null = null;
  return () => {
    if (value && Date.now() - value.at < ttlMs) return Promise.resolve(value.data);
    pending ??= read().then((data) => {
      value = { at: Date.now(), data };
      return data;
    }).finally(() => { pending = null; });
    return pending;
  };
};

const sleep = (ms: number) => new Promise<void>((resolve) => {
  setTimeout(resolve, ms).unref?.();
});

type GlobalEventHub = ReturnType<typeof createGlobalMessageStreamHub>;
type UpgradeListener = (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
type ClientAuthentication = { client?: { clientKind: string | null }; hubServerId?: string | null } | null;
type Metadata = SessionMetadata | undefined;

interface ActiveMachines {
  mergeSessionList: <Payload>(payload: Payload) => Promise<Payload | unknown[] | MergedSessionList>;
  remoteFetch: (remoteKey: string) => ReturnType<ReturnType<typeof createSpaceFetch>> | null;
  gatePush: ReturnType<typeof createTurnPushGate>;
}

let active: ActiveMachines | null = null;

export const mergeMachineSessions = <Payload,>(payload: Payload) => (active ? active.mergeSessionList(payload) : Promise.resolve(payload));
export const openMachineFetch = (remoteKey: string) => active?.remoteFetch(remoteKey) ?? null;
export const gateMachinePush = async (sessionId: string, remoteKey: string | null) => (active ? active.gatePush(sessionId, remoteKey) : async () => undefined);

export function createMachinesRuntime<Settings>({ dataDir, version, readSettings, readSessionStates, readSessionParent, getServerId, authenticateClientToken, readSessionMetadata, writeSessionMetadata, globalEventHub, broadcastUiEvent, isSpaceSessionId = () => false, accountKeys, validateDirectory, exportSession, registerProject }: {
  isSpaceSessionId?: (sessionId: string) => boolean;
  authenticateClientToken: (token: string, req: Request) => Promise<ClientAuthentication>;
  dataDir: string;
  version: string;
  readSettings: () => Promise<Settings>;
  readSessionStates: () => Readonly<Record<string, { status: string }>>;
  readSessionParent: (sessionId: string) => Promise<string | null>;
  getServerId: () => Promise<string | null>;
  readSessionMetadata: (sessionId: string) => Promise<Metadata>;
  writeSessionMetadata: (sessionId: string, patch: SessionMetadata) => Promise<Metadata>;
  globalEventHub: GlobalEventHub;
  broadcastUiEvent: (event: NodeUiEvent, options: { remote: boolean }) => void;
  accountKeys: MachineWorkDependencies['accountKeys'];
  validateDirectory: MachineWorkDependencies['validateDirectory'];
  exportSession: (sessionId: string) => Promise<JsonValue>;
  registerProject: Parameters<typeof registerMachineIntakeRoutes>[1]['registerProject'];
}) {
  const directory = path.join(dataDir, 'nodes');
  const registry = createNodeRegistry({ directory });
  const hubIdentity = async () => {
    const serverId = await getServerId();
    if (!serverId) throw new Error('This server has no identity yet; try again in a moment');
    return { serverId, label: readServerLabel(), version };
  };
  const installSpec = () => process.env.OPENCHAMBER_NODE_INSTALL_SPEC?.trim() || `@openchamber/web@${version}`;
  const relayClient = { appVersion: version, platform: process.env.OPENCHAMBER_RUNTIME || 'web' };
  const host = createNodesHost({ registry, hubIdentity, controlDirectory: path.join(directory, 'ssh'), installSpec, relayClient, isBlocked: areRemoteMachinesBlocked });

  const readModels = cached(MODELS_TTL_MS, async () => {
    const [catalog, settings] = await Promise.all([readOpenCodeCatalog(null), readMachineSettings(readSettings)]);
    const hidden = new Set((settings.hiddenModels ?? []).flatMap((ref) => (ref ? [`${ref.providerID}/${ref.modelID}`] : [])));
    return catalog.models.flatMap((model) => {
      const parsed = catalogModelSchema.safeParse(model);
      const id = parsed.success ? `${parsed.data.providerID}/${parsed.data.id}` : null;
      return id && !hidden.has(id) ? [id] : [];
    });
  });

  const status = createNodeStatusReader({
    readServerId: getServerId,
    readName: readServerLabel,
    version,
    platform: process.platform,
    readSlotSetting: async () => (await readMachineSettings(readSettings)).nodeAgentSlots ?? null,
    machine: () => ({ cores: os.cpus().length, totalMemoryBytes: os.totalmem() }),
    readSessionStates,
    readSessionParent,
    readModels,
  });

  const projects = createNodeProjectsReader({
    readProjects: async () => projectEntries((await readMachineSettings(readSettings)).projects),
    readRemotes: async (projectDirectory) => (await getRemotes(projectDirectory)).map((remote) => ({ name: remote.name, fetchUrl: remote.fetchUrl })),
    readDefaultBranch,
    readWorktrees: async (projectDirectory) => (await getWorktrees(projectDirectory)).map((worktree) => ({ path: worktree.path ?? '', branch: worktree.branch })),
  });
  const hubProjects = cached<NodeProject[]>(HUB_PROJECTS_TTL_MS, projects);

  const sessions = createNodeSessions({ host, readHubProjects: hubProjects });
  const dispatcher = createNodeDispatcher({
    nodes: {
      isKnown: host.isKnown,
      reachOf: host.reachOf,
      tokenOf: host.tokenOf,
      want: host.want,
      requester: {
        request: (nodeId, request) => host.request(nodeId, request),
        hostFor: host.hostOf,
        close: () => undefined,
      },
    },
    sessions: { holderOf: sessions.holderOf, isConflicting: (sessionId) => sessions.holderOf(sessionId) !== null && isSpaceSessionId(sessionId) },
  });
  const events = createNodeEventSources({ host, sessions, hub: globalEventHub, broadcastUiEvent: (event) => broadcastUiEvent(event, { remote: true }) });

  const publisher = createNodeStatusPublisher({ readStatus: status.read, publish: (event) => broadcastUiEvent({ type: event.type, properties: JSON.parse(JSON.stringify(event.properties)) }, { remote: false }) });
  const unsubscribeStatus = globalEventHub.subscribeEvent((event) => {
    for (const translated of event.translated()) if (translated.type === 'session.status') publisher.notify();
  });

  const nodeFetch = createSpaceFetch({
    requestInside: async (nodeId, request) => {
      const answer = await host.request(nodeId, request);
      return Object.assign(answer.body, { statusCode: answer.status });
    },
  });

  const readNodeMetadata = async (nodeId: string, sessionId: string) => {
    const answer = await host.request(nodeId, { path: `/api/openchamber/sessions/${encodeURIComponent(sessionId)}/metadata`, headers: { accept: 'application/json' }, timeoutMs: METADATA_TIMEOUT_MS });
    if (answer.status !== 200) {
      answer.body.resume();
      throw new Error(`status ${answer.status}`);
    }
    const payload: JsonValue = JSON.parse(await readCappedText(answer.body, MAX_METADATA_BYTES));
    return viaOf(z.object({ metadata: z.unknown() }).safeParse(payload).data?.metadata);
  };

  const markNode = async (nodeId: string, sessionId: string, notified: 'hub') => {
    const body = Buffer.from(JSON.stringify({ patch: { openchamber: { via: { notified } } } }), 'utf8');
    const answer = await host.request(nodeId, { method: 'POST', path: `/api/openchamber/sessions/${encodeURIComponent(sessionId)}/metadata`, headers: { 'content-type': 'application/json', accept: 'application/json' }, body, timeoutMs: METADATA_TIMEOUT_MS });
    answer.body.resume();
    if (answer.status !== 200) throw new Error(`status ${answer.status}`);
  };

  const readLocalVia = async (sessionId: string) => viaOf(await readSessionMetadata(sessionId));

  const gatePush = createTurnPushGate({
    ownServerId: getServerId,
    readLocalVia,
    markLocal: async (sessionId, notified) => { await writeSessionMetadata(sessionId, { openchamber: { via: { notified } } }); },
    readNodeVia: readNodeMetadata,
    markNode,
    wait: sleep,
  });

  const viaRecorder = createViaRecorder({
    writeVia: async (sessionId, via) => { await writeSessionMetadata(sessionId, { openchamber: { via } }); },
    readVia: readLocalVia,
  });

  const noTransit = createNoTransitGuard({
    hubOfToken: async (token, req) => {
      const authenticated = await authenticateClientToken(token, req);
      return authenticated?.client?.clientKind === HUB_CLIENT_KIND ? { hubServerId: authenticated.hubServerId ?? null } : null;
    },
    marksHub: (method, pathname) => admittedSessionOf(method, pathname) !== null,
  });

  const machineWork = createMachineWork({
    requestNode: host.request,
    isKnownNode: host.isKnown,
    knownNodes: host.known,
    liveOfNode: host.liveOf,
    validateDirectory,
    dataDir,
    sessions: {
      exportSession,
      sessionBusy: (sessionId) => {
        const sessionStatus = readSessionStates()[sessionId]?.status;
        return sessionStatus === 'busy' || sessionStatus === 'retry';
      },
      writeMetadata: async (sessionId, patch) => { await writeSessionMetadata(sessionId, patch); },
      hub: async () => ({ serverId: await getServerId(), label: readServerLabel() }),
    },
    accountKeys,
  });

  const routeRemotes = (spaces: RequestHandler): RequestHandler => (req, res, next) => {
    noTransit.middleware(req, res, () => {
      spaces(req, res, () => {
        machineWork.guardMovedSessions(req, res, () => {
          const local = () => viaRecorder(req, res, next);
          if (areRemoteMachinesBlocked()) local();
          else dispatcher.middleware(req, res, local);
        });
      });
    });
  };

  const registerRoutes = (app: Application, express: ExpressFactory) => {
    registerNodeSelfRoutes(app, { readStatus: status.read, readProjects: projects, isActiveClientToken: async (token, req) => Boolean(await authenticateClientToken(token, req)) });
    registerNodesRoutes(app, { express, getHost: () => (areRemoteMachinesBlocked() ? null : host), blockedMessage: REMOTE_MACHINES_BLOCKED_ERROR });
    machineWork.registerRoutes(app, express);
    registerMachineIntakeRoutes(app, {
      express,
      registerProject,
      readProjects: async () => projectEntries((await readMachineSettings(readSettings)).projects).map((project) => ({ path: project.path })),
    });
  };

  const close = () => {
    events.close();
    publisher.close();
    unsubscribeStatus();
    dispatcher.close();
    host.close();
    active = null;
  };

  active = {
    mergeSessionList: sessions.mergeSessionList,
    remoteFetch: (remoteKey) => {
      const nodeId = nodeIdOfUpstreamKey(remoteKey);
      return nodeId ? nodeFetch(nodeId) : null;
    },
    gatePush,
  };

  openRuntimes.add(close);
  return {
    registerRoutes,
    routeRemotes,
    guardUpgrade: (listener: UpgradeListener) => noTransit.guardUpgrade(listener),
    skipsBodyParsing: (req: Request) => !areRemoteMachinesBlocked() && dispatcher.skipsBodyParsing(req),
    start: async () => {
      await host.start();
      await events.follow();
    },
    close,
  };
}
