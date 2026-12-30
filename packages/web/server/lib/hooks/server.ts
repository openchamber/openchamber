import { spawn } from 'node:child_process';
import * as fsPromises from 'node:fs/promises';
import path from 'node:path';
import type { EnvironmentRuntime } from '../environment/runtime.js';
import { probeRepository } from '../git/index.js';
import { primaryWorktreeRootFromGitDir } from '../git/repository-root.js';
import type { Application, ExpressFactory } from '../shared/http-contracts.js';
import { registerHookCallbackRoute, registerHooksRoutes, type HookCallbackRouteDependencies } from './routes.js';
import { createHookRunner } from './runner.js';
import { createHooksRuntime, type HookRuntimeDependencies } from './runtime.js';

type ServerHooksOptions = Pick<HookRuntimeDependencies, 'dataDir' | 'projectConfigRuntime' | 'listProjects'>
  & Pick<HookCallbackRouteDependencies, 'updateSessionMetadata'>;

const resolveRoots = async (directory: string) => {
  const probe = await probeRepository(directory, { strict: true });
  if (!probe.isRepository) return { primaryRoot: directory, checkoutRoot: directory };
  if (!probe.repoRoot || !probe.gitDirectory) throw new Error('Cannot resolve the hook checkout');
  const primary = primaryWorktreeRootFromGitDir(probe.gitDirectory.split(path.sep).join('/'));
  return { primaryRoot: primary ? path.resolve(primary) : probe.repoRoot, checkoutRoot: probe.repoRoot };
};

export function createServerHooks(options: ServerHooksOptions, { agentShellVariableNames }: Pick<EnvironmentRuntime, 'agentShellVariableNames'>) {
  const runtime = createHooksRuntime({ ...options, fsPromises, path, resolveRoots });
  const runner = createHookRunner({ spawn, agentShellVariableNames });

  return {
    registerRoutes(app: Application, express: ExpressFactory, authorizeRequest: HookCallbackRouteDependencies['authorizeRequest']) {
      registerHookCallbackRoute(app, express, { authorizeRequest, runtime, runner, updateSessionMetadata: options.updateSessionMetadata });
    },
    registerSettings(app: Application) {
      registerHooksRoutes(app, { runtime });
    },
  };
}
