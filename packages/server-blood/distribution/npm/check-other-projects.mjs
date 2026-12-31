import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

async function exercise(root) {
  const load = name => import(pathToFileURL(resolve(root, `lib/${name}.js`)));
  const { createProjectIdFromPath: id } = await load('projects/project-id');
  const api = await load('settings/settings-projects');
  const { createSessionProjectRegistrar } = await load('settings/settings-session-project');
  const a = { path: '/a', id: 'legacy', addedAt: 1, lastOpenedAt: 22, iconImage: { updatedAt: 2 } };
  const b = { path: '/b', id: id('/b') };
  const c = { path: '/c', id: id('/c') };
  const changed = { ...a, addedAt: 12, lastOpenedAt: 0, iconImage: { updatedAt: 1 } };
  const sanitize = rows => rows?.map(row => row.path === '/alias' ? { ...row, path: b.path } : row);
  const merge = (current, projects, options) => {
    const next = {};
    api.mergePersistedProjects(current, next, { projects }, sanitize, options);
    return next;
  };
  const removed = merge({ projects: [a, b, c] }, [changed], { removedProjectIds: [id('/alias')] });
  assert.equal(removed.projects[0].iconImage, a.iconImage);
  assert.equal(removed.projects[1], c);
  assert.equal(removed.projectRemovalVersions[b.id], 1);
  const stale = merge(removed, [a, b, c], { projectAdditions: { [b.id]: 0 } });
  assert.equal(stale.projects.length, 2);
  const added = merge(stale, [b], { projectAdditions: { [b.id]: 1 } });
  const replaced = merge(added, [b], { projectAdditions: { [b.id]: 1 }, projectRemovals: { [b.id]: 1 } });
  assert.equal(replaced.projectRemovalVersions[b.id], 2);
  const writes = [];
  const register = createSessionProjectRegistrar({
    save: fn => fn(), sanitizeProjects: sanitize,
    settingsFileState: { readForWrite: async () => ({ missing: true, document: removed, revision: 6 }) },
    writeSettings: async (...args) => writes.push(args),
  });
  assert.equal(await register(() => a), a);
  const selected = await register(async () => b);
  assert.equal(writes.length, 1);
  assert.equal(writes[0][1], 6);
  const changes = api.readProjectMembershipChanges({
    removedProjectIds: [' a ', 'a', 1, '', 'x'.repeat(4097)],
    projectAdditions: { [b.id]: 0, [c.id]: -1, bad: 1 }, projectRemovals: { [b.id]: 2 },
  });
  return { removed, stale, added, replaced, selected, writes, changes, paths: api.projectMembershipPaths(changes),
    response: api.withProjectMembership({ projects: [a, b] }, replaced) };
}
assert.deepEqual(await exercise(process.argv[3]), await exercise(process.argv[2]));
console.log('Project deletion, stale additions, canonical aliases, membership and session writes match');
