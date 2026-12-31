import { strict as assert } from 'node:assert';
import { createRequire } from 'node:module';
import * as opencode from '@openchamber/web/server/lib/opencode/routes.js';
import * as skill from '@openchamber/web/server/lib/opencode/skill-routes.js';

const load = createRequire(import.meta.url);
const { registerOpenCodeRoutes } = opencode;
const { registerSkillRoutes } = skill;
assert.deepEqual([...Object.keys(opencode), ...Object.keys(skill)], ['registerOpenCodeRoutes', 'registerSkillRoutes']);
for (const register of [registerOpenCodeRoutes, registerSkillRoutes]) assert.equal(register.length, 2);
assert.equal(load('@openchamber/web/server/lib/opencode/routes.js').registerOpenCodeRoutes, registerOpenCodeRoutes);
assert.equal(load('@openchamber/web/server/lib/opencode/skill-routes.js').registerSkillRoutes, registerSkillRoutes);
console.log('Core routes: 2 exports across 2 paths');

interface Settings { opencodeBinary?: string; theme: string }
interface SettingsView { theme: string }
type OpenCodeDependencies = opencode.OpenCodeRouteDependencies<Settings, SettingsView>;
type SkillDependencies = Parameters<typeof skill.registerSkillRoutes>[1];

export function useRoutes(app: Parameters<typeof skill.registerSkillRoutes>[0], dependencies: OpenCodeDependencies, skills: SkillDependencies) {
  opencode.registerOpenCodeRoutes(app, { ...dependencies, formatSettingsResponse: ({ theme }) => ({ theme }) });
  opencode.registerOpenCodeRoutes(app, { ...dependencies,
    // @ts-expect-error Settings are always read asynchronously.
    readSettingsFromDiskMigrated: () => ({ theme: 'dark' }),
  });
  skill.registerSkillRoutes(app, { ...skills, getOpenCodePort: () => null, resolveSourceControlAccount: async () => null });
  // @ts-expect-error The credential resolver and directory lookups are required.
  skill.registerSkillRoutes(app, { getOpenCodePort: () => null });
}
