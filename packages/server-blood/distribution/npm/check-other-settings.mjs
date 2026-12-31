import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { resolve } from 'node:path';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/settings/${name}.js`)));
  const migration = await load('settings-document-migrations');
  const limits = await load('settings-session-limits');
  const { createProjectValidation } = await load('project-validation');
  const { createCanonicalPaths, createServerCanonicalPaths } = await load('canonical-paths');
  const serverPaths = createServerCanonicalPaths();
  await serverPaths.refresh([root]);
  assert.equal(serverPaths.of(root), await fs.realpath(root));
  const reads = [];
  let unavailable = false;
  const paths = createCanonicalPaths({
    path: path.win32, platform: 'win32',
    realpath: async file => `C:\\team\\${file}`,
    checkDirectory: async () => unavailable ? 'unreachable' : 'available',
    readdir: async dir => {
      reads.push(dir);
      return dir === 'C:\\' ? ['Team'] : ['Foo', 'foo', 'BAR'];
    },
  });
  await Promise.all([paths.refresh(['foo', 'bar', 'foo']), paths.refresh(['bar'])]);
  assert.equal(paths.of('foo'), 'C:\\Team\\foo');
  assert.equal(paths.of('bar'), 'C:\\Team\\BAR');
  unavailable = true;
  await paths.refresh(['foo']);
  assert.equal(paths.of('foo'), 'C:\\Team\\foo');
  assert.deepEqual(reads, ['C:\\', 'C:\\Team']);
  const project = { path: root };
  const validated = await createProjectValidation(fs)([project]);
  assert.equal(validated[0], project);
  const migrations = [{}, { approvedDirectories: [] }, { agentControlToolEnabled: false },
    { agentControlToolEnabled: false, agentScheduleToolEnabled: true },
    { approvedDirectories: ['path'], gitChangesViewMode: 'tree', agentControlToolEnabled: false },
  ].flatMap(input => Object.values(migration).map(fn => {
    const result = fn(Object.freeze(input));
    assert.equal(result.settings === input, !result.changed);
    return result;
  }));
  const thresholds = [0, null, 0.1, true, '5', 1, 1.75, 5, 20, 200, 201, 3600, 3601, NaN, Infinity].map(value => {
    const settings = { sessionGoalEnabled: true, sessionGoalDefaultBudget: value,
      sessionGoalMaxAutoTurns: value, sessionGoalAuditTimeout: 'custom', sessionGoalAuditTimeoutSeconds: value,
      sessionCostWarnThreshold: value, sessionCostCriticalThreshold: 5 };
    const cleaned = {};
    limits.sanitizeSessionLimitSettings(settings, cleaned);
    limits.keepOrderedSessionCostAmounts({ sessionCostWarnThreshold: 3 }, settings);
    return [settings, cleaned, limits.isStoredFractionalGoalBudget('sessionGoalDefaultBudget', value)];
  });
  return { migrations, thresholds };
}

assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Settings migration identity, thresholds, budgets and project handles match');
