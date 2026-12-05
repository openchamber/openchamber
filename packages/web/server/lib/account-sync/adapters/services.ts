import type { createAgentMemoryRuntime } from '../../agent-memory/runtime.js';
import type { createEnvironmentStore } from '../../environment/store.js';
import type { createProjectContextRuntime } from '../../project-context/runtime.js';
import type { ProjectIdentityRuntime } from '../../project-identity/runtime.js';
import type { createSettingsRuntime } from '../../settings/settings-runtime.js';

export type AccountSyncServices = {
  dataDir: string;
  homeDir: string;
  openCodeConfigDir: string;
  settingsRuntime: ReturnType<typeof createSettingsRuntime>;
  projectIdentityRuntime: ProjectIdentityRuntime;
  projectContextRuntime: ReturnType<typeof createProjectContextRuntime>;
  agentMemoryRuntime: ReturnType<typeof createAgentMemoryRuntime>;
  environmentStore: ReturnType<typeof createEnvironmentStore>;
};
