import { applyProviderEnvAliases } from './provider-env-aliases.js';
import { managedOpenCodeProxyEnv } from './managed-proxy-env.js';

const OPENCODE_CLIENT_NAME = 'openchamber';

export const prepareManagedOpenCodeEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...applyProviderEnvAliases(env),
  OPENCODE_CLIENT: OPENCODE_CLIENT_NAME,
});

export const withManagedOpenCodeProxy = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...env,
  ...managedOpenCodeProxyEnv(env, { wrapperType: null }).env,
});
