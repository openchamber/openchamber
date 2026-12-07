import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';

import {
  getQuickPushConflictFileDetail,
  getQuickPushConflictState,
  resolveQuickPushConflictFile,
  revertQuickPushConflictResolution,
} from './conflicts.js';

const tempDirs = [];

const createTempDir = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-conflicts-'));
  tempDirs.push(dir);
  return dir;
};

const gitEnv = () => (
  process.platform === 'win32'
    ? { ...process.env, MSYS: [process.env.MSYS, 'noglob'].filter(Boolean).join(' ') }
    : process.env
);

const runGit = (cwd, args) => execFileSync('git', args, {
  cwd,
  encoding: 'utf8',
  stdio: ['ignore', 'pipe', 'pipe'],
  env: gitEnv(),
});

const runGitIgnoringExit = (cwd, args) => {
  try {
    return runGit(cwd, args);
  } catch (error) {
    return String(error.stdout || '');
  }
};

const createRepo = () => {
  const repo = createTempDir();
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  return repo;
};

const writeFile = (repo, file, content) => {
  const absolutePath = path.join(repo, file);
  fs.mkdirSync(path.dirname(absolutePath), { recursive: true });
  fs.writeFileSync(absolutePath, content);
};

const createMergeConflict = ({ file = 'conflict.txt', base = 'base\n', ours = 'ours\n', theirs = 'theirs\n' } = {}) => {
  const repo = createRepo();
  writeFile(repo, file, base);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', 'base']);
  runGit(repo, ['checkout', '-b', 'feature']);
  writeFile(repo, file, theirs);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', 'theirs']);
  runGit(repo, ['checkout', 'main']);
  writeFile(repo, file, ours);
  runGit(repo, ['add', file]);
  runGit(repo, ['commit', '-m', 'ours']);
  runGitIgnoringExit(repo, ['merge', 'feature']);
  return repo;
};

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const emptyGlobalGitConfig = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-quick-push-conflicts-config-')),
  'git-config',
);
fs.writeFileSync(emptyGlobalGitConfig, '');

let savedGitConfigGlobal;

beforeAll(() => {
  savedGitConfigGlobal = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = emptyGlobalGitConfig;
});

afterAll(() => {
  if (savedGitConfigGlobal === undefined) {
    delete process.env.GIT_CONFIG_GLOBAL;
  } else {
    process.env.GIT_CONFIG_GLOBAL = savedGitConfigGlobal;
  }
  fs.rmSync(path.dirname(emptyGlobalGitConfig), { recursive: true, force: true });
});

describe('quick push conflict service', () => {
  it('reports the merge state with per-side change kinds and a round identity', async () => {
    const repo = createMergeConflict();

    const state = await getQuickPushConflictState(repo);

    expect(state.operation).toBe('merge');
    expect(state.targetBranch).toBe('main');
    expect(state.headInfo).toMatch(/^MERGE_HEAD: [0-9a-f]{40}$/);
    expect(state.files).toEqual([
      expect.objectContaining({ path: 'conflict.txt', local: 'modified', remote: 'modified', resolved: false }),
    ]);
  });

  it('returns base, ours, theirs, a preview and per-block line anchors', async () => {
    const repo = createMergeConflict();

    const detail = await getQuickPushConflictFileDetail(repo, 'conflict.txt');

    expect(detail.isBinary).toBe(false);
    expect(detail.hasUnmergedStages).toBe(true);
    expect(detail.baseText).toBe('base\n');
    expect(detail.oursText).toBe('ours\n');
    expect(detail.theirsText).toBe('theirs\n');
    expect(detail.previewText).not.toContain('<<<<<<<');
    expect(detail.blocks).toHaveLength(1);
    expect(detail.blocks[0]).toMatchObject({
      oursText: 'ours',
      baseText: 'base',
      theirsText: 'theirs',
    });
    expect(detail.blocks[0].oursStartLine).toBeGreaterThan(0);
  });

  it('parses CRLF conflicts without leaking the separator into a side', async () => {
    const repo = createMergeConflict({
      file: '中文.txt',
      base: 'line\r\n',
      ours: 'ours\r\n',
      theirs: 'theirs\r\n',
    });

    const detail = await getQuickPushConflictFileDetail(repo, '中文.txt');

    expect(detail.path).toBe('中文.txt');
    expect(detail.blocks).toHaveLength(1);
    expect(detail.blocks[0].oursText).toContain('ours');
    expect(detail.blocks[0].oursText).not.toContain('=======');
    expect(detail.blocks[0].theirsText).toContain('theirs');
  });

  it('ignores literal conflict-marker text committed on both sides', async () => {
    const literal = '<<<<<<< HEAD\nkeep\nsame\n';
    const repo = createMergeConflict({
      file: 'deploy-steps.txt',
      base: `intro\n${literal}base-change\nend\n`,
      ours: `intro\n${literal}local-change\nend\n`,
      theirs: `intro\n${literal}remote-change\nend\n`,
    });

    const detail = await getQuickPushConflictFileDetail(repo, 'deploy-steps.txt');

    expect(detail.previewText).toContain('<<<<<<< HEAD');
    expect(detail.blocks).toHaveLength(1);
    expect(detail.blocks[0]).toMatchObject({
      oursText: 'local-change',
      baseText: 'base-change',
      theirsText: 'remote-change',
    });
    expect(detail.blocks[0].oursStartLine).toBeGreaterThan(0);
    expect(detail.blocks[0].theirsStartLine).toBeGreaterThan(0);
  });

  it('writes a merge result that keeps a literal conflict-marker line from every side', async () => {
    const literal = '<<<<<<< HEAD\nkeep\nsame\n';
    const repo = createMergeConflict({
      file: 'deploy-steps.txt',
      base: `intro\n${literal}base-change\nend\n`,
      ours: `intro\n${literal}local-change\nend\n`,
      theirs: `intro\n${literal}remote-change\nend\n`,
    });
    const content = `intro\n${literal}local-change\nend\n`;

    await resolveQuickPushConflictFile(repo, 'deploy-steps.txt', { side: 'result', content });

    expect(fs.readFileSync(path.join(repo, 'deploy-steps.txt'), 'utf8')).toBe(content);
    expect(runGit(repo, ['ls-files', '-u']).trim()).toBe('');
  });

  it('flags a binary conflict without exposing text', async () => {
    const repo = createMergeConflict({
      file: 'blob.bin',
      base: Buffer.from([0, 1]),
      ours: Buffer.from([0, 2]),
      theirs: Buffer.from([0, 3]),
    });

    const detail = await getQuickPushConflictFileDetail(repo, 'blob.bin');

    expect(detail.isBinary).toBe(true);
    expect(detail.baseText).toBe('');
    expect(detail.oursText).toBe('');
    expect(detail.theirsText).toBe('');
    expect(detail.blocks).toEqual([]);
  });

  it('resolves a file to one side and clears its unmerged stages', async () => {
    const repo = createMergeConflict();

    await resolveQuickPushConflictFile(repo, 'conflict.txt', { side: 'ours' });

    expect(fs.readFileSync(path.join(repo, 'conflict.txt'), 'utf8')).toBe('ours\n');
    expect(runGit(repo, ['ls-files', '-u']).trim()).toBe('');
    expect(runGit(repo, ['ls-files', '--', 'conflict.txt']).trim()).toBe('conflict.txt');
  });

  it('writes a user merge result and rejects content that still holds markers', async () => {
    const repo = createMergeConflict();

    await expect(resolveQuickPushConflictFile(repo, 'conflict.txt', {
      side: 'result',
      content: '<<<<<<< HEAD\nbroken\n=======\n>>>>>>> feature\n',
    })).rejects.toMatchObject({
      name: 'QuickPushConflictError',
      code: 'CONFLICT_MARKERS',
    });
    expect(fs.readFileSync(path.join(repo, 'conflict.txt'), 'utf8')).toContain('<<<<<<<');

    await resolveQuickPushConflictFile(repo, 'conflict.txt', { side: 'result', content: 'merged result\n' });

    expect(fs.readFileSync(path.join(repo, 'conflict.txt'), 'utf8')).toBe('merged result\n');
    expect(runGit(repo, ['ls-files', '-u']).trim()).toBe('');
  });

  it('deletes a conflicted file only after confirming it leaves the index', async () => {
    const repo = createMergeConflict();

    await resolveQuickPushConflictFile(repo, 'conflict.txt', { side: 'delete' });

    expect(fs.existsSync(path.join(repo, 'conflict.txt'))).toBe(false);
    expect(runGit(repo, ['ls-files', '-u']).trim()).toBe('');
    expect(runGit(repo, ['ls-files', '--', 'conflict.txt']).trim()).toBe('');
  });

  it('restores the conflict state when a resolution is reverted', async () => {
    const repo = createMergeConflict();
    await resolveQuickPushConflictFile(repo, 'conflict.txt', { side: 'theirs' });

    await revertQuickPushConflictResolution(repo, 'conflict.txt');

    expect(runGit(repo, ['ls-files', '-u']).trim()).toContain('conflict.txt');
    expect(fs.readFileSync(path.join(repo, 'conflict.txt'), 'utf8')).toContain('<<<<<<<');
  });

  it('rejects writes that are not part of an unresolved conflict', async () => {
    const repo = createRepo();
    writeFile(repo, 'README.md', '# test\n');
    runGit(repo, ['add', 'README.md']);
    runGit(repo, ['commit', '-m', 'init']);

    await expect(resolveQuickPushConflictFile(repo, 'README.md', {
      side: 'result',
      content: 'overwritten\n',
    })).rejects.toMatchObject({
      code: 'NOT_CONFLICTED',
    });
    expect(fs.readFileSync(path.join(repo, 'README.md'), 'utf8')).toBe('# test\n');
  });

  it('rejects paths outside the repository', async () => {
    const repo = createMergeConflict();

    await expect(getQuickPushConflictFileDetail(repo, '../outside.txt')).rejects.toMatchObject({
      code: 'INVALID_PATH',
    });
  });

  it('refuses oversized conflict content instead of truncating it', async () => {
    const repo = createMergeConflict({
      file: 'large.txt',
      base: `base-${'a'.repeat(100)}\n`,
      ours: `ours-${'b'.repeat(100)}\n`,
      theirs: `theirs-${'c'.repeat(100)}\n`,
    });

    await expect(getQuickPushConflictFileDetail(repo, 'large.txt', { maxContentBytes: 16 })).rejects.toMatchObject({
      code: 'CONTENT_TOO_LARGE',
    });
    await expect(resolveQuickPushConflictFile(repo, 'large.txt', {
      side: 'result',
      content: 'x'.repeat(64),
    }, { maxContentBytes: 16 })).rejects.toMatchObject({
      code: 'CONTENT_TOO_LARGE',
    });
  });
});
