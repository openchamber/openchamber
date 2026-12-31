import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import * as agents from '@openchamber/web/server/lib/opencode/agents.js';
import * as commands from '@openchamber/web/server/lib/opencode/commands.js';
import * as catalog from '@openchamber/web/server/lib/opencode/catalog-installation.js';
import * as routes from '@openchamber/web/server/lib/opencode/config-entity-routes.js';
import * as behavior from '@openchamber/web/server/lib/opencode/behavior-config-routes.js';
import * as managed from '@openchamber/web/server/lib/opencode/managed-config-file.js';
import { retireClaudePlugin } from '@openchamber/web/server/lib/opencode/retired-plugins.js';
import { MANAGED_CONFIG_FILE_NAME } from '@openchamber/web/server/lib/opencode/instance-dir.js';

const load = createRequire(import.meta.url);
const modules = {agents, commands, 'catalog-installation':catalog, 'config-entity-routes':routes,
  'behavior-config-routes':behavior, 'managed-config-file':managed};
let count = 0;
for (const [name,api] of Object.entries(modules)) {
  const path = `@openchamber/web/server/lib/opencode/${name}.js`;
  const loaded = name === 'managed-config-file' ? await import(import.meta.resolve(path)) : load(path);
  for (const [key,value] of Object.entries(api)) {
    assert.equal(loaded[key],value);
    assert.equal((await import(path))[key],value);
    count++;
  }
}
assert.equal(count,20);
assert.equal(managed.retireClaudePlugin,retireClaudePlugin);
assert.equal(managed.MANAGED_CONFIG_FILE_NAME,MANAGED_CONFIG_FILE_NAME);
console.log(`Config: ${count} exports across ${Object.keys(modules).length} paths`);

export function useConfig(app: Parameters<typeof routes.registerConfigEntityRoutes>[0],
  deps: routes.ConfigEntityRouteDependencies<{body:string}>, client: Parameters<typeof behavior.registerBehaviorConfigRoutes>[2],
  options: managed.ManagedConfigDependencies) {
  const cache: agents.AgentLookupCache = {userAgentIndexByName:new Map(),userAgentIndexReady:false};
  const record: agents.AgentConfig = agents.getAgentConfig('fixture',null,cache);
  const source: commands.CommandConfig = commands.getCommandConfig('fixture',null);
  const id: string | null = catalog.checkedInstallationId(null,null);
  const result = agents.updateAgent('fixture',{},null,{overrideRevision:record.revision});
  const path: string | null = result.path;
  routes.registerConfigEntityRoutes(app,{...deps,...agents,...commands});
  behavior.registerBehaviorConfigRoutes(app,deps.resolveProjectDirectory,client);
  const pending: Promise<{updated:boolean}> = managed.createManagedConfigRuntime(options).refreshManagedConfigFile();
  return {path,source,id,pending};
}
