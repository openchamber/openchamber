import { linkedWorktreeOf } from '../openchamber-sessions/work-naming.js';
import { fileURLToPath } from 'node:url';
import { helperShellCommand } from '../git/helper-launch.js';
import { isBridgePluginLoaded } from '../opencode/external-plugin-bridge.js';
import { waitForLocationPlugins } from '../opencode/location-plugins.js';
import { createSessionKnowledgeRuntime } from './runtime.js';
import { remoteDirectoryKind } from '../upstreams/remote-directory.js';
import type { createOpenCodeClient } from '../openchamber-sessions/opencode-client.js';
import type { SessionKnowledgeDependencies } from './contracts.js';

interface ToolSettings {
  agentControlToolEnabled?: unknown;
  agentRenderToolEnabled?: unknown;
  agentSecretToolEnabled?: unknown;
}

type ManagedKnowledgeDependencies = Pick<SessionKnowledgeDependencies,
  'projectContextRuntime' | 'agentMemoryRuntime' | 'resolveProjectId' | 'readExtensionInstructions' | 'readLeadBrief'
  | 'readCheckoutBranch' | 'readPlaceholderBranch' | 'readSessionMetadata' | 'persistSessionMetadata'> & {
  hasProjectActions: (directory: string) => Promise<boolean>;
  isManagedOpenCode: () => boolean;
  readExternalBridgeToken: () => string | null;
  readSettings: () => Promise<ToolSettings | null>;
  isAgentMemoryEnabled: () => Promise<boolean>;
  isWorkflowToolEnabled: () => Promise<boolean>;
  listWorktrees: (directory: string) => Promise<{ path: string }[]>;
  openCodeSessionClient: (directory: string) => ReturnType<typeof createOpenCodeClient>;
};

export const createManagedSessionKnowledgeRuntime = ({
  isManagedOpenCode,
  readExternalBridgeToken,
  readSettings,
  isAgentMemoryEnabled,
  isWorkflowToolEnabled,
  listWorktrees,
  openCodeSessionClient,
  hasProjectActions,
  ...dependencies
}: ManagedKnowledgeDependencies) => {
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
    heavyRunHelper: directory => {
      if (!isManagedOpenCode() || remoteDirectoryKind(directory) || directory.startsWith('/nodes/')) return 'openchamber-heavy';
      const runner = fileURLToPath(new URL('../../../bin/heavy.cjs', import.meta.url)).replace(/([/\\]app\.asar)([/\\])/, '$1.unpacked$2');
      const executable = process.versions.bun ? 'node' : process.execPath;
      return process.platform === 'win32'
        ? `${process.versions.electron ? "$env:ELECTRON_RUN_AS_NODE='1'; " : ''}& '${executable.replaceAll("'", "''")}' '${runner.replaceAll("'", "''")}'`
        : helperShellCommand(runner, [], { execPath: executable });
    },
    isAgentMemoryEnabled,
    isToolHost,
    readAgentRules: async (sessionID, directory, nextAgent) => {
      const client = openCodeSessionClient(directory);
      const session = await client.session.get({ sessionID });
      const agentID = nextAgent ?? session.agent;
      if (!(await waitForLocationPlugins(client))) return null;
      const agent = agentID ? (await client.agent.get({ agentID })).data : (await client.agent.list()).data[0];
      return agent ? [...agent.permissions, ...(session.permissions ?? [])] : null;
    },
    isMemoryToolAvailable: isAgentMemoryEnabled,
    isSessionLinkingAvailable: toolSettingOn('agentControlToolEnabled'),
    isWorkNamingAvailable: async (directory) => {
      if (remoteDirectoryKind(directory) === 'space') return true;
      return linkedWorktreeOf(directory, await listWorktrees(directory)) !== null;
    },
    isPageRenderingAvailable: toolSettingOn('agentRenderToolEnabled'),
    isSecretRequestAvailable: toolSettingOn('agentSecretToolEnabled'),
    isWorkflowAvailable: isWorkflowToolEnabled,
    hasProjectActions,
    instructionEntries: {
      put: (sessionID, directory, key, value) => openCodeSessionClient(directory)
        .experimental.session.instructions.entry.put({ sessionID, key, value }),
      remove: (sessionID, directory, key) => openCodeSessionClient(directory)
        .experimental.session.instructions.entry.remove({ sessionID, key }),
    },
  });
  return { ...runtime, isToolHost };
};
