import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const profile = await mkdtemp(join(tmpdir(), 'catalog-git-'));
process.env.HOME = process.env.OPENCHAMBER_DATA_DIR = profile;
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
const git = await import(pathToFileURL(resolve(process.argv[2], 'lib/skills-catalog/git.js')));
try {
  assert.deepEqual(await git.assertGitAvailable(), { ok: true });
  const command = ['--version'];
  const anonymous = await git.runGit(command, { identity: { anonymous: true } });
  assert.match(anonymous.stdout, /^git version/);
  assert.deepEqual(command, ['--version']);
  const repo = join(profile, 'source');
  const tempDir = join(profile, 'clone');
  const run = async (...args) => {
    const result = await git.runGit(args, { cwd: profile });
    assert.ok(result.ok, result.message);
    return result.stdout.trim();
  };
  await run('init', '-b', 'catalog', repo);
  await writeFile(join(repo, 'SKILL.md'), 'test');
  await run('-C', repo, 'add', 'SKILL.md');
  await run('-C', repo, '-c', 'user.name=Local', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'test');
  const options = { cloneUrl: repo, tempDir, timeoutMs: 10000, ref: 'catalog' };
  const blocked = await git.cloneRepo({ ...options, identity: { anonymous: true } });
  assert.equal(blocked.ok, false);
  assert.match(blocked.error.stderr, /transport 'file' not allowed/);
  assert.deepEqual(await git.cloneRepo(options), { ok: true });
  assert.equal(await run('-C', tempDir, 'show', 'HEAD:SKILL.md'), 'test');
  let attempts = 0;
  const failure = await git.cloneRepo({
    ...options, identity: { endpoint: 'https://example.invalid/team/repo.git', credentialId: 'test' },
    credentialResolver: { async resolve() { attempts++; throw new Error('test'); } },
  });
  assert.equal(attempts, 1);
  assert.equal(failure.ok, false);
  assert.ok(git.looksLikeAuthError(failure.error.message));
  const { scanSkillsRepository } = await import(pathToFileURL(resolve(process.argv[2], 'lib/skills-catalog/scan.js')));
  const { parseSkillRepoSource } = await import(pathToFileURL(resolve(process.argv[2], 'lib/skills-catalog/source.js')));
  const source = 'example/catalog';
  const { cloneUrlHttps } = parseSkillRepoSource(source);
  for (const dir of ['good', 'Bad', 'link']) await mkdir(join(repo, 'skills', dir), { recursive: true });
  await writeFile(join(repo, 'skills/good/SKILL.md'), '---\nname: sample\ndescription: Hello\n---\nBody');
  await writeFile(join(repo, 'skills/Bad/SKILL.md'), 'no header');
  await symlink('../../SKILL.md', join(repo, 'skills/link/SKILL.md'));
  await run('-C', repo, 'add', 'skills');
  await run('-C', repo, '-c', 'user.name=Local', '-c', 'user.email=test@example.invalid', 'commit', '-m', 'skills');
  process.env.GIT_CONFIG_COUNT = '1';
  process.env.GIT_CONFIG_KEY_0 = `url.${repo}.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = cloneUrlHttps;
  const scan = await scanSkillsRepository({ source, subpath: 'skills' });
  assert.ok(scan.ok, scan.error?.message);
  assert.deepEqual(scan.items.map(row => [row.skillName, row.installable]), [['Bad', false], ['good', true], ['link', false]]);
  assert.equal(scan.items[1].description, 'Hello');
  assert.equal(scan.items[1].frontmatterName, 'sample');
  assert.equal(scan.items[2].warnings[0], 'Failed to read SKILL.md');
  const { installSkillsFromRepository: install } = await import(pathToFileURL(resolve(process.argv[2], 'lib/skills-catalog/install.js')));
  const userSkillDir = join(profile, 'installed');
  const selections = [{ skillDir: 'skills/good' }];
  const installOptions = { source, scope: 'user', userSkillDir, selections };
  const records = [];
  const installed = await install({ ...installOptions, recordInstall: entry => records.push(entry) });
  assert.ok(installed.ok, installed.error?.message);
  assert.equal(installed.installed.length, 1);
  assert.equal(records[0], installed.installed[0]);
  const commit = await run('-C', repo, 'rev-parse', 'HEAD');
  assert.equal(records[0].commit, commit);
  assert.ok(records[0].installationId && records[0].contentDigest);
  const conflict = await install(installOptions);
  assert.equal(conflict.error.kind, 'conflicts');
  const file = join(userSkillDir, 'good/SKILL.md');
  await writeFile(file, 'previous');
  const rejected = await install({ ...installOptions, commit, conflictPolicy: 'overwriteAll',
    recordInstall() { throw new Error('test rollback'); } });
  assert.deepEqual(rejected.skipped, [{ skillName: 'good', reason: 'test rollback' }]);
  assert.equal(await readFile(file, 'utf8'), 'previous');
  const stale = await install({ ...installOptions, conflictPolicy: 'overwriteAll', canPublish: () => false });
  assert.equal(stale.skipped[0].reason, 'Installed skill changed during checkout');
  assert.equal(await readFile(file, 'utf8'), 'previous');
  console.log('Catalog Git: clone, anonymous isolation, YAML, symlinks, conflict and rollback');
} finally {
  await rm(profile, { recursive: true, force: true });
}
