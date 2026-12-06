import { configureGitEnvironment } from '../git/service.js';
import { configureClaudeCredentialEnvironment } from '../quota/providers/claude/auth.js';
import { createEnvironmentRuntime } from './runtime.js';
import { registerAgentShellEnvironmentRoute } from './agent-shell.js';
import { createStorePowerShellFallback } from './store-powershell.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';

export const composeEnvironmentRuntime = (options: Parameters<typeof createEnvironmentRuntime>[0], powerShellOptions: Parameters<typeof createStorePowerShellFallback>[0]) => {
  const runtime = createEnvironmentRuntime(options);
  const storePowerShell = createStorePowerShellFallback(powerShellOptions);
  configureGitEnvironment(runtime);
  configureClaudeCredentialEnvironment(() => runtime.forClaudeQuota());
  const registerRoutes = (app: Application, express: Pick<ExpressFactory, 'json'>, authorizeRequest: (req: Pick<Request, 'socket' | 'headers'>) => boolean) => {
    registerAgentShellEnvironmentRoute(app, express, { authorizeRequest, runtime, storePowerShell });
  };
  return { ...runtime, registerRoutes };
};
