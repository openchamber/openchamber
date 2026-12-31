import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/session-knowledge/managed-runtime.js';
import type { SessionKnowledgeDependencies } from './contracts.js';
import { linkedWorktreeOf } from '../openchamber-sessions/work-naming.js';
import { isBridgePluginLoaded } from '../opencode/external-plugin-bridge.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
import { createSessionKnowledgeRuntime } from './runtime.js';
import { remoteDirectoryKind } from '../upstreams/remote-directory.js';
type SessionClient = ReturnType<Parameters<typeof API.createManagedSessionKnowledgeRuntime>[0]['openCodeSessionClient']>;
type AgentInfo = Awaited<ReturnType<SessionClient['agent']['get']>>['data'];
type SessionInfo = Awaited<ReturnType<SessionClient['session']['get']>>;
const permissions = binding<(agent: AgentInfo | undefined, session: SessionInfo) => Awaited<ReturnType<NonNullable<SessionKnowledgeDependencies['readAgentRules']>>>>('sessionRuntime.rules');
interface ToolSettings {
  agentControlToolEnabled?: unknown;
  agentRenderToolEnabled?: unknown;
  agentSecretToolEnabled?: unknown;
  leadModelApprovalEnabled?: unknown;
}
export const createManagedSessionKnowledgeRuntime: typeof API.createManagedSessionKnowledgeRuntime = ({
  isManagedOpenCode,
  readExternalBridgeToken,
  readSettings,
  isAgentMemoryEnabled,
  isWorkflowToolEnabled,
  hasMachinesForAgents,
  listWorktrees,
  openCodeSessionClient,
  hasProjectActions,
  ...dependencies
}) => {
  const toolSettingOn = (key: keyof ToolSettings) => async () => {
    const settings = await readSettings().catch(() => null);
    return settings?.[key] !== false;
  };
  const isToolHost = async (directory: string) => {
    if (isManagedOpenCode()) return true;
    const token = readExternalBridgeToken();
    if (!token) return false;
    if (!directory) return null;
    return isBridgePluginLoaded(openCodeSessionClient(directory), token);
  };
  const runtime = createSessionKnowledgeRuntime({
    ...dependencies,
    isAgentMemoryEnabled,
    isToolHost,
    readAgentRules: async (sessionID, directory, nextAgent) => {
      const client = openCodeSessionClient(directory);
      const session = await client.session.get({ sessionID });
      const agentID = nextAgent ?? session.agent;
      if (!(await waitForLocationPlugins(client))) return null;
      const agent = agentID ? (await client.agent.get({ agentID })).data : (await client.agent.list()).data[0];
      return permissions(agent, session);
    },
    isMemoryToolAvailable: isAgentMemoryEnabled,
    isSessionLinkingAvailable: toolSettingOn('agentControlToolEnabled'),
    isLeadModelApprovalEnabled: toolSettingOn('leadModelApprovalEnabled'),
    isWorkNamingAvailable: async (directory) => {
      if (remoteDirectoryKind(directory) === 'space') return true;
      return linkedWorktreeOf(directory, await listWorktrees(directory)) !== null;
    },
    isPageRenderingAvailable: toolSettingOn('agentRenderToolEnabled'),
    isSecretRequestAvailable: toolSettingOn('agentSecretToolEnabled'),
    isWorkflowAvailable: isWorkflowToolEnabled,
    isMachineWorkAvailable: hasMachinesForAgents,
    hasProjectActions,
    instructionEntries: {
      list: (sessionID, directory) => openCodeSessionClient(directory)
        .experimental.session.instructions.entry.list({ sessionID }),
      put: (sessionID, directory, key, value) => openCodeSessionClient(directory)
        .experimental.session.instructions.entry.put({ sessionID, key, value }),
      remove: (sessionID, directory, key) => openCodeSessionClient(directory)
        .experimental.session.instructions.entry.remove({ sessionID, key }),
    },
  });
  return { ...runtime, isToolHost };
};
