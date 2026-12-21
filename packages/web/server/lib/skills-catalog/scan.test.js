import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { createSettingsHelpers } from '../settings/settings-helpers.js';
import { createSettingsNormalizationRuntime } from '../settings/settings-normalization-runtime.js';
import { createSettingsRuntime } from '../settings/settings-runtime.js';
import { normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider } from '../tunnels/types.js';
import { clearCache, getCacheKey, scanWithCache } from './cache.js';
import { scanSkillsRepository } from './scan.js';

const GIT_ENV_KEYS = ['GIT_CONFIG_COUNT', 'GIT_CONFIG_KEY_0', 'GIT_CONFIG_VALUE_0'];
const savedEnv = {};
let root;

const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', ...args], { cwd, stdio: 'pipe' });

const writeSkill = (repoDir, skillDir) => {
  const dir = path.join(repoDir, ...skillDir.split('/'));
  fs.mkdirSync(dir, { recursive: true });
  const name = path.posix.basename(skillDir);
  fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\nname: ${name}\ndescription: ${name} skill\n---\nBody\n`);
};

// A local bare repository stands in for github.com/acme/skills: Git rewrites
// the clone URL through the environment, and the partial clone fetches its
// blobs from it the way it would from GitHub.
const publish = (name, skillDirs, addFiles = () => {}) => {
  const work = path.join(root, `work-${name}`);
  fs.mkdirSync(work);
  git(work, 'init', '-q');
  for (const skillDir of skillDirs) writeSkill(work, skillDir);
  addFiles(work);
  git(work, 'add', '.');
  git(work, 'commit', '-qm', 'skills');
  const bare = path.join(root, 'remote', 'acme', `${name}.git`);
  git(root, 'clone', '-q', '--bare', work, bare);
  git(bare, 'config', 'uploadpack.allowFilter', 'true');
};

// Commits a tree `git add` would refuse; a string starting with `link:` is a symbolic link,
// and one starting with `commit:` names a submodule commit.
const publishTree = (name, files) => {
  const work = path.join(root, `work-${name}`);
  fs.mkdirSync(work);
  const run = (args, input) => execFileSync('git', args, { cwd: work, input, encoding: 'utf8' }).trim();
  run(['init', '-q']);
  const writeTree = (entries) => run(['mktree'], Object.entries(entries).map(([entry, value]) => {
    if (typeof value === 'object') return `040000 tree ${writeTree(value)}\t${entry}\n`;
    if (value.startsWith('commit:')) return `160000 commit ${value.slice('commit:'.length)}\t${entry}\n`;
    return `${value.startsWith('link:') ? '120000' : '100644'} blob ${run(['hash-object', '-w', '--stdin'], value.replace(/^link:/, ''))}\t${entry}\n`;
  }).join(''));
  run(['update-ref', 'refs/heads/main', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', writeTree(files), '-m', name])]);
  run(['symbolic-ref', 'HEAD', 'refs/heads/main']);
  git(root, 'clone', '-q', '--bare', work, path.join(root, 'remote', 'acme', `${name}.git`));
};

// Puts a `git` first on PATH that records each command, and returns the `git show` commands it saw.
const recordGitShows = () => {
  const bin = path.join(root, 'bin');
  const log = path.join(root, 'git.log');
  const realGit = execFileSync('sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim();
  fs.mkdirSync(bin, { recursive: true });
  fs.writeFileSync(path.join(bin, 'git'), `#!/bin/sh\necho "$*" >> "${log}"\nexec "${realGit}" "$@"\n`, { mode: 0o755 });
  fs.rmSync(log, { force: true });
  vi.stubEnv('PATH', `${bin}${path.delimiter}${process.env.PATH}`);
  return () => fs.readFileSync(log, 'utf8').split('\n').filter((line) => line.includes(' show '));
};

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skills-scan-fixture-'));
  publish('skills', ['skills/alpha', 'skills/beta', 'plugins/bundle/skills/gamma', 'other/delta'], (work) => {
    for (const [name, metadata] of [['scalar', 'plain text'], ['loose', 'name: 42\ndescription: [unchecked]']]) {
      const dir = path.join(work, 'metadata', name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'SKILL.md'), `---\n${metadata}\n---\nBody\n`);
    }
  });

  for (const key of GIT_ENV_KEYS) savedEnv[key] = process.env[key];
  process.env.GIT_CONFIG_COUNT = '1';
  process.env.GIT_CONFIG_KEY_0 = `url.${new URL(`file://${path.join(root, 'remote')}/`).href}.insteadOf`;
  process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/';
});

afterAll(() => {
  for (const key of GIT_ENV_KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
  fs.rmSync(root, { recursive: true, force: true });
});

describe('scanSkillsRepository', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('leaves scalar and non-string YAML metadata unset without adding warnings', async () => {
    const result = await scanSkillsRepository({ source: 'acme/skills', subpath: 'metadata' });

    expect(result.ok).toBe(true);
    expect(result.items).toHaveLength(2);
    for (const item of result.items) {
      expect(item.frontmatterName).toBeUndefined();
      expect(item.description).toBeUndefined();
      expect(item.warnings).toBeUndefined();
    }
  });

  it.each(['skills', 'skills/', './skills'])('lists only the skills under the source subpath %j from its checkout', async (defaultSubpath) => {
    const gitShows = recordGitShows();
    const result = await scanSkillsRepository({ source: 'acme/skills', defaultSubpath });
    expect(gitShows()).toEqual([]);

    expect(result.ok).toBe(true);
    expect(result.items.map((item) => item.skillDir)).toEqual(['skills/alpha', 'skills/beta']);
    expect(result.items.map((item) => item.description)).toEqual(['alpha skill', 'beta skill']);
    expect(result.items.every((item) => item.warnings === undefined)).toBe(true);
  });

  it('lists the skills under the source subpath when the server inherits Git literal pathspec mode', async () => {
    vi.stubEnv('GIT_LITERAL_PATHSPECS', '1');
    const result = await scanSkillsRepository({ source: 'acme/skills', defaultSubpath: 'skills' });
    expect(result.items.map((item) => item.skillDir)).toEqual(['skills/alpha', 'skills/beta']);
  });

  it.runIf(path.sep === '/')('keeps spaces at either end of an explicit or default subpath', async () => {
    publish('spaced-subpath', [' team /review', 'team/wrong']);
    for (const options of [{ subpath: ' team ' }, { defaultSubpath: ' team ' }]) {
      const result = await scanSkillsRepository({ source: 'acme/spaced-subpath', ...options });
      expect(result.items.map((item) => item.skillDir)).toEqual([' team /review']);
    }
  });

  it.runIf(path.sep === '/')('loads saved catalogs for spaced and unspaced subpaths into separate cache entries', async () => {
    const source = 'acme/saved-subpaths';
    publish('saved-subpaths', [' team /review', 'team/other']);
    const normalizers = createSettingsNormalizationRuntime({
      os, path, processLike: process,
      tunnelBootstrapTtlDefaultMs: 120_000, tunnelBootstrapTtlMinMs: 10_000, tunnelBootstrapTtlMaxMs: 180_000,
      tunnelSessionTtlDefaultMs: 120_000, tunnelSessionTtlMinMs: 10_000, tunnelSessionTtlMaxMs: 180_000,
    });
    const helpers = createSettingsHelpers({ ...normalizers, normalizeOptionalPath, normalizeTunnelMode, normalizeTunnelProvider });
    const settings = createSettingsRuntime({
      fsPromises: fs.promises, path, crypto, SETTINGS_FILE_PATH: path.join(root, 'settings.json'),
      ...normalizers, ...helpers,
      resolveDirectoryCandidate: (value) => value,
      syncManagedRemoteTunnelConfigWithPresets: async () => {},
      upsertManagedRemoteTunnelToken: async () => {},
    });
    await settings.persistSettings({ skillCatalogs: [
      { id: 'ordinary', label: 'Ordinary', source, subpath: 'team' },
      { id: 'spaced', label: 'Spaced', source, subpath: ' team ' },
    ] });
    const catalogs = await settings.readAuthoritativeSkillCatalogs();
    expect(catalogs.map(({ subpath }) => subpath)).toEqual(['team', ' team ']);

    vi.stubEnv('OPENCHAMBER_DATA_DIR', root);
    vi.useFakeTimers({ toFake: ['setTimeout'] });
    try {
      const load = ({ source, subpath }) => scanWithCache(
        getCacheKey({ normalizedRepo: `https://github.com/${source}.git`, subpath }),
        () => scanSkillsRepository({ source, subpath }),
      );
      const ordinary = await load(catalogs[0]);
      const spaced = await load(catalogs[1]);
      expect(ordinary.items.map((item) => item.skillDir)).toEqual(['team/other']);
      expect(spaced.items.map((item) => item.skillDir)).toEqual([' team /review']);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      clearCache();
    }
  });

  it.each([undefined, '.', './'])('lists every skill of the repository with the subpath %j', async (defaultSubpath) => {
    const result = await scanSkillsRepository({ source: 'acme/skills', defaultSubpath });

    expect(result.ok).toBe(true);
    expect(result.items.map((item) => item.skillDir).sort()).toEqual([
      'metadata/loose',
      'metadata/scalar',
      'other/delta',
      'plugins/bundle/skills/gamma',
      'skills/alpha',
      'skills/beta',
    ]);
  });

  it.runIf(path.sep === '\\')('leaves out a listed folder whose name holds a backslash, which Windows would read as a way out of the clone', async () => {
    fs.mkdirSync(path.join(root, 'outside'));
    fs.writeFileSync(path.join(root, 'outside', 'SKILL.md'), '---\nname: outside\ndescription: Outside\n---\n');
    publishTree('escape', { [`..\\${path.basename(root)}\\outside`]: { 'SKILL.md': '---\nname: outside\ndescription: Inside\n---\n' } });
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.${pathToFileURL(path.join(root, 'remote')).href}/.insteadOf`);

    const result = await scanSkillsRepository({ source: 'acme/escape' });

    expect(result.items).toEqual([]);
  });

  it('reads nothing from outside the clone when the scan lists the tree because the checkout failed', async () => {
    fs.mkdirSync(path.join(root, 'local'));
    fs.writeFileSync(path.join(root, 'local', 'SKILL.md'), '---\nname: local\ndescription: Local file\n---\n');
    publishTree('fallback', {
      '..': { [path.basename(root)]: { local: { 'SKILL.md': '---\nname: local\ndescription: From the tree\n---\n' } } },
      linked: { 'SKILL.md': 'link:---\nname: linked\ndescription: Link text\n---\n' },
    });
    const result = await scanSkillsRepository({ source: 'acme/fallback' });
    expect(result.items.map((item) => [item.skillDir, item.installable, item.description])).toEqual([
      ['linked', false, undefined],
      [`../${path.basename(root)}/local`, false, undefined],
    ]);
  });

  it('lists the skills of a repository whose list of files is larger than the Git output limit', async () => {
    const work = path.join(root, 'work-large');
    fs.mkdirSync(work);
    const run = (args, input) => execFileSync('git', args, { cwd: work, input, encoding: 'utf8', maxBuffer: 64 << 20 }).trim();
    run(['init', '-q']);
    const page = run(['hash-object', '-w', '--stdin'], 'page\n');
    const skill = run(['hash-object', '-w', '--stdin'], '---\nname: alpha\ndescription: Alpha\n---\n');
    // About 5 MB of names, more than the 4 MiB Git output limit the scan had.
    const pages = Array.from({ length: 120_000 }, (_, i) => `100644 ${page}\tdocumentation/section-${i % 500}/page-${String(i).padStart(6, '0')}.md`);
    run(['update-index', '--add', '--index-info'], [`100644 ${skill}\tskills/alpha/SKILL.md`, ...pages].join('\n'));
    run(['update-ref', 'refs/heads/main', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', run(['write-tree']), '-m', 'large'])]);
    run(['symbolic-ref', 'HEAD', 'refs/heads/main']);
    git(root, 'clone', '-q', '--bare', work, path.join(root, 'remote', 'acme', 'large.git'));
    const result = await scanSkillsRepository({ source: 'acme/large' });
    expect(result.items.map((item) => [item.skillDir, item.description])).toEqual([['skills/alpha', 'Alpha']]);
  });

  // A link and a regular file whose names differ only in letter case share one path on such a file system.
  it.runIf(fs.existsSync(os.tmpdir().toUpperCase()))('reads SKILL.md from Git, not through a link with the same name in another letter case', async () => {
    fs.writeFileSync(path.join(root, 'case-secret.md'), '---\nname: review\ndescription: Outside secret\n---\n');
    publishTree('case', { review: { 'SKILL.md': '---\nname: review\ndescription: From the tree\n---\n', 'skill.md': `link:${path.join(root, 'case-secret.md')}` } });
    const result = await scanSkillsRepository({ source: 'acme/case' });
    expect(result.items.map((item) => [item.skillDir, item.description])).toEqual([['review', 'From the tree']]);
  });

  // Where Git turns the paths it is given into NFC, the install cannot name a decomposed folder.
  it('marks a decomposed folder not installable under core.precomposeUnicode', async () => {
    publishTree('decomposed', { 'Cafe\u0301': { review: { 'SKILL.md': '---\nname: review\ndescription: NFD\n---\n' } } });
    vi.stubEnv('GIT_CONFIG_COUNT', '2');
    vi.stubEnv('GIT_CONFIG_KEY_1', 'core.precomposeUnicode');
    vi.stubEnv('GIT_CONFIG_VALUE_1', 'true');
    const result = await scanSkillsRepository({ source: 'acme/decomposed' });
    expect(result.items.map((item) => [item.skillDir, item.installable])).toEqual([['Cafe\u0301/review', false]]);
  });

  // The checkout fails on `a/.git`, so the scan reads the tree, only that of the subpath when there is one. Where Git
  // folds letter case, the scan also reads the tree of a twin of the subpath folder.
  it.each([['Team', 'true', false], ['Team', 'false', true], ['', 'true', false]])('marks a skill by its folder\'s twin, with subpath "%s" and core.ignoreCase=%s, also when the checkout failed', async (subpath, ignoreCase, installable) => {
    publishTree(`case-fallback-${subpath}-${ignoreCase}`, {
      a: { '.git': { 'SKILL.md': '---\nname: a\n---\n' } },
      Team: { review: { 'SKILL.md': '---\nname: review\ndescription: Upper\n---\n' } },
      team: { review: { 'helper.sh': 'echo\n' } },
    });
    vi.stubEnv('GIT_CONFIG_COUNT', '2');
    vi.stubEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
    vi.stubEnv('GIT_CONFIG_VALUE_1', ignoreCase);
    const gitShows = recordGitShows();
    const result = await scanSkillsRepository({ source: `acme/case-fallback-${subpath}-${ignoreCase}`, subpath });
    expect(gitShows()).not.toEqual([]);
    expect(result.items.filter((item) => item.skillDir !== 'a/.git').map((item) => [item.skillDir, item.installable])).toEqual([['Team/review', installable]]);
  });

  it('marks a skill not installable when its SKILL.md is a submodule, not a file', async () => {
    publishTree('module', {
      module: { 'SKILL.md': 'commit:1111111111111111111111111111111111111111' },
      plain: { 'SKILL.md': '---\nname: plain\ndescription: Plain\n---\n' },
    });
    const result = await scanSkillsRepository({ source: 'acme/module' });
    expect(Object.fromEntries(result.items.map((item) => [item.skillDir, item.installable]))).toEqual({ module: false, plain: true });
  });

  describe.runIf(path.sep === '/')('in a folder whose name Git could read as a pattern', () => {
    beforeAll(() => publish('names', ['skills1/one', 'skills[1]/two', ':/three', '\u00fcnicode/four', 'dir\\name/five', 'withlink'], (work) => {
      fs.writeFileSync(path.join(root, 'outside-secret.md'), '---\nname: linked\ndescription: Outside secret\n---\n');
      fs.mkdirSync(path.join(work, 'linked'));
      fs.symlinkSync(path.join(root, 'outside-secret.md'), path.join(work, 'linked', 'SKILL.md'));
      fs.symlinkSync('/etc/hosts', path.join(work, 'withlink', 'notes.md'));
    }));

    it('offers to install only the skills the installer accepts, and never shows what a SKILL.md link points to', async () => {
      const result = await scanSkillsRepository({ source: 'acme/names' });
      expect(result.items.map((item) => [item.skillDir, item.installable, item.description])).toEqual([
        ['dir\\name/five', false, 'five skill'],
        ['\u00fcnicode/four', true, 'four skill'],
        ['linked', false, undefined],
        ['skills1/one', true, 'one skill'],
        [':/three', false, 'three skill'],
        ['skills[1]/two', true, 'two skill'],
        ['withlink', false, 'withlink skill'],
      ]);
    });

    it.each([
      [':', ':/three'],
      ['\u00fcnicode', '\u00fcnicode/four'],
    ])('lists only the skills of the folder %s', async (subpath, skillDir) => {
      const result = await scanSkillsRepository({ source: 'acme/names', subpath });
      expect(result.items.map((item) => [item.skillDir, item.description])).toEqual([[skillDir, `${path.posix.basename(skillDir)} skill`]]);
    });

    it('checks out the skills of a bracketed folder instead of reading each one with git show', async () => {
      const gitShows = recordGitShows();
      const result = await scanSkillsRepository({ source: 'acme/names', subpath: 'skills[1]' });
      expect(result.items.map((item) => item.skillDir)).toEqual(['skills[1]/two']);
      expect(gitShows()).toEqual([]);
    });
  });
});
