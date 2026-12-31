import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const load = name => import(pathToFileURL(resolve(process.argv[2], `lib/spaces/${name}.js`)));
const { createCodeIn } = await load('code-in');
const { createCodeOut, firstRedirectedFolder, nameNotAllowedHere } = await load('code-out');
const { SpaceError } = await load('errors');
const { createHostGit } = await load('host-git');
const { IMAGE_ONLY_PATH } = await load('layout');
const { runCommand } = await load('run-command');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'openchamber-transfer-')));
const spaceId = '123456789abc';
const environment = { PATH: process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(root, 'config') };
writeFileSync(environment.GIT_CONFIG_GLOBAL, '[user]\n\tname = Local User\n\temail = local@example.invalid\n[init]\n\tdefaultBranch = main\n');
const repository = join(root, 'проєкт');
const inside = join(root, 'inside');
const bin = join(root, 'bin');
const sh = (cwd, ...args) => execFileSync('git', args, { cwd, env: environment, encoding: 'utf8' });
const refused = code => error => error instanceof SpaceError && error.code === code;
try {
  for (const dir of [repository, join(inside, 'spaces', spaceId), bin]) mkdirSync(dir, { recursive: true });
  const receiver = join(bin, 'receiver.cjs');
  writeFileSync(receiver, `const [, , root, , , , , git, service, path] = process.argv;
if (git !== '/usr/bin/git') process.exit(2);
require('node:child_process').spawn('git', [service, root + path], { stdio: 'inherit' }).on('close', code => { process.exitCode = code; });`);
  writeFileSync(join(bin, 'timeout'), '#!/bin/sh\nshift 3\nexec "$@"\n');
  chmodSync(join(bin, 'timeout'), 0o755);
  const path = `PATH='${bin}:${process.env.PATH}';`;
  const place = {
    execArgv: async () => [process.execPath, receiver, inside],
    async exec(_, argv, options) {
      const [shell, flag, script, ...args] = argv[0] === '/usr/bin/timeout' ? argv.slice(4) : argv;
      assert.deepEqual([shell, flag, script.startsWith(IMAGE_ONLY_PATH)], ['/bin/sh', '-c', true]);
      return runCommand(shell, [flag, path + script.slice(IMAGE_ONLY_PATH.length), ...args.map(arg => arg.startsWith('/spaces/') ? inside + arg : arg)], { ...options, env: environment });
    },
  };
  sh(repository, 'init', '--quiet');
  writeFileSync(join(repository, '.gitignore'), '.env\n');
  writeFileSync(join(repository, 'file.txt'), 'one\n');
  writeFileSync(join(repository, '.env'), 'SYNTHETIC=1\n');
  sh(repository, 'add', '--all');
  sh(repository, 'commit', '--quiet', '-m', 'first');
  sh(repository, 'commit', '--quiet', '--allow-empty', '-m', 'second');
  writeFileSync(join(repository, 'file.txt'), 'one\nlocal\n');
  writeFileSync(join(repository, 'новий.txt'), 'untracked\n');
  const git = createHostGit({ runCommand, environment });
  const input = createCodeIn({ git, place, temporaryDirectory: root });
  const output = createCodeOut({ git, place, temporaryDirectory: root });
  const status = sh(repository, 'status', '--porcelain');
  const taken = await input.bringCodeIn({ repository, spaceId });
  const { spacePath, base } = taken;
  const work = inside + spacePath;
  assert.equal(sh(work, 'status', '--porcelain'), status);
  assert.equal(existsSync(join(work, '.env')), false);
  assert.deepEqual(taken.identityCopied, { name: true, email: true });
  const request = { repository, spaceId, spacePath, base };
  const [first, second] = [input.sendHistory(request), input.sendHistory(request)];
  assert.equal(first, second);
  assert.deepEqual(await first, { status: 'sent' });
  assert.deepEqual(await input.sendHistory(request), { status: 'already_complete' });
  assert.equal(sh(work, 'rev-list', '--count', base).trim(), '2');
  await assert.rejects(input.bringCodeIn({ repository, spaceId }), refused('space_ref_exists'));

  writeFileSync(join(work, 'file.txt'), 'one\nlocal\nspace\n');
  writeFileSync(join(work, 'run.sh'), '#!/bin/sh\n');
  chmodSync(join(work, 'run.sh'), 0o755);
  const brought = await output.bringCodeOut({ repository, spaceId, spacePath });
  assert.equal(brought.changedPaths, 2);
  assert.equal((await output.describeApplyState({ repository, spaceId })).newPaths, 2);
  const applied = await output.applyAsChanges({ repository, spaceId });
  assert.deepEqual([applied.status, applied.appliedPaths, applied.remembered], ['applied', 2, true]);
  assert.equal(readFileSync(join(repository, 'file.txt'), 'utf8'), 'one\nlocal\nspace\n');
  assert.equal(statSync(join(repository, 'run.sh')).mode & 0o100, 0o100);
  assert.deepEqual(await output.applyAsChanges({ repository, spaceId }), { status: 'nothing_to_apply' });
  const branch = await output.applyAsBranch({ repository, spaceId, branch: 'space/work' });
  assert.equal(sh(repository, 'rev-parse', 'refs/heads/space/work').trim(), branch.commit);
  await assert.rejects(output.applyAsBranch({ repository, spaceId, branch: 'space' }), refused('branch_exists'));
  await assert.rejects(output.applyAsBranch({ repository, spaceId, branch: '@{-1}' }), refused('invalid_branch_name'));

  writeFileSync(join(work, 'file.txt'), 'again\n');
  await output.bringCodeOut({ repository, spaceId, spacePath });
  writeFileSync(join(repository, 'file.txt'), 'conflict\n');
  await assert.rejects(output.applyAsChanges({ repository, spaceId }), refused('changes_do_not_apply'));
  assert.equal(readFileSync(join(repository, 'file.txt'), 'utf8'), 'conflict\n');
  await assert.rejects(output.applyAsChanges({ repository, spaceId }), refused('changes_route_closed'));
  await assert.rejects(output.bringCodeOut({ repository, spaceId, spacePath, maxTransferBytes: 1 }), refused('result_transfer_too_large'));
  assert.equal((await input.removeSpaceRefs({ repository, spaceId })).length > 1, true);
  assert.equal(sh(repository, 'for-each-ref', 'refs/openchamber'), '');
  console.log(JSON.stringify([status, taken.branch, brought.nestedRepositories, brought.unmerged, applied.conflicted,
    await firstRedirectedFolder(root, ['bin/x/y'], {}),
    nameNotAllowedHere(['A/Кава.txt'], ['a/кава.txt', 'A/Кава.txt'], { ignoreCase: true }),
    nameNotAllowedHere(['com¹.txt'], [], { platform: 'win32' }), nameNotAllowedHere(['x '], [], { platform: 'win32' }),
    nameNotAllowedHere(['e\u0301'], ['\u00e9', 'e\u0301'], { precompose: true, platform: 'linux' })]));
} finally { rmSync(root, { recursive: true, force: true }); }
