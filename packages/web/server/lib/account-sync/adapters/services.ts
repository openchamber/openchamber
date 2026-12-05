import type { createAgentMemoryRuntime } from '../../agent-memory/runtime.js';
import type { createEnvironmentStore } from '../../environment/store.js';
import type { createProjectContextRuntime } from '../../project-context/runtime.js';
import type { ProjectIdentityRuntime } from '../../project-identity/runtime.js';
import type { createSettingsRuntime } from '../../settings/settings-runtime.js';
import type { createThemeRuntime } from '../../appearance/theme-runtime.js';
import type { createMagicPromptRuntime } from '../../magic-prompts/runtime.js';
import type { createPluginSwitchStore } from '../../opencode/plugin-switches.js';
import type { DirtyHint } from '../contracts.js';

export type AccountSyncServices = {
  dataDir: string;
  homeDir: string;
  openCodeConfigDir: string;
  settingsRuntime: ReturnType<typeof createSettingsRuntime>;
  projectIdentityRuntime: ProjectIdentityRuntime;
  projectContextRuntime: ReturnType<typeof createProjectContextRuntime>;
  agentMemoryRuntime: ReturnType<typeof createAgentMemoryRuntime>;
  environmentStore: ReturnType<typeof createEnvironmentStore>;
  themeRuntime: ReturnType<typeof createThemeRuntime>;
  magicPromptRuntime: ReturnType<typeof createMagicPromptRuntime>;
  pluginSwitchStore: ReturnType<typeof createPluginSwitchStore>;
  refreshPluginSwitches: () => Promise<void>;
  watchCredentials: (notify: (hint?: DirtyHint) => void) => () => void;
};
