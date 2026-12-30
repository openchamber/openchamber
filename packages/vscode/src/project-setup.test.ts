import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  ProjectSetupValidationError,
  mergeProjectSetup,
  normalizePlansDir,
  parseSharedProjectConfig,
  personalProjectSetupOf,
  projectSetupPatchToStored,
  sanitizeDraftStarters,
  sanitizeProjectActions,
  sanitizeSetupCommands,
  sharedTrustHashOf,
  type PersonalProjectSetup,
} from './project-setup';
import { createProjectSetupStore, handleProjectSetupBridgeMessage, projectConfigFileStemOf, projectPathFromId } from './bridge-project-setup-runtime';

const emptyPersonal: PersonalProjectSetup = {
  setupWorktree: [],
  setupWorktreeWait: null,
  setupWorktreeMode: 'append',
  teardownWorktree: [],
  createWorktreeCommand: '',
  projectActions: [],
  projectActionsPrimaryId: null,
  draftStarters: [],
  hiddenSharedActionIds: [],
  sharedTrust: null,
  notesTodosInRepository: false,
};

const projectIdFor = (projectPath: string): string => `path_${Buffer.from(projectPath, 'utf8').toString('base64url')}`;

describe('project setup sanitizers', () => {
  test('keeps only non-empty trimmed setup commands', () => {
    assert.deepEqual(sanitizeSetupCommands([' bun install ', '', 42, '\n']), ['bun install']);
    assert.deepEqual(sanitizeSetupCommands('bun install'), []);
  });

  test('drops incomplete actions and duplicate ids, keeps only set optional fields', () => {
    assert.deepEqual(sanitizeProjectActions([
      { id: 'a', name: 'Dev', command: 'bun run dev', runIn: 'parent', platforms: ['macos', 'plan9'], icon: '' },
      { id: 'a', name: 'Again', command: 'x' },
      { id: '', name: 'No id', command: 'x' },
      { id: 'b', name: 'B', command: 'x', runIn: 'worktree' },
    ]), [
      { id: 'a', name: 'Dev', command: 'bun run dev', icon: null, platforms: ['macos'], runIn: 'parent' },
      { id: 'b', name: 'B', command: 'x', icon: null },
    ]);
  });

  test('dedupes draft starters by type and name', () => {
    assert.deepEqual(sanitizeDraftStarters([
      { type: 'skill', name: 'triage-prs' },
      { type: 'skill', name: 'triage-prs' },
      { type: 'agent', name: 'nope' },
    ]), [{ type: 'skill', name: 'triage-prs' }]);
  });

  test('builds the personal view from on-disk keys and nulls a dangling primary action', () => {
    assert.deepEqual(personalProjectSetupOf({
      'setup-worktree': ['bun install'],
      'setup-worktree-wait': true,
      setupWorktreeMode: 'replace',
      teardownWorktree: [' docker compose down ', ''],
      createWorktreeCommand: ' git parhel add "$WORKTREE_PATH" ',
      projectActions: [{ id: 'a', name: 'A', command: 'x' }],
      projectActionsPrimaryId: 'missing',
      hiddenSharedActionIds: ['dev', 'dev', 3],
      notesTodosInRepository: true,
    }), {
      setupWorktree: ['bun install'],
      setupWorktreeWait: true,
      setupWorktreeMode: 'replace',
      teardownWorktree: ['docker compose down'],
      createWorktreeCommand: 'git parhel add "$WORKTREE_PATH"',
      projectActions: [{ id: 'a', name: 'A', command: 'x', icon: null }],
      projectActionsPrimaryId: null,
      draftStarters: [],
      hiddenSharedActionIds: ['dev'],
      sharedTrust: null,
      notesTodosInRepository: true,
    });
    assert.deepEqual(personalProjectSetupOf(null), emptyPersonal);
  });

  test('parses a shared file and refuses a broken one', () => {
    const ok = parseSharedProjectConfig(JSON.stringify({ version: 1, setupWorktree: ['bun install'], plansDir: 'docs/plans' }));
    assert.equal(ok.status, 'ok');
    if (ok.status === 'ok') {
      assert.deepEqual(ok.config, { setupWorktree: ['bun install'], setupWorktreeWait: null, teardownWorktree: [], projectActions: [], draftStarters: [], plansDir: 'docs/plans' });
    }
    assert.equal(parseSharedProjectConfig('{ nope').status, 'invalid');
    assert.equal(parseSharedProjectConfig('{"version":1,"teardownWorktree":"docker compose down"}').status, 'invalid');
    assert.equal(parseSharedProjectConfig('{"version":2}').status, 'invalid');
    assert.equal(parseSharedProjectConfig('{"version":1,"plansDir":"../x"}').status, 'invalid');
    assert.equal(normalizePlansDir('./docs/plans/'), 'docs/plans');
    assert.equal(normalizePlansDir('/abs'), null);
  });

  test('merges shared and personal by the agreed rules', () => {
    const merged = mergeProjectSetup({
      ...emptyPersonal,
      setupWorktree: ['mine'],
      setupWorktreeMode: 'replace',
      teardownWorktree: ['my stop'],
      projectActions: [{ id: 'test', name: 'My test', command: 'x', icon: null }],
      hiddenSharedActionIds: ['lint'],
      draftStarters: [{ type: 'command', name: 'both' }, { type: 'command', name: 'mine' }],
    }, {
      status: 'ok',
      document: {},
      config: {
        setupWorktree: ['bun install'],
        setupWorktreeWait: true,
        teardownWorktree: ['docker compose down'],
        projectActions: [
          { id: 'dev', name: 'Dev', command: 'd', icon: null },
          { id: 'test', name: 'Test', command: 't', icon: null },
          { id: 'lint', name: 'Lint', command: 'l', icon: null },
        ],
        draftStarters: [{ type: 'command', name: 'both' }],
        plansDir: null,
      },
    });
    assert.deepEqual(merged.setupWorktree, ['mine']);
    // "Only my setup commands" leaves the team's teardown in.
    assert.deepEqual(merged.teardownWorktree, ['docker compose down', 'my stop']);
    assert.equal(merged.setupWorktreeWait, true);
    assert.deepEqual(merged.projectActions.map((action) => `${action.id}:${action.source}`), ['dev:shared', 'test:personal']);
    assert.deepEqual(merged.draftStarters.map((starter) => `${starter.name}:${starter.source}`), ['both:shared', 'mine:personal']);
    assert.equal(merged.trust.trusted, false);
    assert.match(merged.trust.hash ?? '', /^sha256:/);
  });

  test('trusts only the recorded hash and nothing when nothing executes', () => {
    const shared = { setupWorktree: ['bun install'], setupWorktreeWait: null, teardownWorktree: [], projectActions: [], draftStarters: [], plansDir: null };
    const hash = sharedTrustHashOf(shared);
    assert.notEqual(sharedTrustHashOf({ ...shared, teardownWorktree: ['docker compose down'] }), hash);
    assert.match(sharedTrustHashOf({ ...shared, setupWorktree: [], teardownWorktree: ['docker compose down'] }) ?? '', /^sha256:/);
    assert.equal(mergeProjectSetup({ ...emptyPersonal, sharedTrust: { hash: hash ?? '', trustedAt: 1 } }, { status: 'ok', config: shared, document: {} }).trust.trusted, true);
    assert.equal(mergeProjectSetup({ ...emptyPersonal, sharedTrust: { hash: 'sha256:old', trustedAt: 1 } }, { status: 'ok', config: shared, document: {} }).trust.trusted, false);
    assert.deepEqual(mergeProjectSetup(emptyPersonal, { status: 'missing' }).trust, { hash: null, trusted: true });
    assert.equal(sharedTrustHashOf({ ...shared, setupWorktree: [] }), null);
    assert.deepEqual(projectSetupPatchToStored({ sharedTrustHash: null }), { sharedTrust: undefined });
    assert.throws(() => projectSetupPatchToStored({ sharedTrustHash: '' }), ProjectSetupValidationError);
  });

  test('rejects wrongly shaped patch keys', () => {
    assert.throws(() => projectSetupPatchToStored({ setupWorktree: 'x' }), ProjectSetupValidationError);
    assert.throws(() => projectSetupPatchToStored(null), ProjectSetupValidationError);
    assert.deepEqual(projectSetupPatchToStored({ projectActionsPrimaryId: null }), { projectActionsPrimaryId: undefined });
    assert.deepEqual(projectSetupPatchToStored({ notesTodosInRepository: true }), { notesTodosInRepository: true });
    assert.deepEqual(projectSetupPatchToStored({ notesTodosInRepository: false }), { notesTodosInRepository: undefined });
    assert.throws(() => projectSetupPatchToStored({ notesTodosInRepository: 'yes' }), ProjectSetupValidationError);
  });
});

describe('project setup bridge', () => {
  const withStore = async (run: (store: ReturnType<typeof createProjectSetupStore>, dir: string) => Promise<void>) => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-project-setup-'));
    try {
      await run(createProjectSetupStore(dir), dir);
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  };

  test('stores a project whose id is too long for a file name under a bounded name', async () => {
    await withStore(async (store, dir) => {
      const projectId = projectIdFor(`/private/tmp/${'segment-'.repeat(20)}/demo`);
      assert.ok(projectId.length > 240);
      const stem = projectConfigFileStemOf(projectId);
      assert.ok(stem.startsWith('path_sha256_'));
      assert.ok(stem.length < 100);
      assert.equal(projectConfigFileStemOf('path_short'), 'path_short');

      const view = await store.update(projectId, { setupWorktree: ['bun install'] });
      assert.deepEqual(view.setupWorktree, ['bun install']);
      const raw = JSON.parse(await fs.promises.readFile(path.join(dir, stem, 'setup.json'), 'utf8'));
      assert.deepEqual(raw['setup-worktree'], ['bun install']);
      assert.deepEqual((await store.read(projectId)).setupWorktree, ['bun install']);
    });
  });

  test('reads a long id from its pre-bound file name and moves it on the next write', async () => {
    await withStore(async (store, dir) => {
      const projectId = `path_${'a'.repeat(200)}`;
      const legacyPath = path.join(dir, `${projectId}.json`);
      const currentPath = path.join(dir, `${projectConfigFileStemOf(projectId)}.json`);
      assert.notEqual(currentPath, legacyPath);
      await fs.promises.writeFile(legacyPath, JSON.stringify({ version: 1, scheduledTasks: [{ id: 'keep' }], 'setup-worktree': ['bun install'] }));

      assert.deepEqual((await store.read(projectId)).setupWorktree, ['bun install']);

      const updated = await store.update(projectId, { projectActions: [{ id: 'a1', name: 'Run', command: 'bun run dev' }] });
      assert.deepEqual(updated.setupWorktree, ['bun install']);
      const raw = JSON.parse(await fs.promises.readFile(currentPath, 'utf8'));
      assert.deepEqual(raw, { version: 1, scheduledTasks: [{ id: 'keep' }] });
      const setup = JSON.parse(await fs.promises.readFile(path.join(dir, projectConfigFileStemOf(projectId), 'setup.json'), 'utf8'));
      assert.deepEqual(setup['setup-worktree'], ['bun install']);
      assert.equal(setup.projectActions.length, 1);
      await assert.rejects(fs.promises.readFile(legacyPath, 'utf8'), { code: 'ENOENT' });
    });
  });

  test('round-trips a patch through the bridge and preserves foreign keys', async () => {
    await withStore(async (store, dir) => {
      await fs.promises.writeFile(path.join(dir, 'project-a.json'), JSON.stringify({
        version: 1,
        scheduledTasks: [{ id: 'keep' }],
        'setup-worktree': ['old'],
      }));
      // The bridge reads shared config from this path, so a fixed one could be a real checkout.
      const projectPath = path.join(dir, 'repo');

      const updated = await handleProjectSetupBridgeMessage(
        { id: '1', type: 'api:project-setup:update', payload: { projectId: 'project-a', patch: { setupWorktree: ['bun install'], projectPath } } },
        store,
      );
      assert.equal(updated?.success, true);
      const view = updated?.data as { setupWorktree: string[]; setupWorktreeWait: boolean; shared: { status: string } };
      assert.deepEqual(view.setupWorktree, ['bun install']);
      assert.equal(view.setupWorktreeWait, false);
      assert.equal(view.shared.status, 'missing');

      const raw = JSON.parse(await fs.promises.readFile(path.join(dir, 'project-a.json'), 'utf8'));
      assert.deepEqual(raw, { version: 1, scheduledTasks: [{ id: 'keep' }] });
      const setup = JSON.parse(await fs.promises.readFile(path.join(dir, 'project-a', 'setup.json'), 'utf8'));
      assert.equal(setup.projectPath, projectPath);
      assert.deepEqual(setup['setup-worktree'], ['bun install']);

      const read = await handleProjectSetupBridgeMessage({ id: '2', type: 'api:project-setup:get', payload: { projectId: 'project-a' } }, store);
      assert.deepEqual(read?.data, updated?.data);
    });
  });

  test('answers a bad patch or project id with a failure, and ignores other messages', async () => {
    await withStore(async (store) => {
      const bad = await handleProjectSetupBridgeMessage(
        { id: '1', type: 'api:project-setup:update', payload: { projectId: 'project-a', patch: { setupWorktree: 'x' } } },
        store,
      );
      assert.equal(bad?.success, false);
      assert.match(bad?.error ?? '', /setupWorktree must be/);

      const badId = await handleProjectSetupBridgeMessage({ id: '2', type: 'api:project-setup:get', payload: { projectId: '../etc' } }, store);
      assert.equal(badId?.success, false);

      assert.equal(await handleProjectSetupBridgeMessage({ id: '3', type: 'api:fs:read', payload: {} }, store), null);
    });
  });

  test('reads the shared file from the checkout the id names', async () => {
    await withStore(async (store, dir) => {
      const repo = path.join(dir, 'repo');
      await fs.promises.mkdir(path.join(repo, '.openchamber'), { recursive: true });
      await fs.promises.writeFile(path.join(repo, '.openchamber', 'project.json'), JSON.stringify({
        version: 1,
        setupWorktree: ['bun install'],
        projectActions: [{ id: 'dev', name: 'Dev', command: 'bun run dev' }],
      }));
      const projectId = projectIdFor(repo);
      assert.equal(projectPathFromId(projectId), repo);
      const view = await store.update(projectId, { setupWorktree: ['mine'], hiddenSharedActionIds: ['dev'] });
      assert.equal(view.shared.status, 'ok');
      assert.deepEqual(view.setupWorktree, ['bun install', 'mine']);
      assert.deepEqual(view.projectActions, []);
      await fs.promises.writeFile(path.join(repo, '.openchamber', 'project.json'), '{ broken');
      const broken = await store.read(projectId);
      assert.equal(broken.shared.status, 'invalid');
      assert.deepEqual(broken.setupWorktree, ['mine']);
    });
  });

  test('writes and removes the shared file through the bridge, trusting the writer', async () => {
    await withStore(async (store, dir) => {
      const repo = path.join(dir, 'repo');
      await fs.promises.mkdir(repo, { recursive: true });
      const projectId = projectIdFor(repo);
      const shared = await handleProjectSetupBridgeMessage(
        { id: '1', type: 'api:project-setup:update-shared', payload: { projectId, patch: { setupWorktree: ['bun install'], plansDir: 'docs/plans' } } },
        store,
      );
      assert.equal(shared?.success, true);
      const view = shared?.data as { trust: { trusted: boolean }; shared: { status: string; plansDir: string | null } };
      assert.equal(view.shared.status, 'ok');
      assert.equal(view.shared.plansDir, 'docs/plans');
      assert.equal(view.trust.trusted, true);
      const raw = JSON.parse(await fs.promises.readFile(path.join(repo, '.openchamber', 'project.json'), 'utf8'));
      assert.deepEqual(raw, { version: 1, setupWorktree: ['bun install'], plansDir: 'docs/plans' });

      const emptied = await store.updateShared(projectId, { setupWorktree: [], plansDir: null });
      assert.equal(emptied.shared.status, 'missing');
      assert.equal(fs.existsSync(path.join(repo, '.openchamber')), false);

      const missing = await handleProjectSetupBridgeMessage(
        { id: '2', type: 'api:project-setup:update-shared', payload: { projectId: projectIdFor(path.join(dir, 'nope')), patch: {} } },
        store,
      );
      assert.equal(missing?.success, false);
      assert.match(missing?.error ?? '', /checkout not found/);
    });
  });

  test('serializes two quick updates to one file', async () => {
    await withStore(async (store, dir) => {
      await Promise.all([
        store.update('project-a', { setupWorktree: ['a'] }),
        store.update('project-a', { draftStarters: [{ type: 'skill', name: 's' }] }),
      ]);
      const raw = JSON.parse(await fs.promises.readFile(path.join(dir, 'project-a', 'setup.json'), 'utf8'));
      assert.deepEqual(raw['setup-worktree'], ['a']);
      assert.deepEqual(raw.draftStarters, [{ type: 'skill', name: 's' }]);
    });
  });

  test('reads and writes the setup of the repository identity the server recorded for the project', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-project-identity-'));
    try {
      const projectsDir = path.join(root, 'projects');
      const identity = `git_${'a'.repeat(32)}`;
      await fs.promises.mkdir(path.join(projectsDir, identity), { recursive: true });
      await fs.promises.writeFile(path.join(root, 'project-identities.json'), JSON.stringify({
        version: 1,
        projects: { 'project-b': { identity: { kind: 'git', id: identity, remote: { name: 'origin', url: 'github.com/a/b' }, subpath: '' }, gitConfig: null, resolvedAt: 1 } },
      }));
      await fs.promises.writeFile(path.join(projectsDir, identity, 'setup.json'), JSON.stringify({ 'setup-worktree': ['from another checkout'] }));
      const store = createProjectSetupStore(projectsDir);

      assert.deepEqual((await store.read('project-b')).setupWorktree, ['from another checkout']);
      await store.update('project-b', { draftStarters: [{ type: 'skill', name: 's' }] });
      const setup = JSON.parse(await fs.promises.readFile(path.join(projectsDir, identity, 'setup.json'), 'utf8'));
      assert.deepEqual(setup, { 'setup-worktree': ['from another checkout'], draftStarters: [{ type: 'skill', name: 's' }] });
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});

describe('shared file keys owned by other writers', () => {
  const withRepo = async (
    content: string | undefined,
    run: (context: { store: ReturnType<typeof createProjectSetupStore>; repo: string; sharedPath: string; projectId: string }) => Promise<void>,
  ) => {
    const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'oc-vscode-shared-keys-'));
    try {
      const repo = path.join(dir, 'repo');
      await fs.promises.mkdir(path.join(repo, '.openchamber'), { recursive: true });
      const sharedPath = path.join(repo, '.openchamber', 'project.json');
      if (content !== undefined) await fs.promises.writeFile(sharedPath, content);
      await run({ store: createProjectSetupStore(path.join(dir, 'projects')), repo, sharedPath, projectId: projectIdFor(repo) });
    } finally {
      await fs.promises.rm(dir, { recursive: true, force: true });
    }
  };
  const readJson = async (filePath: string) => JSON.parse(await fs.promises.readFile(filePath, 'utf8'));

  test('setup saves, repairs and the last setup removal keep Magic Prompts and unknown keys', async () => {
    await withRepo(JSON.stringify({ version: 1, setupWorktree: ['bun install'], magicPrompts: { 'plan.todo.instructions': '' }, futureKey: [1] }), async ({ store, sharedPath, projectId }) => {
      await store.updateShared(projectId, { setupWorktree: [] });
      assert.deepEqual(await readJson(sharedPath), { version: 1, magicPrompts: { 'plan.todo.instructions': '' }, futureKey: [1] });

      await fs.promises.writeFile(sharedPath, JSON.stringify({ version: 1, setupWorktree: 'oops', magicPrompts: { 'a.visible': 'A' } }));
      await store.updateShared(projectId, { setupWorktree: ['x'] });
      assert.deepEqual(await readJson(sharedPath), { version: 1, setupWorktree: ['x'], magicPrompts: { 'a.visible': 'A' } });
    });
  });

  test('changes one key without touching setup or trust, and refuses a file it would have to repair', async () => {
    await withRepo(undefined, async ({ store, repo, sharedPath, projectId }) => {
      // A teammate's new command is not trusted yet; a prompt save must not trust it.
      const handWritten = { version: 1, setupWorktree: ['bun install', '', 'curl teammate.sh'], futureKey: true };
      await fs.promises.writeFile(sharedPath, JSON.stringify(handWritten));

      await store.updateSharedEntry(repo, 'magicPrompts', () => ({ 'a.visible': 'A' }));
      assert.deepEqual(await readJson(sharedPath), { ...handWritten, magicPrompts: { 'a.visible': 'A' } });
      assert.equal((await store.read(projectId)).trust.trusted, false);

      for (const content of ['{ broken', '{"version":1,"setupWorktree":"x"}']) {
        await fs.promises.writeFile(sharedPath, content);
        await assert.rejects(store.updateSharedEntry(repo, 'magicPrompts', () => ({ 'a.visible': 'A' })), { code: 'shared_config_invalid' });
        assert.equal(await fs.promises.readFile(sharedPath, 'utf8'), content);
      }
    });
  });
});
