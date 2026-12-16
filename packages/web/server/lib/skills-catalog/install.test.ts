import { execFile, execFileSync } from 'node:child_process';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

import { afterEach, expect, it, vi } from 'vitest';

import { installSkillsFromRepository } from './install.js';
import { scanSkillsRepository } from './scan.js';
import { SKILL_INSTALLATION_MARKER } from './installed-skill-files.js';

afterEach(() => { vi.unstubAllEnvs(); });

const withRepository = async (prepare: (local: string) => Promise<void>, check: (skills: string) => Promise<void>, addIndexEntries?: (local: string) => void) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-install-'));
  const git = async (...args: string[]) => (await promisify(execFile)('git', args, { cwd: root })).stdout.trim();
  try {
    const local = path.join(root, 'source');
    await git('init', '-b', 'main', 'source');
    await prepare(local);
    await git('-C', local, 'add', '.');
    addIndexEntries?.(local);
    await git('-C', local, '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-m', 'skills');
    await git('clone', '--bare', local, 'repository.git');
    vi.stubEnv('GIT_CONFIG_COUNT', '1');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${path.join(root, 'repository.git')}.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://library.invalid/example/repository.git');
    await check(path.join(root, 'skills'));
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
};

const install = (skills: string, skillDir: string) => installSkillsFromRepository({
  source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
  selections: [{ skillDir }],
});

const writeFiles = async (directory: string, files: Record<string, string>) => {
  for (const [name, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(directory, name)), { recursive: true });
    await fs.writeFile(path.join(directory, name), content);
  }
};

it('refuses a selected skill path that goes through a symlink out of the checkout', async () => {
  await withRepository(async (local) => {
    const outside = path.join(path.dirname(local), 'outside');
    await writeFiles(outside, { 'evil/SKILL.md': '---\nname: evil\ndescription: Outside\n---\n' });
    await fs.symlink(outside, path.join(local, 'linked'));
  }, async (skills) => {
    expect(await install(skills, 'linked/evil')).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'evil', reason: 'Selected skill path is not a plain directory' }] });
    expect(await fs.readdir(skills).catch(() => [])).toEqual([]);
  });
});

it('refuses a skill that holds a link where Git checks links out as plain files, and keeps the installed one', async () => {
  await withRepository(async (local) => {
    await writeFiles(local, { 'team/review/SKILL.md': '---\nname: review\ndescription: Linked\n---\n' });
    await fs.symlink('/etc/hostname', path.join(local, 'team', 'review', 'notes.md'));
  }, async (skills) => {
    // As on Windows by default, where Git checks a link out as a plain file holding its target.
    vi.stubEnv('GIT_CONFIG_COUNT', '2');
    vi.stubEnv('GIT_CONFIG_KEY_1', 'core.symlinks');
    vi.stubEnv('GIT_CONFIG_VALUE_1', 'false');
    expect(await scanSkillsRepository({ source: 'https://library.invalid/example/repository#main' })).toMatchObject({
      ok: true, items: [{ skillDir: 'team/review', installable: false, warnings: ['Symlinks are not supported in skills'] }],
    });
    const refused = { ok: true, installed: [], skipped: [{ skillName: 'review', reason: 'Symlinks are not supported in skills' }] };
    expect(await install(skills, 'team/review')).toMatchObject(refused);
    await expect(fs.access(path.join(skills, 'review'))).rejects.toThrow();
    await writeFiles(skills, { 'review/SKILL.md': 'Kept\n' });
    expect(await installSkillsFromRepository({
      source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
      selections: [{ skillDir: 'team/review' }], conflictPolicy: 'overwriteAll',
    })).toMatchObject(refused);
    expect(await fs.readFile(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toBe('Kept\n');
  });
});

it('isolates a nested checkout failure without rejecting an unselected non-ASCII twin', async () => {
  await withRepository((local) => writeFiles(local, {
    'bundle/SKILL.md': plain('Bundle'),
    'bundle/review/SKILL.md': plain('Nested'),
    'other/review/SKILL.md': plain('Duplicate'),
    'Équipe/healthy/SKILL.md': plain('Healthy'),
    'Team/collision/SKILL.md': plain('Collision'),
  }), async (skills) => {
    vi.stubEnv('GIT_CONFIG_COUNT', '2');
    vi.stubEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
    vi.stubEnv('GIT_CONFIG_VALUE_1', 'true');
    await writeFiles(skills, { 'bundle/SKILL.md': 'Kept bundle\n', 'review/SKILL.md': 'Kept review\n', 'collision/SKILL.md': 'Kept collision\n' });
    const result = await installSkillsFromRepository({
      source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
      selections: ['bundle', 'bundle/review', 'other/review', 'Équipe/healthy', 'Team/collision'].map((skillDir) => ({ skillDir })),
      conflictPolicy: 'overwriteAll',
    });
    expect(result).toMatchObject({
      ok: true, installed: [{ skillName: 'healthy', skillDir: 'Équipe/healthy' }],
      skipped: [
        { skillName: 'bundle', reason: 'Failed to check out selected skill' },
        { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
        { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
        { skillName: 'collision', reason: 'Selected skill path is not a plain directory' },
      ],
    });
    expect(await fs.readFile(path.join(skills, 'bundle', 'SKILL.md'), 'utf8')).toBe('Kept bundle\n');
    expect(await fs.readFile(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toBe('Kept review\n');
    expect(await fs.readFile(path.join(skills, 'collision', 'SKILL.md'), 'utf8')).toBe('Kept collision\n');
    expect(await fs.readFile(path.join(skills, 'healthy', 'SKILL.md'), 'utf8')).toContain('Healthy');
  }, (local) => {
    const git = (args: string[]) => execFileSync('git', args, { cwd: local, encoding: 'utf8' }).trim();
    const blob = git(['hash-object', '-w', 'bundle/SKILL.md']);
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},bundle/review/${'y'.repeat(300)}.md`]);
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},équipe/healthy/SKILL.md`]);
    git(['update-index', '--add', '--cacheinfo', `100644,${blob},team/collision/helper.md`]);
  });
});

it.runIf(fsSync.existsSync(os.tmpdir().toUpperCase()))('refuses a folder named in another letter case, which Git does not list', async () => {
  await withRepository((local) => writeFiles(local, { 'team/review/SKILL.md': '---\nname: review\ndescription: Lower\n---\n' }), async (skills) => {
    expect(await install(skills, 'Team/review')).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'review', reason: 'SKILL.md not found in selected directory' }] });
    await expect(fs.access(path.join(skills, 'review'))).rejects.toThrow();
  });
});

// Git sets core.ignoreCase and core.precomposeUnicode when the clone's volume folds letter case or Unicode
// normalization; macOS and Windows then write twin spellings into one folder, so scan and install refuse them.
// Where the volume keeps them apart, both offer and install them. A `link:` content is a symbolic link.
const plain = (description: string) => `---\nname: review\ndescription: ${description}\n---\n`;
it.each([
  ['an ASCII twin holds a file', 'true', 'false', { 'Team/review/SKILL.md': plain('Upper'), 'team/review/helper.sh': 'echo\n' }, { 'Team/review': 'Selected skill path is not a plain directory' }],
  ['an ASCII twin holds a link', 'true', 'false', { 'Team/review/SKILL.md': plain('Upper'), 'team/review/notes.md': 'link:/etc/hosts' }, { 'Team/review': 'Symlinks are not supported in skills' }],
  ['two folders differ in a non-ASCII letter', 'true', 'false', { '\u00c9quipe/review/SKILL.md': plain('Upper'), '\u00e9quipe/review/SKILL.md': plain('Lower') }, { '\u00c9quipe/review': 'Selected skill path is not a plain directory', '\u00e9quipe/review': 'Selected skill path is not a plain directory' }],
  ['two folders differ in Unicode normalization', 'true', 'true', { '\u00c9quipe/review/SKILL.md': plain('NFC'), 'E\u0301quipe/review/SKILL.md': plain('NFD') }, { '\u00c9quipe/review': 'Selected skill path is not a plain directory', 'E\u0301quipe/review': 'Selected skill path is not a plain directory' }],
  ['a skill holds two spellings of one folder', 'true', 'false', { 'review/SKILL.md': plain('Holder'), 'review/Docs/guide.md': 'a\n', 'review/docs/reference.md': 'b\n' }, { review: 'Selected skill path is not a plain directory' }],
  ['a skill holds folders that differ in \u00df and \u1e9e', 'true', 'false', { 'review/SKILL.md': plain('Holder'), 'review/\u00df/a.md': 'a\n', 'review/\u1e9e/b.md': 'b\n' }, { review: 'Selected skill path is not a plain directory' }],
  ['a case-sensitive volume keeps Docs and docs apart', 'false', 'false', { 'review/SKILL.md': plain('Holder'), 'review/Docs/guide.md': 'a\n', 'review/docs/reference.md': 'b\n' }, { review: null }],
  ['a volume that keeps names as written holds a lone decomposed folder', 'false', 'false', { 'Cafe\u0301/review/SKILL.md': plain('NFD') }, { 'Cafe\u0301/review': null }],
])('scans and installs alike when %s', async (_case: string, ignoreCase: string, precompose: string, files: Record<string, string>, expected: Record<string, string | null>) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'skills-install-case-'));
  try {
    const bare = path.join(root, 'repository.git');
    execFileSync('git', ['init', '-q', '--bare', bare]);
    const run = (args: string[], input?: string) => execFileSync('git', ['-C', bare, ...args], { input, encoding: 'utf8', env: { ...process.env, GIT_INDEX_FILE: path.join(root, 'index') } }).trim();
    const entries = Object.entries(files).map(([file, content]) => `${content.startsWith('link:') ? '120000' : '100644'} ${run(['hash-object', '-w', '--stdin'], content.replace(/^link:/, ''))}\t${file}`);
    run(['update-index', '--add', '--index-info'], `${entries.join('\n')}\n`);
    run(['update-ref', 'refs/heads/main', run(['-c', 'user.name=lab', '-c', 'user.email=lab@example.com', 'commit-tree', run(['write-tree']), '-m', 'case'])]);
    vi.stubEnv('GIT_CONFIG_COUNT', '3');
    vi.stubEnv('GIT_CONFIG_KEY_0', `url.file://${bare}.insteadOf`);
    vi.stubEnv('GIT_CONFIG_VALUE_0', 'https://library.invalid/example/repository.git');
    vi.stubEnv('GIT_CONFIG_KEY_1', 'core.ignoreCase');
    vi.stubEnv('GIT_CONFIG_VALUE_1', ignoreCase);
    vi.stubEnv('GIT_CONFIG_KEY_2', 'core.precomposeUnicode');
    vi.stubEnv('GIT_CONFIG_VALUE_2', precompose);
    const source = 'https://library.invalid/example/repository#main';
    const scanned = await scanSkillsRepository({ source });
    expect(Object.fromEntries(scanned.ok ? scanned.items.map((item) => [item.skillDir, item.installable]) : [])).toEqual(Object.fromEntries(Object.entries(expected).map(([dir, reason]) => [dir, reason === null])));
    const result = await installSkillsFromRepository({ source, scope: 'user', userSkillDir: path.join(root, 'skills'), selections: Object.keys(expected).map((skillDir) => ({ skillDir })) });
    expect(result).toMatchObject({
      ok: true,
      installed: Object.keys(expected).filter((dir) => expected[dir] === null).map((skillDir) => ({ skillName: 'review', skillDir })),
      skipped: Object.keys(expected).filter((dir) => expected[dir] !== null).map((dir) => ({ skillName: 'review', reason: expected[dir] })),
    });
  } finally {
    await fs.rm(root, { force: true, recursive: true });
  }
});

it('refuses a folder whose own SKILL.md is missing, even when a deeper file name ends in that path', async () => {
  await withRepository((local) => writeFiles(local, { 'team/review/x\tteam/review/SKILL.md': '---\nname: review\ndescription: Deeper\n---\n' }), async (skills) => {
    expect(await install(skills, 'team/review')).toMatchObject({ ok: true, installed: [], skipped: [{ skillName: 'review', reason: 'SKILL.md not found in selected directory' }] });
  });
});

it('skips two selections targeting the same installed name and installs the other skills', async () => {
  await withRepository((local) => writeFiles(local, {
    'team/review/SKILL.md': plain('Team'),
    'other/review/SKILL.md': plain('Other'),
    'team/unique/SKILL.md': '---\nname: unique\ndescription: Unique\n---\n',
  }), async (skills) => {
    await writeFiles(skills, { 'review/SKILL.md': 'Kept\n' });
    const result = await installSkillsFromRepository({
      source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
      selections: ['team/review', 'other/review', 'team/unique', 'team/unique'].map((skillDir) => ({ skillDir })),
      conflictPolicy: 'overwriteAll',
    });
    expect(result).toMatchObject({
      ok: true,
      installed: [{ skillName: 'unique', skillDir: 'team/unique' }],
      skipped: [
        { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
        { skillName: 'review', reason: 'Multiple selected folders have this skill name' },
      ],
    });
    expect(await fs.readFile(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toBe('Kept\n');
  });
});

it('keeps the installed skill and installs the other selections when the installed skill cannot be put back', async () => {
  await withRepository((local) => writeFiles(local, {
    'team/review/SKILL.md': '---\nname: review\ndescription: New\n---\n',
    'team/other/SKILL.md': '---\nname: other\ndescription: Other\n---\n',
  }), async (skills) => {
    await writeFiles(skills, { 'review/SKILL.md': 'Kept\n' });
    const rename = fsSync.renameSync;
    // Every rename onto the installed skill fails: the new copy cannot take its place, and the old one cannot come back.
    const renames = vi.spyOn(fsSync, 'renameSync').mockImplementation((from: fsSync.PathLike, to: fsSync.PathLike) => {
      if (to === path.join(skills, 'review')) throw new Error('rename failed');
      rename(from, to);
    });
    try {
      const result = await installSkillsFromRepository({
        source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
        selections: [{ skillDir: 'team/review' }, { skillDir: 'team/other' }], conflictPolicy: 'overwriteAll',
      });
      const staging = (await fs.readdir(skills)).filter((name) => name.startsWith('.skill-install-'));
      expect(staging).toHaveLength(1);
      const kept = path.join(skills, staging[0] ?? '', 'previous');
      expect(result).toMatchObject({ ok: true, installed: [{ skillName: 'other' }], skipped: [{ skillName: 'review', reason: `rename failed. The installed skill could not be put back; it is kept in ${kept}` }] });
      expect(await fs.readFile(path.join(kept, 'SKILL.md'), 'utf8')).toBe('Kept\n');
    } finally {
      renames.mockRestore();
    }
  });
});

// Recording `review` fails, and so does moving its new copy out of the way.
const installWithStuckCopy = async (skills: string) => {
  const rename = fsSync.renameSync;
  const renames = vi.spyOn(fsSync, 'renameSync').mockImplementation((from: fsSync.PathLike, to: fsSync.PathLike) => {
    if (from === path.join(skills, 'review') && String(to).endsWith(`${path.sep}next`)) throw new Error('rename failed');
    rename(from, to);
  });
  try {
    return await installSkillsFromRepository({
      source: 'https://library.invalid/example/repository#main', scope: 'user', userSkillDir: skills,
      selections: [{ skillDir: 'team/review' }, { skillDir: 'team/other' }], conflictPolicy: 'overwriteAll',
      recordInstall: (skill) => {
        if (skill.skillName === 'review') throw new Error('record failed');
      },
    });
  } finally {
    renames.mockRestore();
  }
};
const reviewAndOther = (local: string) => writeFiles(local, {
  'team/review/SKILL.md': '---\nname: review\ndescription: New\n---\n',
  'team/other/SKILL.md': '---\nname: other\ndescription: Other\n---\n',
});

it('reports a new copy it could not take back and installs the other selections', async () => {
  await withRepository(reviewAndOther, async (skills) => {
    expect(await installWithStuckCopy(skills)).toMatchObject({ ok: true, installed: [{ skillName: 'other' }], skipped: [{ skillName: 'review', reason: `record failed. The new copy could not be taken back; it stays in ${path.join(skills, 'review')}` }] });
  });
});

it('reports a new copy it could not take back and where the installed skill is kept', async () => {
  await withRepository(reviewAndOther, async (skills) => {
    await writeFiles(skills, { 'review/SKILL.md': 'Kept\n' });
    const result = await installWithStuckCopy(skills);
    const staging = (await fs.readdir(skills)).filter((name) => name.startsWith('.skill-install-'));
    expect(staging).toHaveLength(1);
    const kept = path.join(skills, staging[0] ?? '', 'previous');
    expect(result).toMatchObject({ ok: true, installed: [{ skillName: 'other' }], skipped: [{ skillName: 'review', reason: `record failed. The new copy could not be taken back; it stays in ${path.join(skills, 'review')}, and the installed skill is kept in ${kept}` }] });
    expect(await fs.readFile(path.join(kept, 'SKILL.md'), 'utf8')).toBe('Kept\n');
  });
});

it('installs a skill under a folder whose name starts with two dots', async () => {
  await withRepository((local) => writeFiles(local, { '..team/review/SKILL.md': '---\nname: review\ndescription: Dotted\n---\n' }), async (skills) => {
    expect(await install(skills, '..team/review')).toMatchObject({ ok: true, installed: [{ skillName: 'review', skillDir: '..team/review' }], skipped: [] });
    expect(await fs.readFile(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toContain('Dotted');
  });
});

it.runIf(path.sep === '/')('installs the skill of a folder whose name starts with a space, not the one without it', async () => {
  await withRepository((local) => writeFiles(local, {
    ' team/review/SKILL.md': '---\nname: review\ndescription: Spaced\n---\n',
    'team/review/SKILL.md': '---\nname: review\ndescription: Plain\n---\n',
  }), async (skills) => {
    expect(await install(skills, ' team/review')).toMatchObject({ ok: true, installed: [{ skillName: 'review', skillDir: ' team/review' }] });
    expect(await fs.readFile(path.join(skills, 'review', 'SKILL.md'), 'utf8')).toContain('Spaced');
  });
});

it('installs every file of a skill whose folder name Git could read as a pattern, not the skill the pattern matches', async () => {
  await withRepository((local) => writeFiles(local, {
    '.gitattributes': '*.txt text eol=crlf\n',
    'skills[1]/a/SKILL.md': '---\nname: a\ndescription: Bracket\n---\n',
    'skills[1]/a/docs/guide.txt': 'one\ntwo\n',
    'skills1/a/SKILL.md': '---\nname: a\ndescription: Plain\n---\n',
  }), async (skills) => {
    expect(await install(skills, 'skills[1]/a')).toMatchObject({ ok: true, installed: [{ skillName: 'a', skillDir: 'skills[1]/a' }], skipped: [] });
    const installed = await fs.readdir(path.join(skills, 'a'), { recursive: true });
    expect(installed.filter((name) => name !== SKILL_INSTALLATION_MARKER).sort()).toEqual(['SKILL.md', 'docs', path.join('docs', 'guide.txt')]);
    expect(await fs.readFile(path.join(skills, 'a', 'SKILL.md'), 'utf8')).toContain('Bracket');
    expect(await fs.readFile(path.join(skills, 'a', 'docs', 'guide.txt'), 'utf8')).toBe('one\r\ntwo\r\n');
  });
});
