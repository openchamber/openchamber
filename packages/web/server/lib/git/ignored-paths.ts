import { EventEmitter, once } from 'node:events';
import fs from 'node:fs/promises';
import type { Socket } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import { startFilesProcess } from '../directory-reachability/probe-process.js';
import { literalPathspec } from './directory-entry.js';

type ReadGit = (args: string[], input?: string) => Promise<string | null>;
export type GitResult = { exitCode: number | null; stdout: string };
type ReadGitWithIndex = (indexFile: string, args: string[], input: string, started: (read: Promise<unknown>) => void) => Promise<GitResult | null>;
type GitReadOptions = { input?: string; indexFile?: string; timeoutMs: number; signal?: AbortSignal };
type RunGit = (cwd: string, args: string[], options: GitReadOptions & { local: boolean }) => Promise<GitResult>;
type InTime = <T>(work: (timeLeft: number, ended?: AbortSignal) => Promise<T>) => Promise<T | null>;

const PATTERN_CHARACTERS = /[*?[\\]/;
const LITERAL_ARGV_BUDGET = 16_384;
const copying = new Set<string>();
const copyEnded = new EventEmitter().setMaxListeners(0);
const COPY_INDEX = "require('fs').copyFile(process.argv.at(-2), process.argv.at(-1), (error) => process.exit(error ? 1 : 0));";
const TRANSIENT_REMOVAL = new Set(['EBUSY', 'EMFILE', 'ENFILE', 'ENOTEMPTY', 'EPERM']);
const REMOVAL_RETRY_WINDOW_MS = 10 * 60_000;
const MAX_WAITING_REMOVALS = 8;
const pendingRemovals = new Map<string, number>();
let retryPass = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
const retryLater = () => setTimeout(retryRemovals, Math.min(5_000 * 2 ** retryPass, 60_000)).unref();

const removeFolder = (folder: string, retryUntil = Date.now() + REMOVAL_RETRY_WINDOW_MS): Promise<void> => fs.rm(folder, { recursive: true, force: true }).then(() => { pendingRemovals.delete(folder); }, (error) => {
  const transient = error instanceof Error && 'code' in error && TRANSIENT_REMOVAL.has(String(error.code));
  if (!transient || Date.now() >= retryUntil || !(pendingRemovals.has(folder) || pendingRemovals.size < MAX_WAITING_REMOVALS)) {
    pendingRemovals.delete(folder);
    return;
  }
  pendingRemovals.set(folder, retryUntil);
  retryTimer ??= retryLater();
});

const retryRemovals = async () => {
  retryPass += 1;
  for (const [folder, retryUntil] of [...pendingRemovals]) {
    if (Date.now() < retryUntil) await removeFolder(folder, retryUntil);
    else pendingRemovals.delete(folder);
  }
  retryTimer = undefined;
  if (pendingRemovals.size === 0) retryPass = 0;
  else retryTimer = retryLater();
};

const copyOutsideTheServer = (source: string, folder: string) => {
  const child = startFilesProcess(COPY_INDEX, [source, path.join(folder, 'index')], folder);
  for (const pipe of [child.stdin, child.stdout]) {
    // SAFETY: Node and Electron give a child's pipes as net.Socket; Bun's stdin is a plain Writable without unref, and a spawn that failed (EMFILE) gives none, hence the optional calls.
    (pipe as Partial<Socket> | null)?.unref?.();
  }
  return {
    exited: new Promise<number | null>((resolve) => { child.once('exit', resolve); child.on('error', () => { if (child.pid === undefined) resolve(null); }); }),
    stop: () => { child.stdin?.destroy(); child.kill('SIGKILL'); },
  };
};

export const gitAnswer = ({ exitCode, stdout }: GitResult) => (exitCode === 0 || exitCode === 1 ? stdout : null);

const foldersWithRulesOnlyInTheIndex = async (readGit: ReadGit) => {
  const listed = await readGit(['ls-files', '-z', '-t', '--', ':(top,glob)**/.gitignore']);
  return listed?.split('\0').filter((entry) => entry.startsWith('S ')).map((entry) => path.posix.dirname(entry.slice(2)));
};

const coveredBy = (entry: string) => (folder: string) => folder === '.' || /^\.\.(\/\.\.)*$/.test(folder) || entry.startsWith(`${folder}/`);

const literalBatches = function* (names: readonly string[]) {
  let args: string[] = [];
  let size = 0;
  for (const name of names) {
    const spec = literalPathspec(name);
    // Allow for Windows quoting and leave room for Git's executable, cwd and flags.
    const cost = 2 * Buffer.byteLength(spec) + 3;
    if (size + cost > LITERAL_ARGV_BUDGET && args.length > 0) {
      yield args;
      args = [];
      size = 0;
    }
    args.push(spec);
    size += cost;
  }
  if (args.length > 0) yield args;
};

const literalIgnored = async (readGit: ReadGit, names: string[]) => {
  const listed = new Set<string>();
  for (const specs of literalBatches(names)) {
    const output = await readGit(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--', ...specs]);
    if (output !== null) for (const name of output.split('\0')) listed.add(name);
  }
  return listed;
};

const ignoreUntracked = async (readGit: ReadGit, names: string[]) => {
  const ignored: string[] = [];
  let offset = 0;
  for (const specs of literalBatches(names)) {
    const output = await readGit(['ls-files', '-z', '--', ...specs]);
    const candidates = names.slice(offset, offset + specs.length);
    offset += specs.length;
    if (output === null) continue;

    const tracked = new Set<string>();
    for (const file of output.split('\0').filter(Boolean)) {
      for (let entry = file; entry !== '.' && entry !== '/' && !tracked.has(entry); entry = path.posix.dirname(entry)) {
        tracked.add(entry);
      }
    }
    for (const name of candidates) {
      if (!tracked.has(path.posix.normalize(name).replace(/\/$/, ''))) ignored.push(name);
    }
  }
  return ignored;
};

const checkIgnore = async (readGit: ReadGit, flags: string[], paths: readonly string[], inTime: InTime, answered: string[] = [], readable = false): Promise<string[] | null> => {
  const answer = await readGit(['check-ignore', ...flags, '--stdin', '-z'], paths.map((entry) => `./${entry}\0`).join(''));
  if (answer !== null) {
    for (const entry of paths) answered.push(entry);
    return answer.split('\0').filter(Boolean).map((entry) => entry.slice(2));
  }
  if (paths.length < 2 || await inTime(async () => readable || await readGit(['rev-parse', '--git-dir']) !== null) !== true) return null;
  const half = Math.ceil(paths.length / 2);
  const first = await checkIgnore(readGit, flags, paths.slice(0, half), inTime, answered, true);
  return [...first ?? [], ...await checkIgnore(readGit, flags, paths.slice(half), inTime, answered, true) ?? []];
};

const ignoredByIndexCopy = async (readGit: ReadGit, readWithIndex: ReadGitWithIndex, names: readonly string[], ignored: string[], inTime: InTime) => {
  const value = async (...flags: string[]) => (await readGit(['rev-parse', ...flags]))?.replace(/\n$/, '');
  const [top, prefix, index, common] = await Promise.all([value('--show-toplevel'), value('--show-prefix'), value('--git-path', 'index'), value('--path-format=absolute', '--git-common-dir')]);
  if (!top || prefix === undefined || !index || !common) return;
  const repository = path.resolve(top, prefix, common.replace(/^--path-format=absolute\n/, ''));
  let waitEnds = Infinity;
  while (copying.has(repository)) {
    if (await inTime((timeLeft, ended) => {
      waitEnds = Date.now() + (timeLeft || Infinity);
      return once(copyEnded, 'ended', { signal: ended }).catch(() => null);
    }) === null) return;
  }
  if (Date.now() >= waitEnds) return;
  const made = fs.mkdtemp(path.join(os.tmpdir(), 'openchamber-index-'));
  const helper = made.then((folder) => inTime(async () => copyOutsideTheServer(path.resolve(top, prefix, index), folder)));
  copying.add(repository);
  void helper.then((copier) => copier?.exited, () => {}).finally(() => { copying.delete(repository); copyEnded.emit('ended'); });
  let reading: Promise<unknown> = Promise.resolve();
  try {
    const folder = await made;
    const copy = path.join(folder, 'index');
    if (await inTime(async () => (await helper)?.exited) !== 0) return;
    const scratchGit = (args: string[], input: string) => readWithIndex(copy, [
      '-c', `core.hooksPath=${folder}`, '-c', 'core.splitIndex=false', '-c', 'core.fsmonitor=false', ...args,
    ], input, (read) => { reading = read; });

    for (const name of names) {
      if (await readGit(['ls-files', '-z', '--', literalPathspec(name)]) !== '') continue;
      const gitPath = `./${name}`;
      const matches = await readGit(['ls-files', '-z', '--', gitPath]);
      if (matches === null) continue;
      const conflicts = matches.split('\0').filter((file) => file && path.posix.basename(file) !== '.gitignore');
      if (conflicts.length > 0) {
        const removed = await scratchGit(['update-index', '-z', '--force-remove', '--stdin'], `${conflicts.join('\0')}\0`);
        if (removed?.exitCode !== 0) return;
      }
      const answer = await scratchGit(['check-ignore', '--stdin', '-z'], `${gitPath}\0`);
      if (answer?.exitCode === 0 && answer.stdout === `${gitPath}\0`) ignored.push(name);
    }
  } finally {
    void helper.then((copier) => copier?.stop(), () => {});
    const removed = helper.then((copier) => copier?.exited, () => null).then(() => reading).then(() => made).then((folder) => removeFolder(folder)).catch(() => {});
    await inTime(() => removed);
  }
};

export const listIgnoredPaths = async (readGit: ReadGit, paths: readonly string[], readWithIndex?: ReadGitWithIndex, inTime: InTime = (work) => work(0)) => {
  if (paths.length === 0) return [];
  const decomposed = process.platform === 'darwin' && paths.some((entry) => entry.normalize('NFC') !== entry);
  const composed = decomposed && (await readGit(['config', '--bool', 'core.precomposeunicode']))?.trim() === 'true';
  const spelled = new Map(paths.map((entry) => [composed ? entry.normalize('NFC') : entry, entry]));
  const names = [...spelled.keys()];
  const answered: string[] = [];
  const ignored = await checkIgnore(readGit, [], names, inTime, answered);
  if (ignored === null) return [];
  const reported = new Set(ignored);
  const candidates = answered.filter((entry) => PATTERN_CHARACTERS.test(entry) && !reported.has(entry));
  const listed = await literalIgnored(readGit, candidates);
  const unsure: string[] = [];
  for (const name of candidates) {
    if (listed.has(name)) ignored.push(name);
    else unsure.push(name);
  }
  const folders = unsure.length === 0 ? [] : await foldersWithRulesOnlyInTheIndex(readGit);
  if (folders) {
    const literal = unsure.filter((name) => !folders.some(coveredBy(name)));
    const withoutIndex = literal.length > 0 ? await checkIgnore(readGit, ['--no-index'], literal, inTime) : null;
    if (withoutIndex) {
      for (const name of await ignoreUntracked(readGit, withoutIndex)) ignored.push(name);
    }
    const indexed = unsure.filter((name) => folders.some(coveredBy(name)));
    if (readWithIndex && indexed.length > 0) await inTime(() => ignoredByIndexCopy(readGit, readWithIndex, indexed, ignored, inTime).catch(() => {}));
  }
  return ignored.map((name) => spelled.get(name) ?? name);
};

const timeLimit = (timeoutMs: number, signal?: AbortSignal) => {
  const readsEnd = Date.now() + timeoutMs;
  let spent = false;
  return async <T,>(work: (timeLeft: number, ended: AbortSignal) => Promise<T>) => {
    const timeLeft = timeoutMs > 0 ? readsEnd - Date.now() : 0;
    if (spent || signal?.aborted || (timeoutMs > 0 && timeLeft <= 0)) return null;
    const ending = new AbortController();
    const end = () => { spent = true; ending.abort(); };
    const stopped = new Promise<null>((resolve) => { ending.signal.addEventListener('abort', () => resolve(null), { once: true }); });
    const timer = timeoutMs > 0 ? setTimeout(end, timeLeft) : undefined;
    signal?.addEventListener('abort', end, { once: true });
    return Promise.race([work(timeLeft, ending.signal), stopped]).finally(() => { clearTimeout(timer); signal?.removeEventListener('abort', end); });
  };
};

export const listIgnoredPathsWithin = (readGit: (args: string[], options: GitReadOptions) => Promise<GitResult | null>, paths: readonly string[], timeoutMs: number, signal?: AbortSignal) => {
  const inTime = timeLimit(timeoutMs, signal);
  const within = (args: string[], options: Omit<GitReadOptions, 'timeoutMs' | 'signal'>, started?: (read: Promise<unknown>) => void) => inTime((timeLeft, ended) => {
    const read = readGit(args, { ...options, timeoutMs: timeLeft, signal: ended });
    started?.(read.catch(() => null));
    return read;
  });
  return listIgnoredPaths((args, input) => within(args, input === undefined ? {} : { input }).then((run) => (
    run && (args[0] === 'check-ignore' ? gitAnswer(run) : run.exitCode === 0 ? run.stdout : null)
  )), paths, (indexFile, args, input, started) => within(args, { indexFile, input }, started), inTime);
};

export const isGitIgnored = async (git: RunGit, cwd: string, file: string, timeoutMs = 0) => (
  (await listIgnoredPathsWithin((args, options) => git(cwd, args, { ...options, local: true }), [file], timeoutMs)).length > 0
);
