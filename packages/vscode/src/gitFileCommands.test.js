import { afterEach, describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execGit } from './bridge-git-process-runtime';
import { getGitDiff, revertGitFile, stageGitFiles, unstageGitFiles } from './gitFileCommands';

// As a Git pattern, `page[1].ts` also matches `page1.ts`.
const BRACKET = 'page[1].ts';
const PLAIN = 'page1.ts';
const PATHSPEC_MODES = ['GIT_LITERAL_PATHSPECS', 'GIT_GLOB_PATHSPECS', 'GIT_NOGLOB_PATHSPECS', 'GIT_ICASE_PATHSPECS'];
const tempDirs = [];
const runGit = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const write = (repo, name, content) => fs.writeFileSync(path.join(repo, name), content);
const read = (repo, name) => (fs.existsSync(path.join(repo, name)) ? fs.readFileSync(path.join(repo, name), 'utf8') : null);
const staged = (repo) => runGit(repo, ['diff', '--cached', '--name-only', '-z']).split('\0').filter(Boolean);

const repoWith = (committedFiles) => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-vscode-literal-'));
  tempDirs.push(repo);
  runGit(repo, ['init', '-b', 'main']);
  runGit(repo, ['config', 'user.email', 'test@example.com']);
  runGit(repo, ['config', 'user.name', 'Test User']);
  runGit(repo, ['config', 'core.autocrlf', 'false']);
  write(repo, 'README.md', '# pages\n');
  for (const [name, content] of Object.entries(committedFiles)) write(repo, name, content);
  runGit(repo, ['add', '.']);
  runGit(repo, ['commit', '-m', 'Initial commit']);
  return repo;
};

afterEach(() => {
  for (const name of PATHSPEC_MODES) {
    delete process.env[name];
    delete process.env[name.toLowerCase()];
  }
  for (const dir of tempDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('VS Code Git file commands on a name that reads as a pattern', () => {
  it.each([
    ['both files are committed', { [BRACKET]: 'committed bracket\n', [PLAIN]: 'committed plain\n' }, 'committed bracket\n'],
    ['both files are new', {}, null],
  ])('reverts only the named file when %s', async (_case, committedFiles, revertedBracket) => {
    const repo = repoWith(committedFiles);
    write(repo, BRACKET, 'edited bracket\n');
    write(repo, PLAIN, 'edited plain\n');
    await revertGitFile(execGit, repo, BRACKET);
    expect(read(repo, BRACKET)).toBe(revertedBracket);
    expect(read(repo, PLAIN)).toBe('edited plain\n');
  });

  it('stages and unstages only the named file', async () => {
    const repo = repoWith({});
    write(repo, BRACKET, 'new bracket\n');
    write(repo, PLAIN, 'new plain\n');
    await stageGitFiles(execGit, repo, [BRACKET]);
    expect(staged(repo)).toEqual([BRACKET]);

    await stageGitFiles(execGit, repo, [PLAIN]);
    await unstageGitFiles(execGit, repo, [BRACKET]);
    expect(staged(repo)).toEqual([PLAIN]);
  });

  it('diffs only the named file', async () => {
    const repo = repoWith({ [BRACKET]: 'committed bracket\n', [PLAIN]: 'committed plain\n' });
    write(repo, BRACKET, 'edited bracket\n');
    write(repo, PLAIN, 'edited plain\n');
    runGit(repo, ['add', '.']);
    const { diff } = await getGitDiff(execGit, repo, BRACKET, true);
    expect(diff).toContain(`diff --git a/${BRACKET} b/${BRACKET}`);
    expect(diff).not.toContain(PLAIN);
  });

  it.if(path.sep === '/')('stages and unstages names with leading, trailing or only spaces', async () => {
    const repo = repoWith({});
    write(repo, 'note', 'plain\n');
    write(repo, ' note', 'leading space\n');
    write(repo, 'note ', 'trailing space\n');
    write(repo, '   ', 'only spaces\n');
    const exactNames = ['   ', ' note', 'note '];
    await stageGitFiles(execGit, repo, exactNames);
    expect(staged(repo)).toEqual(exactNames);

    await stageGitFiles(execGit, repo, ['note']);
    await unstageGitFiles(execGit, repo, exactNames);
    expect(staged(repo)).toEqual(['note']);
  });

  it.if(path.sep === '/')('diffs the POSIX file whose name holds a backslash, not the file in the folder of that name', async () => {
    const repo = repoWith({ 'dir\\file.ts': 'committed backslash\n' });
    fs.mkdirSync(path.join(repo, 'dir'));
    write(repo, 'dir/file.ts', 'committed slash\n');
    runGit(repo, ['add', '.']);
    runGit(repo, ['commit', '-m', 'Add the slash file']);
    write(repo, 'dir\\file.ts', 'edited backslash\n');
    write(repo, 'dir/file.ts', 'edited slash\n');
    const { diff } = await getGitDiff(execGit, repo, 'dir\\file.ts');
    expect(diff).toContain('+edited backslash');
    expect(diff).not.toContain('edited slash');
  });

  it.if(path.sep === '/')('diffs the staged deletion of a name that starts with a colon', async () => {
    const repo = repoWith({ ':notes.txt': 'committed notes\n' });
    runGit(repo, ['rm', '--quiet', '--', ':(literal):notes.txt']);
    expect((await getGitDiff(execGit, repo, ':notes.txt', true)).diff).toContain('deleted file mode');
  });

  it('stages a new file and reverts a tracked edit when VS Code inherits Git literal pathspec mode', async () => {
    const repo = repoWith({ note: 'committed\n' });
    process.env.GIT_LITERAL_PATHSPECS = '1';
    write(repo, BRACKET, 'new bracket\n');
    await stageGitFiles(execGit, repo, [BRACKET]);
    expect(staged(repo)).toEqual([BRACKET]);

    write(repo, 'note', 'edited\n');
    await revertGitFile(execGit, repo, 'note');
    expect(read(repo, 'note')).toBe('committed\n');
  });

  it('diffs a staged deletion when VS Code inherits case-insensitive pathspec mode', async () => {
    const repo = repoWith({ 'logo.png': 'committed image' });
    runGit(repo, ['rm', '--quiet', '--', 'logo.png']);
    process.env.GIT_ICASE_PATHSPECS = '1';
    expect((await getGitDiff(execGit, repo, 'logo.png', true)).diff).toContain('deleted file mode');
  });

  it('keeps every spelling of the pathspec mode variables away from Git', async () => {
    const repo = repoWith({});
    for (const name of PATHSPEC_MODES) process.env[name.toLowerCase()] = '1';
    // The child prints only these variables, and GIT_TERMINAL_PROMPT shows that it ran.
    const result = await execGit(['-c', `alias.show-modes=!env | grep -iE '^(GIT_TERMINAL_PROMPT|${PATHSPEC_MODES.join('|')})='`, 'show-modes'], repo);
    expect(result.stdout).toBe('GIT_TERMINAL_PROMPT=0\n');
  });
});
