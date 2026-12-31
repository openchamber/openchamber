import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import { delimiter, join } from 'node:path';
import { expect } from 'vitest';
import { createCodeIn } from './code-in.js';
import { createCodeOut } from './code-out.js';
import { SpaceError } from './errors.js';
import { createHostGit, hostGitEnvironment } from './host-git.js';
import { IMAGE_ONLY_PATH, IMAGE_SH, IMAGE_TIMEOUT } from './layout.js';
import { runCommand } from './run-command.js';
import type { CommandOptions } from './command-contracts.js';
import type * as Api from '../../../contracts/lib/spaces/code-in-bait.js';

const windows = process.platform === 'win32';
export const SECRET = 'bait-secret-do-not-travel-7f3a';
export const OBJECTS_ONLY_TEXT = 'deleted-file-only-in-objects-5c1e';
export const SETUP_GIT = ['-c', 'maintenance.auto=false', '-c', 'gc.auto=0'];
export const forConfig = (file: string) => file.replaceAll('\\', '/');
const roots = new Set<string>();
const templates = new Map<string, string>();
export const removeTestHosts = () => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
  roots.clear();
};

export const createTestHost: typeof Api.createTestHost = ({ config = '', identity = true, ownHome = true } = {}) => {
  const root = fs.realpathSync.native(fs.mkdtempSync(join(os.tmpdir(), 'openchamber-code-in-test-')));
  roots.add(root);
  const ignore = join(root, 'global-ignore');
  const settings = join(root, 'gitconfig');
  fs.writeFileSync(ignore, 'secret-by-global-ignore.txt\n');
  fs.writeFileSync(settings, `${identity ? '[user]\n\tname = Bait Author\n\temail = bait@example.invalid\n' : ''}[core]
\texcludesFile = ${forConfig(ignore)}
[init]
\tdefaultBranch = main
[advice]
\taddEmbeddedRepo = false
\tdetachedHead = false
${config}`);
  const environment: NodeJS.ProcessEnv = { ...hostGitEnvironment(process.env), GIT_CONFIG_GLOBAL: settings, GIT_CONFIG_NOSYSTEM: '1' };
  if (ownHome) environment.HOME = root;
  const author = { GIT_AUTHOR_NAME: 'Setup', GIT_AUTHOR_EMAIL: 'setup@example.invalid', GIT_COMMITTER_NAME: 'Setup', GIT_COMMITTER_EMAIL: 'setup@example.invalid' };
  const git = createHostGit({ runCommand, environment });
  return {
    root, environment, git,
    sh(cwd, args, { input } = {}) {
      const { status, stdout, stderr } = spawnSync('git', [...SETUP_GIT, '-C', cwd, ...args],
        { env: identity ? environment : { ...environment, ...author }, input, encoding: 'utf8', windowsHide: true });
      if (status !== 0) throw new Error(`git ${args.join(' ')} exited ${status}: ${stderr}`);
      return stdout;
    },
    addConfig: text => fs.appendFileSync(settings, `\n${text}\n`),
    codeIn: (place = null, options = {}) => createCodeIn({ git, place, temporaryDirectory: root, ...options }),
    codeOut: (place = null, options = {}) => createCodeOut({ git, place, temporaryDirectory: root, ...options }),
  };
};

function buildTemplate(objectFormat: string) {
  const host = createTestHost();
  const repo = join(host.root, 'template');
  fs.mkdirSync(repo);
  const git = (...args: string[]) => host.sh(repo, args);
  const write = (name: string, text: string) => fs.writeFileSync(join(repo, name), text);
  git('init', '--quiet', `--object-format=${objectFormat}`);
  write('.gitignore', '.env\nnode_modules/\n');
  write('README.md', 'hello\n');
  write('run.sh', '#!/bin/sh\necho hi\n');
  write('tracked-to-edit.txt', 'one\n');
  write('tracked-to-delete.txt', `${OBJECTS_ONLY_TEXT}\n`);
  git('add', '--all');
  git('update-index', '--chmod=+x', 'run.sh');
  if (!windows) fs.chmodSync(join(repo, 'run.sh'), 0o755);
  git('commit', '--quiet', '-m', 'first');
  for (const n of [0, 1, 2]) {
    write('history.txt', `line ${n}\n`);
    git('add', 'history.txt');
    git('commit', '--quiet', '-m', `history ${n}`);
  }
  write('.env', `OPENAI_API_KEY=${SECRET}\n`);
  fs.mkdirSync(join(repo, 'node_modules'));
  write('node_modules/x.js', 'x\n');
  write('secret-by-global-ignore.txt', 'global ignore bait\n');
  write('staged-new.txt', 'staged\n');
  write('tracked-to-edit.txt', 'one\ntwo staged\n');
  git('add', 'staged-new.txt', 'tracked-to-edit.txt');
  write('tracked-to-edit.txt', 'one\ntwo staged\nthree unstaged\n');
  fs.rmSync(join(repo, 'tracked-to-delete.txt'));
  write('untracked plain.txt', 'untracked travels\n');
  write('юнікод.txt', 'unicode\n');
  if (!windows) fs.symlinkSync('README.md', join(repo, 'link-to-readme'));
  return repo;
}
export const makeBait: typeof Api.makeBait = (host, { name = 'bait repo ї', objectFormat = 'sha1' } = {}) => {
  const template = templates.get(objectFormat) ?? buildTemplate(objectFormat);
  templates.set(objectFormat, template);
  const repo = join(host.root, name);
  fs.cpSync(template, repo, { recursive: true, verbatimSymlinks: true });
  return { repo, g: (args, options) => host.sh(repo, args, options) };
};

export const readTree: typeof Api.readTree = (g, tree) => {
  const entries = g(['ls-tree', '-r', '-z', '--full-tree', tree]).split('\0').filter(Boolean);
  return Object.fromEntries(entries.map(entry => {
    const [info = '', file = ''] = entry.split('\t');
    const [mode = '', , id = ''] = info.split(' ');
    return [file, { mode, id }];
  }));
};
export const blob: typeof Api.blob = (g, tree, file) => g(['cat-file', 'blob', `${tree}:${file}`]);
export const shortStatus: typeof Api.shortStatus = g => g(['--no-optional-locks', 'status', '--porcelain=v1', '--untracked-files=all']);

export const hostState = (directory: string) => {
  const state: Record<string, string> = {};
  function visit(prefix: string) {
    for (const entry of fs.readdirSync(join(directory, prefix))) {
      const name = prefix + entry;
      const path = join(directory, name);
      const stats = fs.lstatSync(path);
      const mode = windows ? '' : (stats.mode & 0o7777).toString(8);
      if (stats.isSymbolicLink()) state[name] = `link ${fs.readlinkSync(path)}`;
      else if (stats.isFile()) state[name] = `file ${mode} ${createHash('sha256').update(fs.readFileSync(path)).digest('hex')}`;
      else if (stats.isDirectory()) { state[name] = `dir ${mode}`; visit(`${name}/`); }
      else state[name] = `${stats.isSocket() ? 'socket' : stats.isFIFO() ? 'fifo' : 'device'} ${mode}`;
    }
  }
  visit('');
  return state;
};
const loose = /^\.git\/objects\/[0-9a-f]{2}(?:\/(?:[0-9a-f]{38}|[0-9a-f]{62}))?$/;
const pack = /^\.git\/objects\/pack\/pack-(?:[0-9a-f]{40}|[0-9a-f]{64})\.(?:pack|idx|rev)$/;
const outRefs = ['result', 'applied', 'applied-from', 'applied-head', 'applying', 'applying-from', 'applying-head', 'changes-closed'];
export const unexpectedChanges: typeof Api.unexpectedChanges = (before, after, { spaceIds = [], codeOut = false } = {}) => {
  const root = '.git/refs/openchamber';
  const spaces = spaceIds.map(id => `${root}/spaces/${id}`);
  const ownRefs = new Set(spaces.flatMap(space => [root, `${root}/spaces`, space, `${space}/start`]));
  const results = new Set(codeOut ? spaces.flatMap(space => outRefs.map(ref => `${space}/${ref}`)) : []);
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(name => {
    if (before[name] === after[name] || results.has(name)) return false;
    const added = before[name] === undefined;
    if (ownRefs.has(name)) return !added && after[name] !== undefined;
    return !added || !(loose.test(name) || (codeOut && pack.test(name)));
  }).sort();
};

const receiver = `
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const { join } = require('node:path');
const [root, behaviour, services, ...command] = process.argv.slice(2);
const [timeout, flag, signal, seconds, git, service, target] = command;
const allowed = command.length === 7 && timeout === '/usr/bin/timeout' && flag === '-s' && signal === 'KILL' && /^[0-9]+$/.test(seconds)
  && git === '/usr/bin/git' && services.split(',').includes(service) && target.startsWith('/spaces/');
if (!allowed) {
  process.stderr.write('unexpected command ' + JSON.stringify(command) + '\\n');
  process.exit(2);
}
fs.writeFileSync(join(root, 'last-command.json'), JSON.stringify(command));
fs.appendFileSync(join(root, 'commands.log'), target + '\\n');
if (behaviour === 'refuse') {
  process.stderr.write('refused by the space\\n');
  process.exit(1);
} else if (behaviour === 'flood') {
  const chunk = 'x'.repeat(65536);
  (function pump() { while (process.stderr.write(chunk)); process.stderr.once('drain', pump); })();
} else if (behaviour === 'hang') {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  fs.writeFileSync(join(root, 'hang.pid'), String(child.pid));
  setInterval(() => {}, 1000);
} else {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const slow = behaviour === 'slow';
  const child = spawn('git', [service, join(root, target)], {
    stdio: ['inherit', slow ? 'pipe' : 'inherit', 'inherit'], env: { ...env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: ${JSON.stringify(os.devNull)} },
  });
  if (slow) child.stdout.on('data', chunk => {
    child.stdout.pause();
    process.stdout.write(chunk);
    setTimeout(() => child.stdout.resume(), Math.ceil(chunk.length / 3000));
  });
  child.on('close', code => {
    fs.writeFileSync(join(root, service + '.exit'), String(code));
    process.exitCode = code ?? 1;
  });
}
`;
export const createLocalPlace: typeof Api.createLocalPlace = (host, behaviour = 'receive', spaceId = 'a1b2c3d4e5f6', { codeOut = false } = {}) => {
  const root = join(host.root, 'stand in 50% place');
  const bin = join(root, 'bin');
  const program = join(root, 'receiver.cjs');
  const config = join(root, 'inside-gitconfig');
  fs.mkdirSync(join(root, 'spaces', spaceId), { recursive: true });
  fs.mkdirSync(bin);
  fs.writeFileSync(program, receiver);
  fs.writeFileSync(join(bin, 'timeout'), '#!/bin/sh\nshift 3\nexec "$@"\n', { mode: 0o755 });
  fs.writeFileSync(config, '');
  const environment = { PATH: bin + delimiter + process.env.PATH, HOME: root, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: config };
  const local = (path: string) => join(root, path);
  const read = (name: string) => fs.existsSync(local(name)) ? fs.readFileSync(local(name), 'utf8') : null;
  let mode = behaviour;
  return {
    root, local,
    setBehaviour(next) { mode = next; },
    inside(args, { env = {}, input } = {}) {
      const { status, stdout, stderr } = spawnSync('git', args, { env: { ...environment, ...env }, input, encoding: 'utf8' });
      return { code: status, stdout, stderr };
    },
    lastCommand: () => JSON.parse(fs.readFileSync(local('last-command.json'), 'utf8')),
    historyPushes: () => (read('commands.log') ?? '').split('\n').filter(path => path.endsWith('.openchamber-history.git')).length,
    hangPid: () => Number(fs.readFileSync(local('hang.pid'), 'utf8')),
    uploadPackExit: () => read('upload-pack.exit'),
    place: {
      async execArgv(id) {
        if (id !== spaceId) throw new SpaceError('space_not_found', 'no such space');
        return [process.execPath, program, root, mode, codeOut ? 'receive-pack,upload-pack' : 'receive-pack'];
      },
      async exec(_id, argv, { timeoutMs } = {}) {
        const limited = argv[0] === IMAGE_TIMEOUT;
        if (limited) {
          expect(codeOut, 'code in runs no script under the image timeout').toBe(true);
          expect(argv.slice(1, 3)).toEqual(['-s', 'KILL']);
          expect(Number(argv[3]), 'the seconds of the inner limit').toBeGreaterThan(0);
        }
        const [shell, flag, script, zero, ...args] = limited ? argv.slice(4) : argv;
        if (script === undefined || zero === undefined) throw new Error('The fixed script arguments are missing');
        expect([shell, flag, zero]).toEqual([IMAGE_SH, '-c', 'sh']);
        expect(script.startsWith(IMAGE_ONLY_PATH)).toBe(true);
        const options: CommandOptions = { env: environment };
        if (timeoutMs !== undefined) options.timeoutMs = timeoutMs;
        return runCommand('/bin/sh', ['-c', `PATH='${environment.PATH}';${script.slice(IMAGE_ONLY_PATH.length)}`, zero,
          ...args.map(arg => arg.startsWith('/spaces/') ? local(arg) : arg)], options);
      },
    },
  };
};
