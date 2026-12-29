import { createDispatchResultsRuntime } from './lib/dispatch-results/runtime.js';
import { createWatchServer } from './lib/watch/server.js';
import { createPrWatchRuntime } from './lib/pr-watch/runtime.js';
import { createExtensionWaitsRuntime } from './lib/extension-waits/runtime.js';
import { createWorkflowAgentSessions } from './lib/workflows/agent-session.js';
import { createWorkflowServices } from './lib/workflows/services.js';
import { createPoolServer } from './lib/pools/server.js';
import { isWorkflowTriggerOwner } from './lib/workflows/triggers/runtime.js';
import { machineAgentPort } from './lib/nodes/workflow-agents.js';
import type { createGlobalUiEventBroadcaster } from './lib/event-stream/index.js';
import type { GlobalMessageStreamHub } from './lib/event-stream/global-hub.js';
import { listInstalledGuests } from './lib/guests/catalog.js';
import { extensionsPersistPath } from './lib/guests/persist.js';
import { proxyGuestServiceRequest } from './lib/guests/service.js';
import { machineOutbox, readServerLabel } from './lib/nodes/wiring.js';
import type { createSessionContext } from './lib/session-lead/composition.js';
import type { createSessionArchive } from './lib/openchamber-sessions/session-archive.js';
import type { WorkflowAgentSessionOptions } from './lib/workflows/agent-session.js';

type Context = ReturnType<typeof createSessionContext>;
type PoolOptions = Parameters<typeof createPoolServer>;
type Workflows = Parameters<typeof createWorkflowServices>[0];
interface TeamOptions {
  dataDir: string;
  sessionLead: Context['sessionLead'];
  syncTeam: Context['sessionKnowledgeRuntime']['syncTeam'];
  client: PoolOptions[3];
  readSettings: PoolOptions[4];
  indexed: PoolOptions[6];
  archive: () => ReturnType<typeof createSessionArchive>;
  waitsOnAnswer: (sessionID: string) => boolean;
  events: GlobalMessageStreamHub;
  broadcast: ReturnType<typeof createGlobalUiEventBroadcaster>;
  agents: Omit<WorkflowAgentSessionOptions, 'globalEventHub' | 'recordOutput'>;
  workflows: Pick<Workflows, 'fsPromises' | 'path' | 'isEnabled' | 'onQuestionChange' | 'onWorkChanged' | 'pushQuestion' | 'readSettings' | 'webhooks'>;
}

export function createTeamServices({ dataDir, sessionLead, syncTeam, client, readSettings, indexed, archive,
  waitsOnAnswer, events, broadcast, agents, workflows }: TeamOptions) {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders } = agents;
  const watchRuntime = createWatchServer({
    dataDir, client, readSettings,
    archiveState: (id) => archive().archiveState(id),
    recordReport: sessionLead.recordReport, broadcast,
    lead: { known: sessionLead.actions.eligible, check: sessionLead.isLead },
    readWork: async (owner, requested): Promise<import('./lib/watch/attention.js').WorkSnapshot | null> => {
      const runs = await workflowRuntime.list({ sessionId: owner });
      const squads = poolRuntime.work(owner, requested);
      const team = sessionLead.teamWorking(owner);
      if (team === null) return null;
      const independentWork = team.jobs || squads.independentWork || runs.some(run => run.state === 'running' || run.state === 'waiting');
      return { busy: team.busy || squads.busy || independentWork, independentWork, completed: squads.completed };
    },
  });
  sessionLead.watchWork((owner, started) => {
    if (started) watchRuntime.started(owner);
    else watchRuntime.reports.check(owner);
  });
  const dispatchResultsRuntime = createDispatchResultsRuntime({
    sharesFilesystem: () => agents.sharesFilesystem?.() ?? false,
    watchReports: watchRuntime.reports, readRemoteTeam: sessionLead.readRemoteTeam,
    globalEventHub: events,
    buildOpenCodeUrl, getOpenCodeAuthHeaders,
    ownWorkSources: () => ({ extensionWaits: extensionWaitsRuntime, prWatch: prWatchRuntime, workflows: workflowRuntime, waitsOnAnswer }),
    dataDir, outbox: machineOutbox, machineLabel: readServerLabel,
    isSessionArchived: (sessionID) => archive().isArchived(sessionID),
  });

  const prWatchRuntime = createPrWatchRuntime({
    buildOpenCodeUrl,
    getOpenCodeAuthHeaders,
    broadcastUiEvent: broadcast,
    dataDir,
    readSettings,
    readArchiveState: async (sessionID) => (isWorkflowTriggerOwner(sessionID) ? 'active' : archive().archiveState(sessionID)),
    routeWake: (...wake) => workflowRuntime.triggers.receiveWake(...wake),
    insideSpace: Boolean(process.env.OPENCHAMBER_SPACE_IDLE_STOP_FILE),
  });
  const extensionWaitsRuntime = createExtensionWaitsRuntime({
    alarmSources: sessionLead.alarmSources,
    listGuests: () => listInstalledGuests({ persistPath: extensionsPersistPath(dataDir) }),
    proxyServiceRequest: proxyGuestServiceRequest,
    persistPath: extensionsPersistPath(dataDir),
    buildOpenCodeUrl, getOpenCodeAuthHeaders,
    dataDir,
    broadcastUiEvent: broadcast,
    readArchiveState: async (sessionID) => (isWorkflowTriggerOwner(sessionID) ? 'active' : archive().archiveState(sessionID)),
    routeWake: (...wake) => workflowRuntime.triggers.receiveWake(...wake),
    onComplete: (owner) => workflowRuntime.triggers.receiveCompletion(owner),
    insideSpace: Boolean(process.env.OPENCHAMBER_SPACE_IDLE_STOP_FILE),
  });
  const workflowAgentSessions = createWorkflowAgentSessions({
    ...agents,
    globalEventHub: events,
    recordOutput: (runId, sessionId, jobId, at): Promise<void> => poolRuntime.recordLocalOutput(runId, sessionId, jobId, at),
  });
  const workflowRuntime = createWorkflowServices({
    ...workflows, dataDir,
    agentSessions: workflowAgentSessions, machines: machineAgentPort,
    postSynthetic: async (owner, message) => {
      if (message.metadata.source === 'openchamber-workflow' && await sessionLead.isLead(owner)) {
        watchRuntime.reports.check(owner);
        return;
      }
      await workflowAgentSessions.postSynthetic(owner, message);
    },
    broadcast: (event, identity) => {
      if (event.type === 'openchamber:workflow-run') {
        const run = event.properties.run;
        sessionLead.workflow(run, identity);
        if (run.parentSessionId && sessionLead.actions.eligible(run.parentSessionId)) {
          if (run.state === 'running' || run.state === 'waiting') watchRuntime.started(run.parentSessionId);
          else watchRuntime.reports.check(run.parentSessionId);
        }
      }
      broadcast(event);
    },
    startsWithoutApproval: (sessionID) => sessionLead.startsWorkflowWithoutApproval(sessionID),
    extensionWaits: extensionWaitsRuntime, prWatch: prWatchRuntime, openCodeHub: events,
  });
  const poolRuntime = createPoolServer(dataDir, workflowAgentSessions, workflowRuntime, client, readSettings, (id, pool) => {
    sessionLead.poolChanged(id, pool);
    if (sessionLead.actions.eligible(id)) {
      if (pool.running) watchRuntime.started(id);
      watchRuntime.reports.check(id);
    }
  }, indexed, events, watchRuntime.reports.acceptNote,
    { readTeamRules: sessionLead.readTeamRules, syncTeam });
  return { watchRuntime, dispatchResultsRuntime, prWatchRuntime, extensionWaitsRuntime, workflowAgentSessions, workflowRuntime, poolRuntime };
}
