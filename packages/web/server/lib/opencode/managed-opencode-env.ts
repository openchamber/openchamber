import { applyProviderEnvAliases } from './provider-env-aliases.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';
import { managedOpenCodeProxyEnv } from './managed-proxy-env.js';

const OPENCODE_CLIENT_NAME = 'openchamber';

export const prepareManagedOpenCodeEnv = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => {
  const child = { ...applyProviderEnvAliases(env), OPENCODE_CLIENT: OPENCODE_CLIENT_NAME };
  stripUiPasswordEnv(child);
  return child;
};

export const withManagedOpenCodeProxy = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({
  ...env,
  ...managedOpenCodeProxyEnv(env, { wrapperType: null }).env,
});
