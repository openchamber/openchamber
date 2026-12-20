import path from 'node:path';

import { createManagedSshCredentialStore } from '../../git/ssh-credential-storage.js';
import { getGitIdentityStore } from '../../git/identity-storage.js';
import { createGitHubAuthStore } from '../../github/auth.js';
import { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import type { SyncAdapter } from '../contracts.js';
import { createProfileAdapter } from './profile.js';
import { createConfigSyncStore } from './config-values.js';
import { createMcpAdapter } from './mcp.js';
import { createOpenCodeConfigAdapter } from './opencode-config.js';
import { createSecretsAdapter } from './secrets.js';
import { createSignInsAdapter, type SignInsAdapter } from './sign-ins.js';
import { createSshKeysAdapter } from './ssh-keys.js';
import { createDraftsAdapter } from './drafts.js';
import { createFoldersAdapter } from './folders.js';
import type { AccountSyncServices } from './services.js';
import { createAgentCommandAdapters } from './agents-commands.js';
import { createMagicPromptsAdapter } from './magic-prompts.js';
import { createPluginsAdapter } from './plugins.js';
import { createSkillCatalogsAdapter } from './skill-catalogs.js';
import { createSkillsAdapter } from './skills.js';
import { createSnippetsAdapter } from './snippets.js';
import { createThemesAdapter } from './themes.js';
import { createMemorySyncAdapter } from './memory.js';
import { createNotesTodosSyncAdapters } from './notes.js';
import { createPlansSyncAdapter } from './plans.js';
import { createTasksSyncAdapter } from './tasks.js';
import { createExtensionsAdapter } from './extensions.js';

export type AccountSyncAdapter = SyncAdapter & { machineBound?: () => string[]; missing?: SignInsAdapter['missing']; release?: () => void };
export type AccountSyncAdapterDevice = { deviceId: string; previousDeviceIds: string[]; keyspace: string; incarnation: string; stagingKey: Uint8Array; canUseSecrets: () => boolean };
export type AccountSyncAdapterFactory = (services: AccountSyncServices, device: AccountSyncAdapterDevice) => AccountSyncAdapter | AccountSyncAdapter[];

const secrets: AccountSyncAdapterFactory = (services, device) => {
  const { dataDir, homeDir: home, openCodeConfigDir } = services;
  const sourceControl = createSourceControlAuthStore({ filePath: path.join(dataDir, 'source-control-auth.json') });
  const config = createConfigSyncStore({
    file: path.join(openCodeConfigDir, 'opencode.json'), dataDir, home,
    partition: `${device.incarnation}/${device.deviceId}`, stagingKey: device.stagingKey, canUseSecrets: device.canUseSecrets,
  });
  return [
    createSecretsAdapter({ ...services, sourceControl, config, identities: getGitIdentityStore() }),
    createSshKeysAdapter({ dataDir, home, store: createManagedSshCredentialStore({ filePath: path.join(dataDir, 'git-ssh-credentials.json') }) }),
    createSignInsAdapter({ dataDir, home, deviceId: device.deviceId, incarnation: device.incarnation, sourceControl,
      watchCredentials: services.watchCredentials, github: createGitHubAuthStore({ filePath: path.join(dataDir, 'github-auth.json') }) }),
    createOpenCodeConfigAdapter(config),
    createMcpAdapter(config),
  ];
};
const factories: AccountSyncAdapterFactory[] = [
  createProfileAdapter,
  createThemesAdapter,
  createMagicPromptsAdapter,
  createSnippetsAdapter,
  createAgentCommandAdapters,
  (services) => createSkillsAdapter(services),
  createPluginsAdapter,
  createSkillCatalogsAdapter,
  secrets,
  createMemorySyncAdapter,
  createNotesTodosSyncAdapters,
  createPlansSyncAdapter,
  (services, device) => createTasksSyncAdapter(services, device.previousDeviceIds),
  createExtensionsAdapter,
  (services, device) => createFoldersAdapter(services, device.keyspace),
  createDraftsAdapter,
];

export const createAccountSyncAdapters = (services: AccountSyncServices, device: AccountSyncAdapterDevice): AccountSyncAdapter[] =>
  factories.flatMap((factory) => factory(services, device));
