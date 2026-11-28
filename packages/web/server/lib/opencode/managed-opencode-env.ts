import { applyProviderEnvAliases } from './provider-env-aliases.js';
import { seedVexonProviders } from './vexon-providers.js';

const OPENCODE_CLIENT_NAME = 'openchamber';

export const prepareManagedOpenCodeEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => (seedVexonProviders(), {
  ...applyProviderEnvAliases(env),
  OPENCODE_CLIENT: OPENCODE_CLIENT_NAME,
});
