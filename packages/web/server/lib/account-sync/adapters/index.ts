import type { SyncAdapter } from '../contracts.js';
import { createProfileAdapter } from './profile.js';
import type { AccountSyncServices } from './services.js';
import { createAgentCommandAdapters } from './agents-commands.js';
import { createMagicPromptsAdapter } from './magic-prompts.js';
import { createPluginsAdapter } from './plugins.js';
import { createSkillCatalogsAdapter } from './skill-catalogs.js';
import { createSkillsAdapter } from './skills.js';
import { createSnippetsAdapter } from './snippets.js';
import { createThemesAdapter } from './themes.js';

export type AccountSyncAdapterFactory = (services: AccountSyncServices) => SyncAdapter | SyncAdapter[];

const factories: AccountSyncAdapterFactory[] = [
  createProfileAdapter,
  createThemesAdapter,
  createMagicPromptsAdapter,
  createSnippetsAdapter,
  createAgentCommandAdapters,
  createSkillsAdapter,
  createPluginsAdapter,
  createSkillCatalogsAdapter,
];

export const createAccountSyncAdapters = (services: AccountSyncServices): SyncAdapter[] =>
  factories.flatMap((factory) => factory(services));
