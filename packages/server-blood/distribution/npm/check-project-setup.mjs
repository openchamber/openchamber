import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [consumer, reference] = process.argv.slice(2);
const require = createRequire(path.resolve(consumer, 'consumer.mjs'));
async function exercise(file) {
  const load = name => import(pathToFileURL(file(`lib/projects/${name}.js`)));
  const api = await load('project-setup');
  const { createPersonalSetupStorage } = await load('personal-setup-storage');
  const action = { id: 'a', name: 'Test', command: ' run ', platforms: [' LINUX ', 'linux', 'other'], runIn: 'parent' };
  const draft = { name: 'next', type: 'command' };
  const input = {
    version: 1, setupWorktree: ['init'], setupWorktreeWait: false, teardownWorktree: ['clean'],
    projectActions: [null, action, { ...action, id: 'b' }, action],
    plansDir: './a//b\\plans', draftStarters: [draft, draft], ['__proto__']: { preserved: true },
  };
  const read = api.parseSharedProjectConfig(JSON.stringify(input));
  assert.equal(read.status, 'ok');
  assert.equal(api.sharedPlansDirOf(read), 'a/b/plans');
  assert(api.isActionForPlatform(read.config.projectActions[0], api.actionPlatformOf('linux')));
  const serialized = api.serializeSharedProjectConfig(read.config, read.document);
  assert(Object.hasOwn(JSON.parse(serialized), '__proto__'));
  const hash = api.sharedTrustHashOf(read.config);
  assert.equal(hash, api.sharedTrustHashOf({ ...read.config, projectActions: read.config.projectActions.toReversed() }));
  const stored = api.projectSetupPatchToStored({ setupWorktreeMode: 'replace', projectActions: [action],
    setupWorktree: ['local'], projectActionsPrimaryId: ' a ', draftStarters: [draft], notesTodosInRepository: true });
  const personal = api.projectSetupViewOf({ ...stored, sharedTrust: { hash, trustedAt: 123 } });
  const merged = api.mergeProjectSetup(personal, read);
  assert.equal(merged.personal, personal);
  assert.equal(merged.setupWorktree, personal.setupWorktree);
  assert(merged.trust.trusted);
  assert.equal(api.sanitizeSetupCommands(Array(70).fill('go')).length, 50);
  assert.equal(api.sanitizeProjectActions([{ ...action, name: 'a'.repeat(79) + '💡' }])[0].name.length, 80);
  const invalid = api.parseSharedProjectConfig('{"version":1,"plansDir":"../outside"}');
  assert.throws(() => api.sharedPlansDirOf(invalid), { code: 'shared_config_invalid' });
  assert.throws(() => api.applySharedProjectSetupPatch(read.config, { plansDir: 'C:\\private' }), api.isProjectSetupValidationError);
  const locks = [];
  const writes = new Map();
  let checkout = { ...stored, preserve: true };
  const storage = createPersonalSetupStorage({
    path, projectsDirPath: '/settings', storageIdOf: id => id, sanitizeProjectID: id => id,
    withFileWriteLock: async (key, _file, run) => { locks.push(key); return run(); },
    withProjectWriteLock: async (id, run) => { locks.push(id); return run(); },
    readJsonDocumentIfPresent: async file => writes.get(file) ?? null,
    writeJsonDocumentAtomic: async (file, doc) => writes.set(file, doc),
    readCheckoutDocument: async () => checkout, writeCheckoutDocument: async (_id, doc) => { checkout = doc; },
  });
  await storage.writeSetupOfStorage('dest', { 'setup-worktree': ['first'], projectActions: [{ ...action, name: 'target' }] });
  await storage.adoptPersonalSetup({ projectID: 'p', sourceStorageID: 'src', targetStorageID: 'dest' });
  assert.deepEqual(checkout, { notesTodosInRepository: true, preserve: true });
  assert.deepEqual(locks, ['setup:dest', 'setup:src', 'p']);
  const saved = await storage.readSetup('dest');
  assert.deepEqual(saved.document['setup-worktree'], ['first', 'local']);
  assert.equal(saved.document.projectActions[0].name, 'target');
  return { serialized, merged, invalid, saved, writes };
}
assert.deepEqual(await exercise(path => require.resolve(`@openchamber/web/server/${path}`)), await exercise(path => pathToReference(path)));
function pathToReference(file) { return path.resolve(reference, file); }
console.log('Project setup platform, trust hash, retained fields, UTF-16 limits and checkout migration match');
