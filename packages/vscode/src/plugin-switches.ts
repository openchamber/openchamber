import fs from 'node:fs';
import path from 'node:path';

import { writeFileAtomic } from '../../host-shared/lib/opencode/atomic-write.js';
import { appendManagedPolicies } from '../../host-shared/lib/opencode/managed-plugin-config.js';
import { SHELL_DESCRIPTION_PLUGIN } from '../../host-shared/lib/opencode/shell-description-plugin.js';
import { createPluginSwitchStore, type PluginSwitchRead } from '../../host-shared/lib/opencode/plugin-switches.js';

type PluginSwitchApplyResult = { updated: boolean; requiresManualRestart: boolean };

const switchFilePath = (directory: string): string => path.join(directory, 'plugin-switches.json');

const switchStore = (directory: string) => createPluginSwitchStore({ filePath: switchFilePath(directory) });

export const readPluginSwitches = (directory: string): PluginSwitchRead => switchStore(directory).read();

export const setPluginSwitch = (directory: string, resource: string, enabled: boolean): { changed: boolean } => (
  switchStore(directory).set(resource, enabled)
);

const writeShellDescriptionPlugin = (directory: string): string => {
  const pluginDirectory = path.join(directory, ...SHELL_DESCRIPTION_PLUGIN.directory);
  fs.mkdirSync(pluginDirectory, { recursive: true });
  for (const [name, content] of Object.entries(SHELL_DESCRIPTION_PLUGIN.files)) {
    writeFileAtomic(path.join(pluginDirectory, name), content);
  }
  return pluginDirectory;
};

type PluginSwitchApplyOptions = {
  userOwnsConfig: boolean;
};

export const applyPluginSwitchPolicies = (
  env: NodeJS.ProcessEnv,
  directory: string,
  { userOwnsConfig }: PluginSwitchApplyOptions,
): PluginSwitchApplyResult => {
  const policies = switchStore(directory).denials();
  if (userOwnsConfig) {
    if (policies.length > 0) {
      env.OPENCODE_CONFIG_CONTENT = appendManagedPolicies(env.OPENCODE_CONFIG_CONTENT, policies);
    }
    return { updated: false, requiresManualRestart: true };
  }

  const filePath = path.join(directory, 'opencode.managed.json');
  const plugins = [writeShellDescriptionPlugin(directory)];
  writeFileAtomic(filePath, `${JSON.stringify({ plugins, policies }, null, 2)}\n`);
  env.OPENCODE_CONFIG = filePath;
  return { updated: true, requiresManualRestart: false };
};
