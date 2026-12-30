import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import { classifyHookRead } from './read-scope.js';
import { createHookRunner } from './runner.js';

const temporaryDirectories = [];

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map((directory) => fs.rm(directory, { recursive: true, force: true })));
});

const SCRIPT_SOURCE = `import fs from "node:fs";
const [mode = "record", arg = "", extra = ""] = (process.argv[2] ?? "").split("|");
let raw = "";
for await (const chunk of process.stdin) raw += chunk;
const payload = JSON.parse(raw);
if (mode === "record") {
  if (arg) fs.writeFileSync(arg, JSON.stringify({ cwd: process.cwd(), payload }));
} else if (mode === "exit2") {
  process.stderr.write(arg);
  process.exit(2);
} else if (mode === "exit2json") {
  process.stdout.write(JSON.stringify({ reason: arg || "json reason" }));
  process.exit(2);
} else if (mode === "block") {
  process.stdout.write(JSON.stringify({ decision: "block", reason: arg || "json blocked" }));
} else if (mode === "skip") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { skipped: true, ...(arg && { decision: arg }) } }));
} else if (mode === "lock") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { lockInput: true } }));
} else if (mode === "ask-tool") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { permissionDecision: "ask", permissionDecisionReason: payload.tool_input?.approvalReason || "needs consent" } }));
} else if (mode === "deny-tool") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "deny", permissionDecisionReason: arg || "tool denied" } }));
} else if (mode === "update") {
  const input = payload.tool_input && typeof payload.tool_input === "object" ? payload.tool_input : {};
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: "allow", updatedInput: { ...input, changed: true } } }));
} else if (mode === "warning") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { warning: arg || "optional dependency failed" } }));
} else if (mode === "notice") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: JSON.parse(arg) }));
  if (extra) process.exit(Number(extra));
} else if (mode === "warning-deny") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { warning: "optional dependency failed", decision: "deny", permissionDecisionReason: "guard denied" } }));
} else if (mode === "warning-ask") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { warning: "optional dependency failed", permissionDecision: "ask", permissionDecisionReason: payload.tool_input?.approvalReason || "needs consent" } }));
} else if (mode === "warning-fail") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { warning: "optional dependency failed" } }));
  process.exit(3);
} else if (mode === "warning-truncated") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { warning: "x".repeat(70_000) } }));
} else if (mode === "context") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: arg || "extra context" } }));
} else if (mode === "tool-context") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", additionalContext: arg || "tool context" } }));
} else if (mode === "session-context") {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: arg || "session context" } }));
} else if (mode === "permission") {
  process.stdout.write(JSON.stringify({ decision: arg || "deny", message: extra || "because" }));
} else if (mode === "permission-message") {
  process.stdout.write(JSON.stringify({ message: arg || "note" }));
} else if (mode === "invalid") {
  process.stdout.write("not json");
} else if (mode === "log-block") {
  process.stdout.write("debug log\\n" + JSON.stringify({ decision: "block", reason: "logged block" }));
} else if (mode === "blank") {
  process.stdout.write("   \\n");
} else if (mode === "big-block") {
  process.stdout.write(JSON.stringify({ decision: "block", reason: "x".repeat(70000) }));
} else if (mode === "big-stderr") {
  process.stderr.write("e".repeat(70000));
} else if (mode === "fail") {
  process.stderr.write("boom");
  process.exit(3);
} else if (mode === "sleep") {
  setTimeout(() => {}, 10000);
}
`;

const eventHook = (overrides = {}, scope = 'global') => ({
  scope,
  hook: {
    id: 'h1',
    name: 'Hook',
    event: 'PreToolUse',
    matcher: '',
    command: 'record',
    timeoutMs: 5_000,
    enabled: true,
    ...overrides,
  },
});

const createFixture = async (overrides = {}) => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-hooks-runner-'));
  temporaryDirectories.push(directory);
  const scriptPath = path.join(directory, 'hook-script.mjs');
  await fs.writeFile(scriptPath, SCRIPT_SOURCE);
  const runner = createHookRunner({
    spawn,
    shell: process.execPath,
    shellFlag: scriptPath,
    ...overrides,
  });
  return { directory, runner };
};

const git = (root, args, input) => execFileSync('git', ['-C', root, ...args], {
  encoding: 'utf8', input, env: { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' },
});

const gitScope = (root, command) => classifyHookRead({ tool_name: 'shell', tool_input: { command } }, root);

describe.skipIf(process.platform === 'win32')('Git read consent', () => {
  it('refuses a marker that falls through to the parent repository', async () => {
    const { directory } = await createFixture();
    const root = await fs.realpath(directory);
    git(root, ['init', '-q']);
    const child = path.join(root, 'child');
    await fs.mkdir(path.join(child, '.git'), { recursive: true });
    expect(git(child, ['rev-parse', '--show-toplevel']).trim()).toBe(root);
    expect(await gitScope(child, 'git status')).toBeUndefined();
  });

  it('keeps a nested repository separate from its parent', async () => {
    const { directory } = await createFixture();
    const root = await fs.realpath(directory);
    git(root, ['init', '-q']);
    const child = path.join(root, 'child');
    git(root, ['init', '-q', child]);
    await fs.writeFile(path.join(child, 'main.ts'), '');
    expect(await gitScope(child, 'git status')).toMatchObject({ kind: 'git-status', target: child });
    expect(await gitScope(root, 'git -C child status')).toBeUndefined();
    expect(await gitScope(child, 'git -C .. status')).toBeUndefined();
    expect(await gitScope(root, 'git diff -- child/main.ts')).toBeUndefined();
  });

  it('requires a linked worktree to point back to this checkout', async () => {
    const { directory } = await createFixture();
    const root = await fs.realpath(directory);
    git(root, ['init', '-q']);
    const linked = path.join(root, 'linked');
    const marker = path.join(linked, '.git');
    const admin = path.join(root, '.git', 'worktrees', 'linked');
    await fs.mkdir(linked);
    await fs.mkdir(admin, { recursive: true });
    await fs.writeFile(marker, `gitdir: ${admin}\n`);
    await fs.writeFile(path.join(admin, 'commondir'), '../..\n');
    await fs.writeFile(path.join(admin, 'HEAD'), 'ref: refs/heads/linked\n');
    await fs.writeFile(path.join(admin, 'gitdir'), `${marker}\n`);
    expect(git(linked, ['rev-parse', '--show-toplevel']).trim()).toBe(linked);
    expect(await gitScope(linked, 'git status')).toMatchObject({ target: linked });
    await fs.writeFile(path.join(admin, 'gitdir'), `${root}/elsewhere/.git\n`);
    expect(await gitScope(linked, 'git status')).toBeUndefined();
    await fs.writeFile(marker, `gitdir: ${root}/.git\n`);
    expect(await gitScope(linked, 'git status')).toBeUndefined();
  });

  it('rejects a repository whose configured worktree is outside the session directory', async () => {
    const { directory } = await createFixture();
    const parent = await fs.realpath(directory);
    const root = path.join(parent, 'project');
    const other = path.join(parent, 'elsewhere');
    git(parent, ['init', '-q', root]);
    await fs.mkdir(other);
    await fs.writeFile(path.join(root, 'main.ts'), '');
    await fs.appendFile(path.join(root, '.git/config'), '\n[core]\nworktree = ../../elsewhere\n');
    expect(git(root, ['rev-parse', '--show-toplevel']).trim()).toBe(other);
    expect(await gitScope(root, 'git status')).toBeUndefined();
    expect(await gitScope(root, 'git diff -- main.ts')).toBeUndefined();
  });

  it('does not trust inherited Git overrides or a different hook working root', async () => {
    const { directory } = await createFixture();
    const root = await fs.realpath(directory);
    git(root, ['init', '-q']);
    const input = {
      event: 'PreToolUse', sessionID: 's', directory: root, workingDirectory: root,
      data: { tool_name: 'bash', tool_use_id: 't', tool_input: { command: 'git status' } },
    };
    const ask = eventHook({ command: 'ask-tool' });
    for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_COMMON_DIR', 'GIT_ICASE_PATHSPECS']) {
      const { runner } = await createFixture({ env: { ...process.env, [name]: '1' } });
      expect((await runner.run([ask], input)).blocked.readScope, name).toBeUndefined();
    }
    const { runner, directory: other } = await createFixture();
    expect((await runner.run([ask], { ...input, workingDirectory: other })).blocked.readScope).toBeUndefined();
  });

  it('keeps descendants of a former directory out of file diffs and history', async () => {
    const { directory } = await createFixture();
    const root = await fs.realpath(directory);
    git(root, ['init', '-q', '-b', 'main']);
    const revision = (time, file, content) => `commit refs/heads/main\ncommitter Test <test@example.com> ${time} +0000\ndata 4\ntest\ndeleteall\nM 100644 inline ${file}\ndata 1\n${content}\n\n`;
    const older = revision(1700000000, 'src/main.ts/nested/hidden.txt', 'a');
    const newer = revision(1700000001, 'src/main.ts', 'x');
    git(root, ['fast-import', '--quiet'], older + newer);
    await fs.mkdir(path.join(root, 'src'));
    await fs.writeFile(path.join(root, 'src/main.ts'), 'x');
    await fs.writeFile(path.join(root, 'src/other.ts'), 'x');
    git(root, ['read-tree', 'HEAD^']);
    const file = 'src/main.ts';
    expect(git(root, ['diff', '--name-only', '--', file])).toContain('nested/hidden.txt');
    expect(git(root, ['diff', '--cached', '--name-only', '--', file])).toContain('nested/hidden.txt');
    expect(git(root, ['log', '--name-only', '--', file])).toContain('nested/hidden.txt');
    for (const action of ['diff', 'diff --cached', 'log --stat', 'log --name-only']) {
      expect(await gitScope(root, `git ${action} -- ${file}`), action).toBeUndefined();
      expect(await gitScope(root, `git ${action} -- src/other.ts`)).toMatchObject({ target: root });
    }
    git(root, ['read-tree', 'HEAD']);
    expect(await gitScope(root, `git log --oneline -- ${file}`)).toBeUndefined();
    expect(await gitScope(root, `git diff -- ${file}`)).toMatchObject({ kind: 'git-diff' });
    git(root, ['update-ref', 'HEAD', 'HEAD^']);
    expect(git(root, ['diff', '--cached', '--name-only', '--', file])).toContain('nested/hidden.txt');
    expect(await gitScope(root, `git diff --staged -- ${file}`)).toBeUndefined();
  });
});

describe('hook runner', () => {
  it('keeps only verified result fields and never treats exit zero as a memory report', async () => {
    const { directory, runner } = await createFixture();
    const usage = { version: 1, component: 'hindsight', code: 'usage', recall: 'start', docs: 'current', memory: 'retained' };
    const command = (notice, warning, code = 0) => `notice|${JSON.stringify({ notice, warning })}|${code}`;
    const result = await runner.run([
      'blank', command({ ...usage, topic: 'hook-results', raw: 'private memory' }),
      command({ ...usage, topic: 'raw prompt' }), command({ ...usage, docs: undefined }),
      command({ ...usage, version: 2 }), command(usage, 'check failed'), command(usage, undefined, 3),
      command({ version: 1, component: 'question', code: 'question_pending' }),
    ].map((value, i) => eventHook({ id: `h${i}`, event: 'Stop', command: value })), {
      event: 'Stop', sessionID: 'ses', directory, workingDirectory: directory, data: { message_id: 'msg' },
    });
    expect(result.outcomes.map((entry) => entry.notice)).toEqual([
      undefined, { ...usage, topic: 'hook-results' }, usage, undefined, undefined, undefined, undefined,
      { version: 1, component: 'question', code: 'question_pending' },
    ]);
    expect(result.outcomes[5]).toMatchObject({ status: 'error', warning: true });
    expect(result.outcomes[6]).toMatchObject({ status: 'error', exitCode: 3 });
  });

  it('keeps prompt context and tool blocks independent from the notice', async () => {
    const { directory, runner } = await createFixture();
    const run = async (event, fields) => runner.run([eventHook({ event, command: `notice|${JSON.stringify(fields)}` })], {
      event, directory, workingDirectory: directory, data: {},
    });
    const notice = { version: 1, component: 'memory', code: 'published' };
    const prompt = await run('UserPromptSubmit', { additionalContext: 'private instructions', notice });
    expect(prompt.additionalContext).toBe('private instructions');
    expect(prompt.outcomes[0].notice).toEqual(notice);
    const block = await run('PreToolUse', {
      notice: { version: 1, component: 'guard', code: 'checked' }, permissionDecision: 'deny', permissionDecisionReason: 'policy',
    });
    expect(block.blocked).toEqual({ reason: 'policy' });
    expect(block.outcomes[0]).not.toHaveProperty('notice');
  });

  it('identifies a single literal PR query after all guards finish, independently of the agent description', async () => {
    const { directory, runner } = await createFixture();
    const ask = eventHook({ command: 'ask-tool' });
    const run = async (command, hooks = [ask], extra = {}) => (await runner.run(hooks, {
      event: 'PreToolUse', sessionID: 's', directory, workingDirectory: directory,
      data: { tool_name: 'shell', tool_use_id: 't', tool_input: { command, description: 'Read reviews', ...extra } },
    })).blocked;
    const query = 'query { repository(owner:"team",name:"app") {pullRequest(number:17) { url state merged mergeCommit {oid} headRefOid reviewThreads(last:100) {totalCount nodes {id isResolved isOutdated path line comments(last:5) {nodes {databaseId viewerDidAuthor url updatedAt body}}}} reviews(last:100) {totalCount nodes {state url body}} comments(last:100) {nodes {body}} }}}';
    const base = `gh api graphql -f query='${query}'`;
    const command = `${base} --jq '.data.repository.pullRequest | {newReviews:[.reviews.nodes[] | select(.updatedAt > "2026-01-01T00:00:00Z")]}'`;
    const pr = { kind: 'pull-request', target: 'team/app', number: 17 };
    expect((await run(command)).readScope).toEqual(pr);
    expect((await run('gh pr view 17 --repo team/app --json state,reviews')).readScope).toEqual(pr);
    expect((await run('gh api repos/team/app/pulls/17/comments')).readScope).toEqual(pr);
    for (const other of [
      base.replace('query {', 'mutation {'), base.replace('query {', 'query { viewer { login }'),
      base.replace('url state', 'repository { name }'), base.replace('url state', 'headRepository { name }'),
      base.replace('url state', 'url ...More'), base.replace('url state', 'url #'),
      base.replace('team', '$owner'), `${base} -f query='mutation {anything}'`,
      `${base} --hostname example.org`, `${base} --input payload`, `${command} && git push`,
      `${command}\ngit push`, `${command} > out`, `${command} | sh`, `${base} --jq 'x'$(other)`,
      `${base} --jq 'env'`, `${base} --jq '.data | inputs'`, `${base} --jq 'include "other"'`,
      'gh pr view 17', 'gh pr merge 17 --repo team/app', 'gh api repos/team/app/pulls/17 -X DELETE',
      'gh run view 1 --repo team/app --log', 'gh run view 1 --repo team/app --json status --web',
      'gh run rerun 1 --repo team/app', 'gh pr view 17 -R team/app --json headRepository',
      'git diff --output=out', 'git status; git push', 'git status -- ../elsewhere',
      'git log --exec=cmd', 'git diff -- $(other)', 'git diff -- .env', 'git push',
    ]) expect((await run(other)).readScope, other).toBeUndefined();
    expect((await run(base, [ask], { env: { GH_HOST: 'other' } })).readScope).toBeUndefined();
    expect((await run(base, [ask, eventHook({ id: 'other', command: 'ask-tool' })])).readScope).toBeUndefined();
    expect((await run(base, [ask, eventHook({ id: 'other', command: 'update' })])).readScope).toBeUndefined();
    expect((await run(base, [ask, eventHook({ id: 'other', command: 'deny-tool' })]))).toEqual({ reason: 'tool denied' });
  });

  it('keeps local source reads inside the actual project directory and separates git commands', async () => {
    const { directory, runner } = await createFixture();
    const root = await fs.realpath(directory);
    const scope = async (tool, input) => (await runner.run([eventHook({ command: 'ask-tool' })], {
      event: 'PreToolUse', sessionID: 's', directory: root, workingDirectory: root,
      data: { tool_name: tool, tool_use_id: 't', tool_input: input },
    })).blocked.readScope;
    await fs.writeFile(path.join(root, 'a.ts'), '');
    await fs.symlink('a.ts', path.join(root, 'link.ts'));
    await fs.mkdir(path.join(root, 'src'));
    await fs.writeFile(path.join(root, 'src', 'b.ts'), '');
    await fs.symlink('src', path.join(root, 'sym'));
    expect(await scope('read', { path: 'a.ts', limit: 10 })).toMatchObject({ kind: 'source', target: root });
    expect(await scope('read', { path: path.join(root, 'a.ts') })).toMatchObject({ kind: 'source', target: root });
    expect(await scope('read', { path: 'src/b.ts' })).toMatchObject({ kind: 'source', target: root });
    for (const file of ['link.ts', 'sym/b.ts', '../other.ts', '.env', 'credentials.ts', '.git/config', 'missing.ts']) {
      expect(await scope('read', { path: file })).toBeUndefined();
    }
    await fs.writeFile(path.join(root, 'src', 'credentials.ts'), '');
    await fs.mkdir(path.join(root, '.hidden'));
    await fs.writeFile(path.join(root, '.hidden', 'main.ts'), '');
    expect(await scope('grep', { pattern: 'hello', path: 'src', include: '*.ts' })).toBeUndefined();
    expect(await scope('glob', { pattern: '**/*.ts' })).toBeUndefined();
    for (const pattern of ['../*.ts', '/other/*.ts', '**/.env', 'foo{../a,b}.ts', '**/*', 'sym/*.ts', 'credentials.ts']) {
      expect(await scope('glob', { pattern })).toBeUndefined();
    }
    expect(await scope('grep', { pattern: 'hello', path: 'sym', include: '*.ts' })).toBeUndefined();
    expect(await scope('grep', { pattern: 'hello', include: '*.env' })).toBeUndefined();
    expect(await scope('grep', { pattern: 'hello', include: '**/secret*.ts' })).toBeUndefined();
    expect(await scope('grep', { pattern: 'hello', include: '*.ts', follow: true })).toBeUndefined();
    expect(await scope('shell', { command: 'git status' })).toBeUndefined();
    git(root, ['init', '-q']);
    for (const command of ['git status --short', 'git diff -- a.ts', 'git log --oneline -- src/b.ts']) {
      expect(await scope('shell', { command })).toMatchObject({ kind: `git-${command.split(' ')[1]}`, target: root });
    }
    for (const action of ['diff', 'log']) {
      for (const suffix of ['', ' --', ' -- src', ' -- a.ts src', ' -- missing.ts', ' -- src/credentials.ts', ' -- sym/b.ts']) {
        const command = `git ${action}${suffix}`;
        expect(await scope('shell', { command }), command).toBeUndefined();
      }
    }
    expect(await scope('shell', { command: 'git diff -- a.ts', workdir: '../other' })).toBeUndefined();
  });

  it('rechecks project shell overrides without running an environment command for consent', async () => {
    let names = [];
    const { directory, runner } = await createFixture({ agentShellVariableNames: async () => names });
    const root = await fs.realpath(directory);
    git(root, ['init', '-q']);
    const scope = async command => (await runner.run([eventHook({ command: 'ask-tool' })], {
      event: 'PreToolUse', sessionID: 's', directory: root, workingDirectory: root,
      data: { tool_name: 'shell', tool_use_id: 't', tool_input: { command } },
    })).blocked.readScope;
    const query = 'gh pr view 12 -R team/app';
    expect(await scope(query)).toMatchObject({ target: 'team/app' });
    for (names of [['GIT_DIR'], ['GIT_WORK_TREE'], ['PATH'], ['GIT_CONFIG_COUNT'], ['GIT_ICASE_PATHSPECS'], null]) {
      expect(await scope('git status')).toBeUndefined();
    }
    names = ['GH_HOST'];
    expect(await scope(query)).toBeUndefined();
    names = ['LANG'];
    expect(await scope(query)).toMatchObject({ target: 'team/app' });
  });

  it.each(['UserPromptSubmit', 'PreToolUse', 'PostToolUse', 'PermissionRequest', 'PreCompact', 'SessionStart', 'Interrupt', 'SessionEnd', 'Stop', 'ModelRequest', 'ModelResolve'])('records a warning and continues for %s without model context', async (event) => {
    const { directory, runner } = await createFixture();
    const record = path.join(directory, 'later.json');
    const result = await runner.run([
      eventHook({ event, command: 'warning' }),
      eventHook({ id: 'later', event, command: `record|${record}` }),
    ], { event, directory, workingDirectory: directory, data: { tool_name: 'shell', effect: 'ask' } });
    expect(result.outcomes).toMatchObject([{ status: 'error', warning: true, exitCode: 0, reason: 'optional dependency failed' }, { hookId: 'later', status: 'ok' }]);
    expect(result.blocked).toBeUndefined();
    expect(result.permission).toBeUndefined();
    expect(result.additionalContext).toBeUndefined();
    expect(JSON.parse(await fs.readFile(record, 'utf8')).payload.hook_id).toBe('later');
  });

  it('does not let a warning hide the same guard or a later guard', async () => {
    const { directory, runner } = await createFixture();
    const input = { event: 'PreToolUse', directory, workingDirectory: directory, data: { tool_name: 'shell' } };
    for (const [command, reason] of [['warning-deny', 'guard denied'], ['warning-ask', 'needs consent']]) {
      const result = await runner.run([eventHook({ command })], input);
      expect(result.blocked).toEqual({ reason });
      expect(result.outcomes[0]).toMatchObject({ status: 'blocked', reason });
      expect(result.outcomes[0]).not.toHaveProperty('warning');
    }
    const later = await runner.run([eventHook({ command: 'warning' }), eventHook({ id: 'later', command: 'deny-tool|later denied' })], input);
    expect(later.blocked).toEqual({ reason: 'later denied' });
    expect(later.outcomes).toMatchObject([{ warning: true }, { status: 'blocked', reason: 'later denied' }]);
    const permission = await runner.run([eventHook({ event: 'PermissionRequest', command: 'warning-deny' })], { ...input, event: 'PermissionRequest', data: { action: 'shell', effect: 'ask' } });
    expect(permission.permission?.effect).toBe('deny');
    expect(permission.outcomes[0]).toMatchObject({ status: 'blocked' });
    expect(permission.outcomes[0]).not.toHaveProperty('warning');
    const deferred = await runner.run([eventHook({ command: 'warning-ask' }), eventHook({ id: 'later', command: 'deny-tool|later denied' })], {
      ...input, sessionID: 's', data: { tool_name: 'shell', tool_use_id: 't' },
    });
    expect(deferred.blocked).toEqual({ reason: 'later denied' });
    expect(deferred.outcomes).toMatchObject([{ warning: true }, { status: 'blocked' }]);
  });

  it('does not mistake process failures, truncated output or blank warnings for a non-blocking warning', async () => {
    const { directory, runner } = await createFixture();
    const input = { event: 'UserPromptSubmit', directory, workingDirectory: directory, data: {} };
    for (const command of ['warning-fail', 'warning-truncated', 'invalid']) {
      const result = await runner.run([eventHook({ event: input.event, command })], input);
      expect(result.blocked).toBeDefined();
      expect(result.outcomes[0]).toMatchObject({ status: 'error' });
      expect(result.outcomes[0]).not.toHaveProperty('warning');
    }
    const blank = await runner.run([eventHook({ event: input.event, command: 'warning|  ' })], input);
    expect(blank.outcomes[0]).toMatchObject({ status: 'ok' });
    expect(blank.outcomes[0]).not.toHaveProperty('warning');
  });

  it('blocks a later replacement of an input locked by a policy', async () => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([eventHook({ command: 'lock' }), eventHook({ id: 'next', command: 'update' })],
      { event: 'PreToolUse', directory, workingDirectory: directory, data: { tool_name: 'shell' } });
    expect(result.blocked?.reason).toContain('protected tool input');
  });
  it('keeps consent blocked for older clients and lets later guards veto it', async () => {
    const { directory, runner } = await createFixture();
    const input = { event: 'PreToolUse', directory, workingDirectory: directory, sessionID: 's',
      data: { tool_name: 'shell', tool_use_id: 't', tool_input: { command: 'git push' } } };
    const ask = eventHook({ command: 'ask-tool' });
    const consent = (await runner.run([ask], input)).blocked;
    expect(consent).toEqual({ reason: 'needs consent', requiresApproval: true, policy: expect.stringMatching(/^[a-f0-9]{64}$/) });
    const longReason = async (end) => (await runner.run([ask], {
      ...input, data: { ...input.data, tool_input: { approvalReason: 'a'.repeat(2100) + end } },
    })).blocked;
    const first = await longReason('first');
    const second = await longReason('second');
    expect(first.reason).toBe(second.reason);
    expect(first.policy).not.toBe(second.policy);
    const revised = eventHook({ command: 'ask-tool', timeoutMs: 7000 });
    expect((await runner.run([revised], input)).blocked.policy).not.toBe(consent.policy);
    expect((await runner.run([ask], input)).blocked.policy).toBe(consent.policy);
    expect((await runner.run([ask, eventHook({ id: 'later', command: 'deny-tool' })], input)).blocked)
      .toEqual({ reason: 'tool denied' });
  });
  it.each(['ask-tool', 'fail', 'sleep'])('does not proceed when a tool guard returns %s', async (command) => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([
      eventHook({ command, timeoutMs: command === 'sleep' ? 100 : 5000 }),
      eventHook({ id: 'later', command: 'update' }),
    ], { event: 'PreToolUse', directory, workingDirectory: directory, data: { tool_name: 'shell' } });
    expect(result.blocked?.reason).toContain(command === 'ask-tool' ? 'needs consent' : 'Hook');
    expect(result.ran).toBe(1);
  });
  it('runs matching hooks with the event on stdin and the hook environment', async () => {
    const { directory, runner } = await createFixture();
    const workingDirectory = path.join(directory, 'work');
    const sessionDirectory = path.join(directory, 'session');
    await fs.mkdir(workingDirectory);
    await fs.mkdir(sessionDirectory);
    const bashRecord = path.join(directory, 'bash.json');
    const editRecord = path.join(directory, 'edit.json');
    const allRecord = path.join(directory, 'all.json');
    const hooks = [
      eventHook({ id: 'bash', name: 'Bash guard', matcher: '^bash$', command: `record|${bashRecord}` }),
      eventHook({ id: 'edit', name: 'Edit guard', matcher: '^edit$', command: `record|${editRecord}` }, 'project'),
      eventHook({ id: 'all', name: 'All tools', matcher: '', command: `record|${allRecord}` }),
      eventHook({ id: 'post', name: 'Post', event: 'PostToolUse', command: `record|${path.join(directory, 'post.json')}` }),
    ];

    const result = await runner.run(hooks, {
      event: 'PreToolUse',
      directory: sessionDirectory,
      workingDirectory,
      sessionID: 'ses_1',
      data: { tool_name: 'bash', tool_input: { command: 'ls' }, agent: 'build' },
    });

    expect(result.ran).toBe(2);
    expect(result.blocked).toBeUndefined();
    expect(result.hasUpdatedInput).toBe(false);
    const recorded = JSON.parse(await fs.readFile(bashRecord, 'utf8'));
    expect(recorded.cwd).toBe(workingDirectory);
    expect(recorded.payload).toEqual({
      hook_event_name: 'PreToolUse',
      hook_id: 'bash',
      hook_name: 'Bash guard',
      hook_scope: 'global',
      cwd: workingDirectory,
      directory: sessionDirectory,
      session_id: 'ses_1',
      tool_name: 'bash',
      tool_input: { command: 'ls' },
      agent: 'build',
    });
    await expect(fs.readFile(editRecord, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
    expect(JSON.parse(await fs.readFile(allRecord, 'utf8')).payload.hook_id).toBe('all');
  });

  it('passes updated tool input to later hooks and stops at the first block', async () => {
    const { directory, runner } = await createFixture();
    const secondRecord = path.join(directory, 'second.json');
    const afterBlockRecord = path.join(directory, 'after.json');
    const hooks = [
      eventHook({ id: 'update', name: 'Update', command: 'update' }),
      eventHook({ id: 'second', name: 'Second', command: `record|${secondRecord}` }),
      eventHook({ id: 'deny', name: 'Deny', command: 'deny-tool|no writes' }),
      eventHook({ id: 'after', name: 'After', command: `record|${afterBlockRecord}` }),
    ];

    const result = await runner.run(hooks, {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: { command: 'ls' } },
    });

    expect(result.ran).toBe(3);
    expect(result.blocked).toEqual({ reason: 'no writes' });
    expect(result.hasUpdatedInput).toBe(true);
    expect(result.updatedInput).toEqual({ command: 'ls', changed: true });
    expect(JSON.parse(await fs.readFile(secondRecord, 'utf8')).payload.tool_input).toEqual({ command: 'ls', changed: true });
    await expect(fs.readFile(afterBlockRecord, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('derives block reasons from stderr, JSON stdout and the hook name', async () => {
    const { directory, runner } = await createFixture();
    const run = (command, name = 'Hook') => runner.run([
      eventHook({ id: 'h1', name, command }),
    ], {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: {} },
    });

    expect((await run('exit2|stderr says no')).blocked).toEqual({ reason: 'stderr says no' });
    expect((await run('exit2json|json says no')).blocked).toEqual({ reason: 'json says no' });
    expect((await run('exit2')).blocked).toEqual({ reason: 'Blocked by hook "Hook"' });
    expect((await run('block|json blocked', 'Named')).blocked).toEqual({ reason: 'json blocked' });
  });

  it('aggregates additional context for prompts and blocks on demand', async () => {
    const { directory, runner } = await createFixture();
    const hooks = [
      eventHook({ id: 'a', name: 'A', event: 'UserPromptSubmit', command: 'context|first' }),
      eventHook({ id: 'b', name: 'B', event: 'UserPromptSubmit', command: 'context|second' }),
      eventHook({ id: 'c', name: 'C', event: 'UserPromptSubmit', command: 'record' }),
    ];
    const allowed = await runner.run(hooks, {
      event: 'UserPromptSubmit',
      directory,
      workingDirectory: directory,
      data: { prompt: 'hello' },
    });
    expect(allowed.additionalContext).toBe('first\n\nsecond');
    expect(allowed.blocked).toBeUndefined();

    const blocked = await runner.run([
      eventHook({ id: 'a', name: 'A', event: 'UserPromptSubmit', command: 'context|kept' }),
      eventHook({ id: 'b', name: 'B', event: 'UserPromptSubmit', command: 'block|prompt blocked' }),
      eventHook({ id: 'c', name: 'C', event: 'UserPromptSubmit', command: 'fail' }),
    ], {
      event: 'UserPromptSubmit',
      directory,
      workingDirectory: directory,
      data: { prompt: 'hello' },
    });
    expect(blocked.blocked).toEqual({ reason: 'prompt blocked' });
    expect(blocked.ran).toBe(2);
  });

  it('collects additional context for tool and session-start hooks', async () => {
    const { directory, runner } = await createFixture();
    const tool = await runner.run([
      eventHook({ id: 'a', name: 'A', command: 'tool-context|first tool note' }),
      eventHook({ id: 'b', name: 'B', command: 'tool-context|second tool note' }),
    ], {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: { command: 'ls' } },
    });
    expect(tool.additionalContext).toBe('first tool note\n\nsecond tool note');
    expect(tool.blocked).toBeUndefined();
    expect(tool.ran).toBe(2);

    const session = await runner.run([
      eventHook({ id: 'a', name: 'A', event: 'SessionStart', command: 'session-context|session note' }),
    ], {
      event: 'SessionStart',
      directory,
      workingDirectory: directory,
      data: { agent: 'build' },
    });
    expect(session.additionalContext).toBe('session note');
    expect(session.blocked).toBeUndefined();
  });

  it('merges permission decisions in order, with deny stopping later hooks', async () => {
    const { directory, runner } = await createFixture();
    const run = (hooks, effect = 'ask') => runner.run(hooks, {
      event: 'PermissionRequest',
      directory,
      workingDirectory: directory,
      data: { action: 'bash', resources: ['ls'], effect },
    });

    const allowed = await run([
      eventHook({ id: 'a', name: 'A', event: 'PermissionRequest', command: 'permission|allow|allowed' }),
      eventHook({ id: 'b', name: 'B', event: 'PermissionRequest', command: 'permission-message|note' }),
    ]);
    expect(allowed.permission).toEqual({ effect: 'allow', message: 'note' });

    const denied = await run([
      eventHook({ id: 'a', name: 'A', event: 'PermissionRequest', command: 'permission|deny|no' }),
      eventHook({ id: 'b', name: 'B', event: 'PermissionRequest', command: 'record' }),
    ]);
    expect(denied.permission).toEqual({ effect: 'deny', message: 'no' });
    expect(denied.ran).toBe(1);

    const blockedByExit = await run([
      eventHook({ id: 'a', name: 'A', event: 'PermissionRequest', command: 'exit2|blocked by code' }),
    ]);
    expect(blockedByExit.permission).toEqual({ effect: 'deny', message: 'blocked by code' });

    const untouched = await run([]);
    expect(untouched.permission).toBeUndefined();
    expect(untouched.ran).toBe(0);

    const messageOnly = await runner.run([
      eventHook({ id: 'm', name: 'M', event: 'PermissionRequest', command: 'permission-message|note' }),
    ], {
      event: 'PermissionRequest',
      directory,
      workingDirectory: directory,
      data: { action: 'bash', resources: ['ls'] },
    });
    expect(messageOnly.permission).toEqual({ message: 'note' });

    const failed = await run([
      eventHook({ id: 'f', name: 'F', event: 'PermissionRequest', command: 'fail' }),
      eventHook({ id: 'after', name: 'After', event: 'PermissionRequest', command: 'permission|allow|late' }),
    ]);
    expect(failed.permission).toEqual({ effect: 'deny', message: 'Hook command exited with code 3' });
    expect(failed.ran).toBe(1);
  });

  it('matches the agent target for UserPromptSubmit', async () => {
    const { directory, runner } = await createFixture();
    const hooks = [
      eventHook({ id: 'plan', name: 'Plan only', event: 'UserPromptSubmit', matcher: '^plan$', command: 'block|plan only' }),
    ];
    const blocked = await runner.run(hooks, {
      event: 'UserPromptSubmit',
      directory,
      workingDirectory: directory,
      data: { agent: 'plan', prompt: 'hello' },
    });
    expect(blocked.blocked).toEqual({ reason: 'plan only' });

    const unknown = { event: 'UserPromptSubmit', directory, workingDirectory: directory, data: { prompt: 'hello' } };
    expect(await runner.run(hooks, unknown)).toMatchObject({ ran: 0, blocked: { reason: expect.stringContaining('agent') } });
    expect((await runner.run([], unknown)).blocked).toBeUndefined();
    expect((await runner.run([eventHook({ event: 'UserPromptSubmit' })], unknown)).ran).toBe(1);

    const skipped = await runner.run(hooks, {
      event: 'UserPromptSubmit',
      directory,
      workingDirectory: directory,
      data: { agent: 'build', prompt: 'hello' },
    });
    expect(skipped.ran).toBe(0);
  });

  it('fails closed on blocking events when the total run budget is exhausted', async () => {
    const { directory } = await createFixture();
    const scriptPath = path.join(directory, 'hook-script.mjs');
    const runner = createHookRunner({
      spawn,
      shell: process.execPath,
      shellFlag: scriptPath,
      budgetMs: 150,
    });
    const hooks = [
      eventHook({ id: 'slow', name: 'Slow', command: 'sleep', timeoutMs: 5_000 }),
      eventHook({ id: 'after', name: 'After', command: 'block|after' }),
    ];

    const tool = await runner.run(hooks, {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: {} },
    });
    expect(tool.budgetExceeded).toBe(true);
    expect(tool.blocked).toEqual({ reason: 'Hook execution exceeded the total time budget' });
    expect(tool.ran).toBe(1);

    const permission = await runner.run([
      eventHook({ id: 'slow', name: 'Slow', event: 'PermissionRequest', command: 'sleep', timeoutMs: 5_000 }),
      eventHook({ id: 'after', name: 'After', event: 'PermissionRequest', command: 'block|after' }),
    ], {
      event: 'PermissionRequest',
      directory,
      workingDirectory: directory,
      data: { action: 'bash', resources: [], effect: 'ask' },
    });
    expect(permission.budgetExceeded).toBe(true);
    expect(permission.permission).toEqual({ effect: 'deny', message: 'Hook execution exceeded the total time budget' });

    const observed = await runner.run([
      eventHook({ id: 'slow', name: 'Slow', event: 'PostToolUse', command: 'sleep', timeoutMs: 5_000 }),
    ], {
      event: 'PostToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash' },
    });
    expect(observed.budgetExceeded).toBe(true);
    expect(observed.blocked).toBeUndefined();
    expect(observed.permission).toBeUndefined();
  });

  it('runs only matching child hooks with the child identity and returns their context', async () => {
    const { directory, runner } = await createFixture();
    const record = path.join(directory, 'child.json');
    const event = 'SubagentStart';
    const hooks = [
      eventHook({ event, matcher: '^review$', command: `record|${record}` }),
      eventHook({ id: 'other', event, matcher: '^build$', command: 'fail' }),
      eventHook({ id: 'warn', event, command: 'warning' }),
      eventHook({ id: 'child', event, command: 'session-context|child note' }),
      eventHook({ id: 'all', event: 'SessionStart', command: 'fail' }),
    ];
    const input = { event, directory, workingDirectory: directory, sessionID: 'child', data: { agent: 'review', parent_id: 'parent' } };
    const result = await runner.run(hooks, input);
    expect(result).toMatchObject({ ran: 3, additionalContext: 'child note' });
    expect(result.outcomes[1]).toMatchObject({ hookId: 'warn', status: 'error', warning: true });
    expect(JSON.parse(await fs.readFile(record, 'utf8')).payload).toMatchObject({
      session_id: 'child', parent_id: 'parent', hook_event_name: event, agent: 'review',
    });
  });

  it('warns about Stop vetoes without exposing details, blocking, or counting skipped adapters as successes', async () => {
    const { directory, runner } = await createFixture();
    const event = 'Stop';
    const commands = ['skip', 'exit2|PRIVATE', 'block|PRIVATE', 'skip|deny', 'deny-tool|PRIVATE', 'blank'];
    const result = await runner.run(commands.map((command, index) => eventHook({ id: `stop${index}`, event, command })), {
      event, directory, workingDirectory: directory, data: {},
    });
    expect(result.ran).toBe(5);
    expect(result.skipped).toBe(1);
    expect(result.blocked).toBeUndefined();
    expect(result.additionalContext).toBeUndefined();
    expect(JSON.stringify(result)).not.toContain('PRIVATE');
    expect(result.outcomes).toMatchObject([
      ...[2, 0, 0, 0].map((exitCode) => ({ status: 'error', warning: true, exitCode, reason: expect.stringContaining('Stop cannot block') })),
      { hookId: 'stop5', status: 'ok' },
    ]);
  });

  it('does not honor a Stop skip marker on a guard denial', async () => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([eventHook({ command: 'skip|deny' })], {
      event: 'PreToolUse', directory, workingDirectory: directory, data: {},
    });
    expect(result.blocked).toBeDefined();
    expect(result.outcomes[0].status).toBe('blocked');
  });

  it('ignores exit codes and decisions for observe-only events', async () => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([
      eventHook({ id: 'post', name: 'Post', event: 'PostToolUse', command: 'exit2|nope' }),
      eventHook({ id: 'post2', name: 'Post 2', event: 'PostToolUse', command: 'block|nope' }),
      eventHook({ id: 'stop', name: 'Stop', event: 'Stop', command: 'deny-tool|nope' }),
    ], {
      event: 'PostToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', status: 'completed' },
    });
    expect(result.ran).toBe(2);
    expect(result.blocked).toBeUndefined();
    expect(result.permission).toBeUndefined();
    expect(result.outcomes.map((outcome) => outcome.status)).toEqual(['blocked', 'ok']);
  });

  it('fails closed for blocking hooks on failures while observe-only hooks ignore them', async () => {
    const { directory, runner } = await createFixture();
    const run = (command, timeoutMs = 5_000, event = 'PreToolUse') => runner.run([
      eventHook({ id: 'h1', name: 'Hook', event, command, timeoutMs }),
    ], {
      event,
      directory,
      workingDirectory: directory,
      data: event === 'PreToolUse' ? { tool_name: 'bash', tool_input: {} } : { tool_name: 'bash' },
    });

    const failed = await run('fail');
    expect(failed.blocked).toEqual({ reason: 'Hook command exited with code 3' });
    expect(failed.outcomes[0]).toMatchObject({ status: 'error', exitCode: 3 });

    const invalid = await run('invalid');
    expect(invalid.blocked).toEqual({ reason: 'Hook returned invalid JSON output' });
    expect(invalid.outcomes[0]).toMatchObject({ status: 'error', exitCode: 0, reason: 'Hook returned invalid JSON output' });
    expect(invalid.ran).toBe(1);

    const logged = await run('log-block');
    expect(logged.blocked).toEqual({ reason: 'Hook returned invalid JSON output' });
    expect(logged.ran).toBe(1);

    const started = Date.now();
    const timedOut = await run('sleep', 200);
    expect(Date.now() - started).toBeLessThan(4_000);
    expect(timedOut.blocked).toEqual({ reason: 'Hook timed out after 200ms' });
    expect(timedOut.outcomes[0]).toMatchObject({ status: 'error', timedOut: true });

    const missingShell = createHookRunner({
      spawn,
      shell: path.join(directory, 'missing-shell'),
      shellFlag: '-c',
    });
    const spawnFailed = await missingShell.run([
      eventHook({ id: 'h1', name: 'Hook', command: 'record' }),
    ], {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: {} },
    });
    expect(spawnFailed.blocked).toEqual({ reason: 'Hook command could not be started' });
    expect(spawnFailed.outcomes[0]).toMatchObject({ status: 'error' });

    const observed = await run('fail', 5_000, 'PostToolUse');
    expect(observed.blocked).toBeUndefined();
    expect(observed.outcomes[0]).toMatchObject({ status: 'error', exitCode: 3 });
  });

  it('fails closed when hook output overflows and accepts empty stdout', async () => {
    const { directory, runner } = await createFixture();
    const run = (command, event = 'PreToolUse', extra = {}) => runner.run([
      eventHook({ id: 'h1', name: 'Hook', event, command }),
      eventHook({ id: 'later', name: 'Later', event, command: event === 'PermissionRequest' ? 'permission|allow|late' : 'record' }),
    ], {
      event,
      directory,
      workingDirectory: directory,
      data: event === 'PreToolUse'
        ? { tool_name: 'bash', tool_input: {} }
        : event === 'PermissionRequest'
          ? { action: 'bash', resources: [], effect: 'ask', ...extra }
          : { tool_name: 'bash' },
    });

    const bigJson = await run('big-block');
    expect(bigJson.blocked).toEqual({ reason: 'Hook output exceeded 65536 bytes' });
    expect(bigJson.outcomes[0]).toMatchObject({ status: 'error', reason: 'Hook output exceeded 65536 bytes' });
    expect(bigJson.ran).toBe(1);

    const bigStderr = await run('big-stderr');
    expect(bigStderr.blocked).toEqual({ reason: 'Hook output exceeded 65536 bytes' });
    expect(bigStderr.ran).toBe(1);

    const empty = await run('empty');
    expect(empty.blocked).toBeUndefined();
    expect(empty.outcomes[0]).toMatchObject({ status: 'ok', exitCode: 0 });
    expect(empty.ran).toBe(2);

    const blank = await run('blank');
    expect(blank.blocked).toBeUndefined();
    expect(blank.outcomes[0]).toMatchObject({ status: 'ok', exitCode: 0 });
    expect(blank.ran).toBe(2);

    const permission = await run('big-block', 'PermissionRequest');
    expect(permission.permission).toEqual({ effect: 'deny', message: 'Hook output exceeded 65536 bytes' });
    expect(permission.ran).toBe(1);

    const invalidPermission = await run('invalid', 'PermissionRequest');
    expect(invalidPermission.permission).toEqual({ effect: 'deny', message: 'Hook returned invalid JSON output' });
    expect(invalidPermission.ran).toBe(1);

    const observed = await run('big-stderr', 'PostToolUse');
    expect(observed.blocked).toBeUndefined();
    expect(observed.outcomes[0]).toMatchObject({ status: 'error', reason: 'Hook output exceeded 65536 bytes' });

    const invalidObserved = await run('invalid', 'PostToolUse');
    expect(invalidObserved.blocked).toBeUndefined();
    expect(invalidObserved.outcomes[0]).toMatchObject({ status: 'error', exitCode: 0, reason: 'Hook returned invalid JSON output' });
  });

  it('forwards incomplete input to observe-only hook stdin', async () => {
    const { directory, runner } = await createFixture();
    const recordPath = path.join(directory, 'post-incomplete.json');
    const result = await runner.run([
      eventHook({ id: 'post', name: 'Post', event: 'PostToolUse', command: `record|${recordPath}` }),
    ], {
      event: 'PostToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', status: 'completed' },
      inputIncomplete: true,
    });
    expect(result.ran).toBe(1);
    expect(result.blocked).toBeUndefined();
    const recorded = JSON.parse(await fs.readFile(recordPath, 'utf8'));
    expect(recorded.payload.input_incomplete).toBe(true);
    expect(recorded.payload.tool_name).toBe('bash');
  });

  it('does not run matching hooks for incomplete input and leaves unmatched events unchanged', async () => {
    const { directory, runner } = await createFixture();
    const hooks = [
      eventHook({ id: 'tool', name: 'Tool', event: 'PreToolUse', matcher: '^bash$', command: 'update' }),
      eventHook({ id: 'prompt', name: 'Prompt', event: 'UserPromptSubmit', matcher: '^plan$', command: 'block|prompt' }),
      eventHook({ id: 'permission', name: 'Permission', event: 'PermissionRequest', matcher: '^bash$', command: 'permission|allow|allowed' }),
    ];
    const run = (event, data) => runner.run(hooks, {
      event,
      directory,
      workingDirectory: directory,
      data,
      inputIncomplete: true,
    });

    const matchingTool = await run('PreToolUse', { tool_name: 'bash', tool_input: { command: 'ls' } });
    expect(matchingTool.blocked?.reason).toContain('incomplete');
    expect(matchingTool.ran).toBe(0);
    expect(matchingTool.outcomes).toEqual([]);
    expect(matchingTool.hasUpdatedInput).toBe(false);

    const unmatchedTool = await run('PreToolUse', { tool_name: 'edit', tool_input: {} });
    expect(unmatchedTool.blocked).toBeUndefined();
    expect(unmatchedTool.ran).toBe(0);

    const matchingPrompt = await run('UserPromptSubmit', { agent: 'plan', prompt: 'hi' });
    expect(matchingPrompt.blocked?.reason).toContain('incomplete');
    expect(matchingPrompt.ran).toBe(0);

    const unmatchedPrompt = await run('UserPromptSubmit', { agent: 'build', prompt: 'hi' });
    expect(unmatchedPrompt.blocked).toBeUndefined();
    expect(unmatchedPrompt.ran).toBe(0);

    const matchingPermission = await run('PermissionRequest', { action: 'bash', resources: [], effect: 'ask' });
    expect(matchingPermission.permission).toEqual({ effect: 'deny', message: expect.stringContaining('incomplete') });
    expect(matchingPermission.ran).toBe(0);

    const unmatchedPermission = await run('PermissionRequest', { action: 'edit', resources: [], effect: 'ask' });
    expect(unmatchedPermission.permission).toBeUndefined();
    expect(unmatchedPermission.ran).toBe(0);
  });

  it('does not run hooks whose matcher does not match target or whose regex is invalid', async () => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([
      eventHook({ id: 'a', name: 'A', matcher: '^edit$', command: 'fail' }),
      eventHook({ id: 'b', name: 'B', matcher: '([', command: 'fail' }),
      eventHook({ id: 'c', name: 'C', event: 'Interrupt', matcher: '^user$', command: 'fail' }),
    ], {
      event: 'PreToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash', tool_input: {} },
    });
    expect(result.ran).toBe(0);
    expect(result.outcomes).toEqual([]);
  });

  it('matches model and reason targets', async () => {
    const { directory, runner } = await createFixture();
    const result = await runner.run([
      eventHook({ id: 'a', name: 'A', event: 'ModelRequest', matcher: '^anthropic/claude.*', command: 'fail' }),
      eventHook({ id: 'b', name: 'B', event: 'Interrupt', matcher: '^user$', command: 'fail' }),
    ], {
      event: 'Interrupt',
      directory,
      workingDirectory: directory,
      data: { reason: 'user' },
    });
    expect(result.ran).toBe(1);
    expect(result.outcomes[0]).toMatchObject({ status: 'error', exitCode: 3 });

    const matchModel = await runner.run([
      eventHook({ id: 'a', name: 'A', event: 'ModelRequest', matcher: '^anthropic/claude.*', command: 'fail' }),
    ], {
      event: 'ModelRequest',
      directory,
      workingDirectory: directory,
      data: { model: { providerID: 'anthropic', id: 'claude-sonnet' }, kind: 'primary' },
    });
    expect(matchModel.ran).toBe(1);
  });

  it.skipIf(process.platform === 'win32')('uses the default shell to run a command string', async () => {
    const { directory } = await createFixture();
    const output = path.join(directory, 'shell.json');
    const runner = createHookRunner({ spawn });
    const quote = (value) => JSON.stringify(value);
    const command = `${quote(process.execPath)} ${quote(path.join(directory, 'hook-script.mjs'))} ${quote(`record|${output}`)}`;
    const result = await runner.run([eventHook({ id: 'h1', event: 'PostToolUse', command })], {
      event: 'PostToolUse',
      directory,
      workingDirectory: directory,
      data: { tool_name: 'bash' },
    });
    expect(result.outcomes[0]).toMatchObject({ status: 'ok', exitCode: 0 });
    expect(JSON.parse(await fs.readFile(output, 'utf8')).payload.hook_event_name).toBe('PostToolUse');
  });
});
