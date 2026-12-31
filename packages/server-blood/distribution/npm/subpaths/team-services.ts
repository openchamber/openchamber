import { binding } from './native.js';
import { createDispatchResultsRuntime } from './lib/dispatch-results/runtime.js';
import { createExtensionWaitsRuntime } from './lib/extension-waits/runtime.js';
import { listInstalledGuests } from './lib/guests/catalog.js';
import { extensionsPersistPath } from './lib/guests/persist.js';
import { proxyGuestServiceRequest } from './lib/guests/service.js';
import { machineOutbox, readServerLabel } from './lib/nodes/wiring.js';
import { machineAgentPort } from './lib/nodes/workflow-agents.js';
import { createPoolServer } from './lib/pools/server.js';
import { createPrWatchRuntime } from './lib/pr-watch/runtime.js';
import { createWatchServer } from './lib/watch/server.js';
import { createWorkflowAgentSessions } from './lib/workflows/agent-session.js';
import { createWorkflowServices } from './lib/workflows/services.js';
import { isWorkflowTriggerOwner } from './lib/workflows/triggers/runtime.js';
import type * as API from '../contracts/team-services.js';
import type { WorkSnapshot } from './lib/watch/attention.js';

type Create = typeof API.createTeamServices;
type Options = Parameters<Create>[0];
type Services = ReturnType<Create>;
type Run = Awaited<ReturnType<Services['workflowRuntime']['list']>>[number];
type Announced = Extract<Parameters<NonNullable<Parameters<typeof createWorkflowServices>[0]['broadcast']>>[0], { type: 'openchamber:workflow-run' }>['properties']['run'];
const combine = binding<(runs: Run[], squads: ReturnType<Services['poolRuntime']['work']>,
  team: ReturnType<Options['sessionLead']['teamWorking']>) => WorkSnapshot | null>('core.teamWork');
const reportFor = binding<(run: Announced, eligible: Options['sessionLead']['actions']['eligible']) => { owner: string; open: boolean } | null>('core.teamRun');

export const createTeamServices: Create = ({ dataDir, sessionLead, syncTeam, client, readSettings, indexed, archive, waitsOnAnswer,
  events, broadcast, agents, workflows }) => {
  const { buildOpenCodeUrl, getOpenCodeAuthHeaders } = agents;
  const { eligible } = sessionLead.actions;
  const persistPath = extensionsPersistPath(dataDir);
  const insideSpace = Boolean(process.env.OPENCHAMBER_SPACE_IDLE_STOP_FILE);
  const readArchiveState = async (id: string) => isWorkflowTriggerOwner(id) ? 'active' : archive().archiveState(id);

  const watchRuntime = createWatchServer({
    dataDir, client, readSettings, broadcast, recordReport: sessionLead.recordReport,
    archiveState: id => archive().archiveState(id),
    lead: { known: eligible, check: sessionLead.isLead },
    async readWork(owner, requested) {
      const runs = await workflowRuntime.list({ sessionId: owner });
      return combine(runs, poolRuntime.work(owner, requested), sessionLead.teamWorking(owner));
    },
  });
  sessionLead.watchWork(watchRuntime.workChanged);
  function follow(owner: string, open: boolean) {
    if (open) watchRuntime.started(owner);
    else watchRuntime.reports.check(owner);
  }
  const dispatchResultsRuntime = createDispatchResultsRuntime({
    providerClient: client, dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, globalEventHub: events,
    sharesFilesystem: () => agents.sharesFilesystem?.() ?? false,
    watchReports: watchRuntime.reports, readRemoteTeam: sessionLead.readRemoteTeam,
    ownWorkSources: () => ({ extensionWaits: extensionWaitsRuntime, prWatch: prWatchRuntime, workflows: workflowRuntime, waitsOnAnswer }),
    outbox: machineOutbox, machineLabel: readServerLabel,
    isSessionArchived: id => archive().isArchived(id),
  });
  const waits = { dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcastUiEvent: broadcast, readArchiveState, insideSpace };
  const prWatchRuntime = createPrWatchRuntime({
    ...waits, readSettings,
    routeWake: (...wake) => workflowRuntime.triggers.receiveWake(...wake),
  });
  const extensionWaitsRuntime = createExtensionWaitsRuntime({
    ...waits, persistPath, alarmSources: sessionLead.alarmSources,
    listGuests: () => listInstalledGuests({ persistPath }),
    proxyServiceRequest: proxyGuestServiceRequest,
    routeWake: (...wake) => workflowRuntime.triggers.receiveWake(...wake),
    onComplete: owner => workflowRuntime.triggers.receiveCompletion(owner),
  });
  const workflowAgentSessions = createWorkflowAgentSessions({
    ...agents, globalEventHub: events,
    recordOutput: (run, session, job, at): Promise<void> => poolRuntime.recordLocalOutput(run, session, job, at),
  });
  const workflowRuntime = createWorkflowServices({
    ...workflows, dataDir, agentSessions: workflowAgentSessions, machines: machineAgentPort,
    extensionWaits: extensionWaitsRuntime, prWatch: prWatchRuntime, openCodeHub: events,
    startsWithoutApproval: id => sessionLead.startsWorkflowWithoutApproval(id),
    async postSynthetic(owner, message) {
      if (message.metadata.source === 'openchamber-workflow' && await sessionLead.isLead(owner)) watchRuntime.reports.check(owner);
      else await workflowAgentSessions.postSynthetic(owner, message);
    },
    broadcast(event, identity) {
      if (event.type === 'openchamber:workflow-run') {
        const { run } = event.properties;
        sessionLead.workflow(run, identity);
        const report = reportFor(run, eligible);
        if (report) follow(report.owner, report.open);
      }
      broadcast(event);
    },
  });
  const poolRuntime = createPoolServer(dataDir, workflowAgentSessions, workflowRuntime, client, readSettings, (id, pool) => {
    sessionLead.poolChanged(id, pool);
    if (!eligible(id)) return;
    if (pool.running) watchRuntime.started(id);
    watchRuntime.reports.check(id);
  }, indexed, events, watchRuntime.reports.acceptNote, { readTeamRules: sessionLead.readTeamRules, syncTeam });
  return { watchRuntime, dispatchResultsRuntime, prWatchRuntime, extensionWaitsRuntime, workflowAgentSessions, workflowRuntime, poolRuntime };
};
