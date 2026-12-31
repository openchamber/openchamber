import { join } from 'node:path';
import { getGitIdentityStore } from '../../git/identity-storage.js';
import { createManagedSshCredentialStore } from '../../git/ssh-credential-storage.js';
import { createGitHubAuthStore } from '../../github/auth.js';
import { createSourceControlAuthStore } from '../../source-control/auth-storage.js';
import { createAgentCommandAdapters } from './agents-commands.js';
import { createConfigSyncStore } from './config-values.js';
import { createDraftsAdapter } from './drafts.js';
import { createExtensionsAdapter } from './extensions.js';
import { createFoldersAdapter } from './folders.js';
import { createMagicPromptsAdapter } from './magic-prompts.js';
import { createMcpAdapter } from './mcp.js';
import { createMemorySyncAdapter } from './memory.js';
import { createNotesTodosSyncAdapters } from './notes.js';
import { createOpenCodeConfigAdapter } from './opencode-config.js';
import { createPlansSyncAdapter } from './plans.js';
import { createPluginsAdapter } from './plugins.js';
import { createProfileAdapter } from './profile.js';
import { createSecretsAdapter } from './secrets.js';
import { createSignInsAdapter } from './sign-ins.js';
import { createSkillCatalogsAdapter } from './skill-catalogs.js';
import { createSkillsAdapter } from './skills.js';
import { createSnippetsAdapter } from './snippets.js';
import { createSshKeysAdapter } from './ssh-keys.js';
import { createTasksSyncAdapter } from './tasks.js';
import { createThemesAdapter } from './themes.js';
import type { createAccountSyncAdapters as Create, AccountSyncAdapterFactory } from '../../../../contracts/lib/account-sync/adapters/index.js';
export type { AccountSyncAdapter, AccountSyncAdapterDevice, AccountSyncAdapterFactory } from '../../../../contracts/lib/account-sync/adapters/index.js';

const credentials: AccountSyncAdapterFactory = (services, { deviceId, incarnation, stagingKey, canUseSecrets }) => {
  const { homeDir: home, dataDir, openCodeConfigDir, watchCredentials } = services;
  const storage = (file: string) => ({ filePath: join(dataDir, file) });
  const sourceControl = createSourceControlAuthStore(storage('source-control-auth.json'));
  const config = createConfigSyncStore({ dataDir, home, file: join(openCodeConfigDir, 'opencode.json'),
    partition: `${incarnation}/${deviceId}`, canUseSecrets, stagingKey });
  return [
    createSecretsAdapter({ ...services, identities: getGitIdentityStore(), config, sourceControl }),
    createSshKeysAdapter({ home, dataDir, store: createManagedSshCredentialStore(storage('git-ssh-credentials.json')) }),
    createSignInsAdapter({ home, dataDir, deviceId, incarnation, watchCredentials, sourceControl,
      github: createGitHubAuthStore(storage('github-auth.json')) }),
    createOpenCodeConfigAdapter(config), createMcpAdapter(config),
  ];
};
const registry: AccountSyncAdapterFactory[] = [
  createProfileAdapter, createThemesAdapter, createMagicPromptsAdapter, createSnippetsAdapter,
  createAgentCommandAdapters, services => createSkillsAdapter(services), createPluginsAdapter, createSkillCatalogsAdapter,
  credentials, createMemorySyncAdapter, createNotesTodosSyncAdapters, createPlansSyncAdapter,
  (services, device) => createTasksSyncAdapter(services, device.previousDeviceIds),
  createExtensionsAdapter, (services, device) => createFoldersAdapter(services, device.keyspace), createDraftsAdapter,
];
export const createAccountSyncAdapters: typeof Create = (services, device) =>
  registry.flatMap(create => create(services, device));
