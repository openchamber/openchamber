import { createServer } from 'node:http';
import { registerPluginRoutes, type PluginRouteDependencies } from '@openchamber/web/server/lib/opencode/plugin-routes.js';
import { createHmrStateRuntime } from '@openchamber/web/server/lib/opencode/hmr-state-runtime.js';
import { createOpenCodeWatcherRuntime, type OpenCodeWatcherDependencies } from '@openchamber/web/server/lib/opencode/watcher.js';
import { recoverManagedOpenCode } from '@openchamber/web/server/lib/opencode/managed-process-adoption.js';

declare const app: Parameters<typeof registerPluginRoutes>[0];
declare const routes: PluginRouteDependencies;
declare const watcher: OpenCodeWatcherDependencies;
declare const recovery: Parameters<typeof recoverManagedOpenCode>[0];
declare const state: Parameters<typeof createHmrStateRuntime>[0];
const registered: void = registerPluginRoutes(app, { ...routes, refreshPluginSwitches: async () => ({ updated: false }) });
const changed: { enabled: boolean; resource: string; changed: boolean } = routes.setPluginEntryEnabled('id', true, null, null);
const started: Promise<void> = createOpenCodeWatcherRuntime(watcher).start();
const adopted: Promise<boolean> = recoverManagedOpenCode(recovery);
const password: string | null = createHmrStateRuntime(state).getUserProvidedOpenCodePassword(createHmrStateRuntime(state).getOrCreateHmrState());
// @ts-expect-error A switch has to name its new state.
routes.setPluginEntryEnabled('id', 'on', null, null);
// @ts-expect-error The recovery registry is required.
recoverManagedOpenCode({ ...recovery, registry: undefined });
export { adopted, changed, createServer, password, registered, started };
