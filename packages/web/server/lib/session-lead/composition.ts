import { createSessionLeadServer } from './server.js';
import { startAgentCompaction } from '../agent-context/compaction.js';
import { createSubagentContextCallback } from '../dispatch-results/subagent-context.js';
import { createManagedSessionKnowledgeRuntime } from '../session-knowledge/managed-runtime.js';
import { createTeamRules } from '../session-knowledge/team-rules.js';
import { machineAgentPort } from '../nodes/workflow-agents.js';
import { createContextObligatoryRuntime } from '../context-obligatory/runtime.js';
import { createSessionWarmingRuntime, type SessionWarmingRuntimeOptions } from '../session-warming/runtime.js';
import { getCheckedOutBranch, getWorktrees, readRenameableGeneratedBranch } from '../git/service.js';
import { createGuestAgentContext } from '../guests/agent-context.js';
import { hasAvailableGuestIcon } from '../guests/catalog.js';
import { createGuestInstructions } from '../guests/instructions.js';
import { extensionsPersistPath } from '../guests/persist.js';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { isString, isRecord } from '../shared/guards.js';
import type { createSessionIndexRuntime } from '../session-index/runtime.js';
import type { createDispatchResultsRuntime } from '../dispatch-results/runtime.js';
import type { createPoolServer } from '../pools/server.js';
import type { GlobalMessageStreamHub } from '../event-stream/global-hub.js';
import type { QuietCompaction } from '../event-stream/quiet-compaction.js';
import type { SessionMetadata, MetadataDecider } from '../openchamber-sessions/session-metadata-store.js';

type Knowledge = Parameters<typeof createManagedSessionKnowledgeRuntime>[0];
type Lead = Parameters<typeof createSessionLeadServer>[0];
type Index = ReturnType<typeof createSessionIndexRuntime>;
const remoteTeamEvents = new Set(['session.created', 'session.updated', 'session.status', 'session.deleted',
  'session.archived', 'permission.asked', 'permission.replied', 'form.created', 'form.settled']);
type Context = Pick<Knowledge, 'hasProjectActions' | 'isManagedOpenCode' | 'readExternalBridgeToken' | 'readSettings'
  | 'projectContextRuntime' | 'agentMemoryRuntime' | 'resolveProjectId' | 'isAgentMemoryEnabled' | 'isWorkflowToolEnabled'
  | 'hasMachinesForAgents' | 'openCodeSessionClient'>;
export type LeadPools = Pick<ReturnType<typeof createPoolServer>, 'list' | 'details' | 'executing' | 'openStatuses' | 'squads'>;
export type LeadResults = Pick<ReturnType<typeof createDispatchResultsRuntime>, 'load' | 'pending' | 'register'>;
interface Options extends Pick<Lead, 'dataDir' | 'readArchiveOverlay' | 'runInArchiveQueue' | 'readWorkflowSettings'
  | 'readInstanceSettings' | 'readOverviewLocale' | 'buildOpenCodeUrl' | 'getOpenCodeAuthHeaders' | 'resolveSessionDirectory'
  | 'executeControl' | 'readRuns' | 'readWatch' | 'pendingRequests' | 'hide' | 'notifyReply' | 'recoveredReply' | 'queuedMessages'> {
  pools: () => LeadPools;
  dispatchResults: () => LeadResults;
  context: Context;
  index: () => Index;
  quiet: QuietCompaction;
  broadcast: NonNullable<SessionWarmingRuntimeOptions['broadcast']> & NonNullable<Lead['broadcast']>;
  readStoredSessionMetadata: (id: string, options?: { directory: string }) => Promise<SessionMetadata | undefined>;
  updateSessionMetadataWith: (id: string, decide: MetadataDecider, options: { directory: string }) => Promise<{ changed: boolean }>;
  persistSessionMetadataPatch: (id: string, patch: SessionMetadata, options: { directory: string }) => Promise<SessionMetadata>;
}

export const createSessionContext = ({
  context, index, pools, dispatchResults, broadcast, readStoredSessionMetadata, updateSessionMetadataWith, persistSessionMetadataPatch, ...lead
}: Options) => {
  const { dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders } = lead;
  const guestInstructions = createGuestInstructions({ dataDir });
  const persistPath = extensionsPersistPath(dataDir);
  const guestAgentContext = createGuestAgentContext({ persistPath, instructions: guestInstructions });
  const sessionLead = createSessionLeadServer({
    ...lead,
    broadcast,
    listPools: (owner) => pools().list(owner, true),
    readPool: (...args) => pools().details(...args),
    executing: (poolId) => pools().executing(poolId),
    readPoolStatus: (owner) => pools().openStatuses(owner),
    readSquads: (owner, id) => pools().squads(owner, id),
    readWaits: async () => {
      await dispatchResults().load();
      return dispatchResults().pending();
    },
    registerResult: (entry) => dispatchResults().register(entry),
    indexed: (id) => index().index.get(id),
    entries: (owner) => index().index.tree(owner),
    hasLeads: () => index().index.state() !== 'ready' || !index().index.leads()[Symbol.iterator]().next().done,
    complete: () => index().index.state() === 'ready',
    ready: () => index().index.whenReady(),
    isQuiet: (id) => lead.quiet.isQuiet(id),
    listLeads: (signal) => index().listLeads(signal),
    syncBriefEntry: (id, directory, decisions): Promise<boolean> => sessionKnowledgeRuntime.syncLeadBrief(id, directory, decisions),
    onTeamRulesChanged: (id): Promise<void> => refreshTeam(id),
    readSessionMetadata: readStoredSessionMetadata,
    updateMetadata: (id, decide, directory) => updateSessionMetadataWith(id, decide, { directory }),
    hasAvailableIcon: (extensionId, packId, iconId) => hasAvailableGuestIcon(persistPath, extensionId, packId, iconId),
    createError: (message, status) => new OpenChamberControlError(message, status),
    isSessionWarm: (id, lifetime) => sessionWarmingRuntime.isSessionWarm(id, lifetime),
  });
  const sessionKnowledgeRuntime = createManagedSessionKnowledgeRuntime({
    ...context,
    readExtensionInstructions: guestAgentContext.instructionText,
    readLeadBrief: sessionLead.readBriefForEntry,
    readTeamRules: sessionLead.readTeamRules,
    readCheckoutBranch: getCheckedOutBranch,
    listWorktrees: getWorktrees,
    readPlaceholderBranch: readRenameableGeneratedBranch,
    readSessionMetadata: readStoredSessionMetadata,
    persistSessionMetadata: (id, directory, patch) => persistSessionMetadataPatch(id, patch, { directory }),
  });
  const refreshTeam = createTeamRules({
    readTeamRules: sessionLead.readTeamRules, local: owner => index().index.tree(owner),
    remote: sessionLead.remoteRuleRecipients, machines: machineAgentPort, syncTeam: sessionKnowledgeRuntime.syncTeam,
  });
  const refreshMachine = async (nodeId: string) => {
    if (!await index().index.whenReady()) return;
    for (const { id } of index().index.leads()) {
      await refreshTeam(id, nodeId).catch(() => console.warn('[session-knowledge] Could not refresh remote team instructions'));
    }
  };
  const contextObligatoryRuntime = createContextObligatoryRuntime({
    buildOpenCodeUrl, getOpenCodeAuthHeaders, readSessionMetadata: readStoredSessionMetadata,
    persistContextCursor: (id, directory, patch) => persistSessionMetadataPatch(id, patch, { directory }),
  });
  const sessionWarmingRuntime = createSessionWarmingRuntime({ dataDir, buildOpenCodeUrl, getOpenCodeAuthHeaders, broadcast });
  sessionWarmingRuntime.start();
  const observeTeam = (hub: GlobalMessageStreamHub, parent: (nodeId: string, id: string) => string | null, ...delegations: Parameters<typeof sessionLead.observeDelegations>) => {
    sessionLead.observeDelegations(...delegations);
    startAgentCompaction({ events: hub, indexed: (id) => index().index.get(id), quiet: lead.quiet, readSettings: lead.readInstanceSettings, client: (directory) => context.openCodeSessionClient(directory) });
    index().index.onUsage(sessionLead.usageChanged);
    index().subscribe((change) => {
      sessionLead.inventoryChanged(change);
      if (change?.before && change.after && Boolean(change.before.leadDirectory) !== Boolean(change.after.leadDirectory)) {
        void refreshTeam(change.after.id).catch(() => console.warn('[session-knowledge] Could not refresh team instructions after a lead change'));
      }
      if (!change || change.before?.parentID !== change.after?.parentID || change.before?.leadDirectory !== change.after?.leadDirectory
        || change.before?.archived !== change.after?.archived) sessionLead.indexChanged(change?.after?.id ?? change?.before?.id, change?.before?.parentID);
    });
    return hub.subscribeEvent(({ nodeId, translated, payload }) => {
      if (isRecord(payload) && payload.type === 'experimental.job.updated') sessionLead.job(payload, nodeId ?? undefined);
      if (isRecord(payload) && payload.type === 'session.inbox.enqueued') sessionLead.onInbox(payload, nodeId ?? undefined);
      if (!nodeId) return;
      if (isRecord(payload) && payload.type === 'openchamber:node-stream' && isRecord(payload.properties)) {
        if (payload.properties.state === 'disconnected') sessionLead.dropNode(nodeId);
        if (payload.properties.state === 'connected') {
          sessionLead.connectedNode(nodeId);
          void refreshMachine(nodeId);
        }
      }
      for (const event of translated()) {
        if (!remoteTeamEvents.has(event.type)) continue;
        const id = 'sessionID' in event.properties ? event.properties.sessionID : undefined;
        if (!isString(id)) continue;
        if (event.type === 'session.created' && 'info' in event.properties && isRecord(event.properties.info)) {
          const ancestor = event.properties.info.parentID;
          if (isString(ancestor)) sessionLead.remoteAncestor(nodeId, ancestor, parent(nodeId, ancestor));
        }
        sessionLead.observeRemote(event, nodeId, parent(nodeId, id));
      }
    }, { remotes: true });
  };
  const subagentContext = createSubagentContextCallback({ client: context.openCodeSessionClient, resolveDirectory: lead.resolveSessionDirectory });
  return { guestInstructions, guestAgentContext, sessionLead, sessionKnowledgeRuntime, contextObligatoryRuntime, sessionWarmingRuntime, subagentContext, observeTeam };
};
