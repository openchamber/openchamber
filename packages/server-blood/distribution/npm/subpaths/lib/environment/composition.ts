import { configureGitEnvironment } from '../git/service.js';
import { configureClaudeCredentialEnvironment } from '../quota/providers/claude/auth.js';
import { registerAgentShellEnvironmentRoute } from './agent-shell.js';
import { createEnvironmentRuntime } from './runtime.js';
import { createStorePowerShellFallback } from './store-powershell.js';
import type * as API from '../../../contracts/lib/environment/composition.js';

export const composeEnvironmentRuntime: typeof API.composeEnvironmentRuntime = (options, powerShellOptions) => {
  const runtime = createEnvironmentRuntime(options);
  const storePowerShell = createStorePowerShellFallback(powerShellOptions);
  configureGitEnvironment(runtime);
  configureClaudeCredentialEnvironment(() => runtime.forClaudeQuota());
  return { ...runtime, registerRoutes(app, express, authorizeRequest) {
    registerAgentShellEnvironmentRoute(app, express, { authorizeRequest, runtime, storePowerShell });
  } };
};
