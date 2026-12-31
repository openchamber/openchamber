import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import { join, posix, relative, resolve, sep, win32 } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { binding } from '../../native.js';
import { listIgnoredPathsWithin } from '../git/ignored-paths.js';
import {
  EXT_UNCARRIABLE, INNER_MARGIN_SECONDS, SNAPSHOT_IDENTITY, buildExtUrl, createTransferSession, innerSeconds, line,
  objectIdPattern, requireInnerMargin, requireTimeout, spaceRefPrefix, startRef, transferErrorProperty as field,
  transferValue as present, withTransferErrorDetails, zeroObjectId,
} from './code-transfer.js';
import { SpaceError } from './errors.js';
import { tail } from './exec-http.js';
import { requireSpaceId } from './labels.js';
import { IMAGE_GIT, IMAGE_ONLY_PATH, IMAGE_SH, IMAGE_TIMEOUT, requireSpaceProjectPath } from './layout.js';
import { conflictedPaths } from './patch-conflicts.js';
import type { HostGit } from './code-transfer.js';
import type { CommandOptions, CommandResult } from './command-contracts.js';
import type * as Api from '../../../contracts/lib/spaces/code-out.js';
import type {
  ApplyCall, ApplyChangesResult, ApplyState, ChangeLimits, ChangeRefusals, ComparedPath, FileReading, GitSide,
  ReportedPaths, TransferStepDetails,
} from '../../../contracts/lib/spaces/code-out-contracts.js';

const minute = 60000;
const applyTimeout = 10 * minute;
const listBytes = 67108864;
const objectBytes = 4194304;
const outputTail = 65536;
const defaults = { maxTransferBytes: 268435456, maxChangedBytes: 134217728, maxChangedEntries: 100000 };
const resultInside = 'refs/openchamber/result';
const branchFromNow = 'From now on this space is applied as a branch, which holds its whole work, the rounds you already applied included.';
const workMessage = 'openchamber: uncommitted changes from the space\n\nWhat was uncommitted in the space when its work was brought out. Some of it may be the work you had uncommitted when the space was made.';

const snapshotScript = `${IMAGE_ONLY_PATH} exec 3>&1 >/dev/null; { cd "$1" || exit 1; `
  + 'report=$(git rev-parse --git-path openchamber-unmerged) || exit 1; '
  + 'git ls-files --unmerged -z | head -c 262144 > "$report"; '
  + 'head=$(git rev-parse --verify --quiet "HEAD^{commit}") || { echo "The repository in the space has no commit at HEAD." >&2; exit 1; }; '
  + 'index=$(git rev-parse --git-path index) && copy=$(git rev-parse --git-path openchamber-result-index) || exit 1; '
  + 'rm -f "$copy"; if [ -e "$index" ]; then cp "$index" "$copy" || exit 1; fi; '
  + 'GIT_INDEX_FILE="$copy" git -c core.splitIndex=false add --all && tree=$(GIT_INDEX_FILE="$copy" git -c core.splitIndex=false write-tree); '
  + 'status=$?; rm -f "$copy"; [ "$status" -eq 0 ] || exit 1; '
  + 'if [ "$tree" = "$(git rev-parse "$head^{tree}")" ]; then result=$head; '
  + 'else result=$(GIT_AUTHOR_NAME="$3" GIT_AUTHOR_EMAIL="$4" GIT_COMMITTER_NAME="$3" GIT_COMMITTER_EMAIL="$4" git commit-tree --no-gpg-sign "$tree" -p "$head" -m "$2") || exit 1; fi; '
  + `git update-ref ${resultInside} "$result" || exit 1; } 3>&-; `
  + 'printf "%s\\n" "$result" >&3; cat "$report" >&3; rm -f "$report"';

const fetchConfig = ['-c', 'fetch.fsckObjects=true', '-c', 'transfer.fsckObjects=true', '-c', 'fetch.prune=false', '-c', 'fetch.writeCommitGraph=false'];
const fetchFlags = ['--quiet', '--no-tags', '--no-recurse-submodules', '--no-write-fetch-head', '--no-auto-gc', '--refmap='];
const patchArgs = ['diff-tree', '-r', '-p', '--binary', '--full-index', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--src-prefix=a/', '--dst-prefix=b/'];
const applyArgs = ['-c', 'apply.whitespace=nowarn', '-c', 'apply.ignoreWhitespace=no', 'apply', '--binary', '--whitespace=nowarn'];
const ownCodes = new Set<unknown>([
  'invalid_space_id', 'invalid_space_path', 'invalid_timeout', 'invalid_inner_margin', 'invalid_limit', 'git_version_unreadable',
  'git_too_old', 'project_folder_missing', 'not_a_git_work_tree', 'space_start_missing', 'code_out_failed', 'result_ref_missing',
  'result_not_a_commit', 'result_transfer_too_large', 'result_too_large', 'result_too_many_changes',
]);

type Limits = ChangeLimits & { maxFolders: number; maxFolderSteps: number };
type Change = {
  changedPaths: number; nestedRepositories: ReportedPaths; touched: string[];
  paths: string[]; created: string[]; deleted: string[]; deletedLinks: string[];
};
type Sizes = Map<string, { type: string; size: number }>;
type Refusal = ReturnType<typeof Api.nameNotAllowedHere>;
const checkLimits = binding<(limits: Partial<typeof defaults>, names: string[], ctor: typeof SpaceError) => void>('isolated.transferLimits');
const readReport = binding<(text: string) => { result: string; unmerged: ReportedPaths }>('isolated.resultReport');
const parseSizes = binding<(text: string, ctor: typeof SpaceError) => Sizes>('isolated.objectSizes');
const changeSet = binding<(fields: string[], limits: Limits, refuse: ChangeRefusals['tooMany']) => Change>('isolated.changeSet');
const compare = binding<(fields: string[], filemode: boolean) => ComparedPath[]>('isolated.comparedPaths');
const reported = binding<(paths: string[]) => ReportedPaths>('isolated.shownPaths');
const refusedName = binding<(created: string[], all: string[], options: Parameters<typeof Api.nameNotAllowedHere>[2],
  join: typeof posix.join) => Refusal>('isolated.nameRefusal');
const held = binding<(reading: FileReading, side: GitSide, settings: ApplyCall['settings']) => 'raw' | 'clean' | null>('isolated.sideHeld');

export const nameNotAllowedHere: typeof Api.nameNotAllowedHere = (created, all, {
  platform = process.platform, ignoreCase = false, precompose = false, deleted = [], top = '', longPaths = false,
} = {}) => refusedName(created, all, { platform, ignoreCase, precompose, deleted, top, longPaths },
  platform === 'win32' ? win32.join : posix.join);

const said = (result: CommandResult) => tail(result.stderr) || `exit code ${result.code}`;
const isRegular = (side: GitSide) => side.mode === '100644' || side.mode === '100755';

export const firstRedirectedFolder: typeof Api.firstRedirectedFolder = async (top, paths, {
  ignoreCase = false, precompose = false, deletedLinks = [], lstat = fs.lstat, realpath = fs.realpath,
} = {}) => {
  const root = await realpath(top);
  const removed = new Set(deletedLinks);
  const kinds = new Map<string, 'folder' | 'link' | 'end'>();
  const elsewhere = new Map<string, boolean>();
  const fold = (name: string) => {
    if (ignoreCase) return name.normalize('NFC').toLowerCase().toUpperCase().toLowerCase().normalize('NFC');
    return precompose ? name.normalize('NFC') : name;
  };
  async function kindOf(folder: string) {
    try {
      const stats = await lstat(join(top, ...folder.split('/')));
      if (stats.isSymbolicLink()) return removed.has(folder) ? 'end' : 'link';
      return stats.isDirectory() ? 'folder' : 'end';
    } catch (error) {
      const code = field(error, 'code');
      if (code === 'ENOENT' || code === 'ENOTDIR') return 'end';
      throw error;
    }
  }
  async function redirects(folder: string) {
    let answer = elsewhere.get(folder);
    if (answer === undefined) {
      const real = relative(root, await realpath(join(top, ...folder.split('/')))).split(sep).join('/');
      answer = fold(real) !== fold(folder);
      elsewhere.set(folder, answer);
    }
    return answer;
  }
  for (const path of paths) {
    const names = path.split('/').slice(0, -1);
    let depth = 0;
    while (depth < names.length) {
      const folder = names.slice(0, depth + 1).join('/');
      const kind = kinds.get(folder) ?? await kindOf(folder);
      kinds.set(folder, kind);
      if (kind === 'link') return folder;
      if (kind === 'end') break;
      depth++;
    }
    if (!depth || !await redirects(names.slice(0, depth).join('/'))) continue;
    for (let end = 1; end <= depth; end++) {
      const folder = names.slice(0, end).join('/');
      if (await redirects(folder)) return folder;
    }
  }
  return null;
};

const changing = Symbol('changing');
async function hashFile(files: Pick<typeof fs, 'open'>, path: string, algorithm: string, until: number) {
  let handle;
  try { handle = await files.open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)); }
  catch { return null; }
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) return null;
    const hash = createHash(algorithm).update(`blob ${stats.size}\0`);
    const buffer = Buffer.allocUnsafe(Math.max(1, Math.min(65536, stats.size)));
    for (let total = 0; ;) {
      if (Date.now() > until) throw new SpaceError('command_timeout', 'Reading a file of the working tree back did not end in time');
      const bytes = await handle.read(buffer, 0, buffer.length, null).then(result => result.bytesRead, () => -1);
      if (bytes < 0) return null;
      if (!bytes) return total === stats.size ? hash.digest('hex') : changing;
      total += bytes;
      if (total > stats.size) return changing;
      hash.update(buffer.subarray(0, bytes));
    }
  } finally { await handle.close(); }
}

async function folderBytes(root: string): Promise<number> {
  let total = 0;
  for (const entry of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
    const path = join(root, entry.name);
    total += entry.isDirectory() ? await folderBytes(path) : await fs.lstat(path).then(stats => stats.size, () => 0);
  }
  return total;
}

const turns = new Map<string, Promise<unknown>>();
async function inTurn<T>(key: string, work: () => Promise<T>) {
  const mine = (turns.get(key) ?? Promise.resolve()).then(work);
  const settled = mine.catch(() => undefined);
  turns.set(key, settled);
  try { return await mine; }
  finally { if (turns.get(key) === settled) turns.delete(key); }
}

function someOf({ count, paths }: ReportedPaths) {
  const names = paths.slice(0, 3);
  if (count > names.length) return `${names.join(', ')} and ${count - names.length} more`;
  return names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export const createCodeOut: typeof Api.createCodeOut = ({
  git, place, temporaryDirectory = os.tmpdir(), removeDirectory, platform = process.platform,
  readBackTimeoutMs = 5 * minute, sizePollMs = 100, files = fs,
}) => {
  const session = createTransferSession({ git, name: 'code out', temporaryDirectory, removeDirectory });
  const value = async (g: HostGit, cwd: string, ...args: string[]) => line(await g.output(cwd, args));
  const configFlag = async (g: HostGit, top: string, key: string, fallback = false) => {
    const found = await g.run(top, ['config', '--bool', '--get', key]);
    return found.code === 0 ? line(found.stdout) === 'true' : fallback;
  };
  async function readRef(g: HostGit, cwd: string, ref: string) {
    const found = await g.run(cwd, ['rev-parse', '--verify', '--quiet', `${ref}^{object}`]);
    return found.code === 0 ? line(found.stdout) : null;
  }
  async function requireStart(g: HostGit, top: string, id: string) {
    const start = await readRef(g, top, startRef(id));
    if (!start) throw new SpaceError('space_start_missing', `This repository holds no start snapshot for space ${id}. The work of a space can come out only into the repository its code came from.`);
    return start;
  }
  async function requireResult(g: HostGit, top: string, id: string) {
    const result = await readRef(g, top, `${spaceRefPrefix(id)}result`);
    if (!result) throw new SpaceError('result_missing', `There is no result of space ${id} in this repository yet. Bring the space's work out first.`);
    return result;
  }
  async function during<T>(step: string, work: () => Promise<T>) {
    try { return await work(); }
    catch (error) {
      const known = error instanceof SpaceError;
      if (known && ownCodes.has(error.code)) throw error;
      const details: TransferStepDetails = { step };
      if (known) Object.assign(details, error.details);
      details.cause = field(error, 'code') ?? null;
      throw new SpaceError('code_out_failed', known ? error.message : `Code out failed on the host: ${field(error, 'message')}`, details);
    }
  }

  async function fetchResult(g: HostGit, bare: string, url: string, timeoutMs: number, limit: number) {
    const step = 'fetch into the quarantine';
    const tooLarge = () => new SpaceError('result_transfer_too_large',
      `The space sent more than ${limit} bytes, the limit of one transfer, so the transfer was stopped. Nothing reached the repository.`, { step, limit });
    const stop = new AbortController();
    const done = new AbortController();
    const watch = (async () => {
      while (!done.signal.aborted) {
        if (await folderBytes(bare) > limit) return stop.abort(tooLarge());
        await pause(sizePollMs, undefined, { signal: done.signal });
      }
    })().catch(() => undefined);
    let result;
    try {
      result = await g.run(bare, ['-c', 'protocol.ext.allow=always', ...fetchConfig, '-c', 'fetch.unpackLimit=1', '-c', 'transfer.unpackLimit=1',
        'fetch', ...fetchFlags, '--update-shallow', url, `+${resultInside}:${resultInside}`],
      { timeoutMs, maxOutputBytes: 1048576, killTree: true, signal: stop.signal });
    } finally { done.abort(); await watch; }
    if (await folderBytes(bare) > limit) throw tooLarge();
    if (result.code) throw new SpaceError('code_out_failed', `Fetching the result out of the space failed: ${said(result)}`, { step, cause: null });
  }
  async function requireFetched(g: HostGit, cwd: string, ref: string, step: string, expected: string) {
    if (await readRef(g, cwd, ref) !== expected) {
      throw new SpaceError('result_ref_missing', 'The result did not arrive, or is not the one the space said it made. Nothing was changed.', { step, cause: null });
    }
  }
  const sizesOf = async (g: HostGit, cwd: string, ids: string[]) => parseSizes(await g.output(cwd,
    ['cat-file', '--batch-check=%(objectname) %(objecttype) %(objectsize)'],
    { stdin: ids.map(id => `${id}\n`).join(''), maxOutputBytes: listBytes, timeoutMs: applyTimeout }), SpaceError);
  const listChange = async (g: HostGit, cwd: string, from: string, to: string) => (await g.output(cwd,
    ['diff-tree', '-r', '-z', '--no-renames', from, to], { maxOutputBytes: listBytes, timeoutMs: applyTimeout })).split('\0');
  async function bounded<T>(refuse: ChangeRefusals, what: string, read: () => Promise<T>) {
    try { return await read(); }
    catch (error) {
      if (field(error, 'code') === 'command_output_too_large') throw refuse.tooMany(`${what} that their list is longer than ${listBytes} bytes`, listBytes);
      throw error;
    }
  }
  async function measureChange(g: HostGit, cwd: string, limits: Limits, refuse: ChangeRefusals, list: () => Promise<string[]>) {
    const fields = await bounded(refuse, 'changes so many paths', list);
    const { touched, ...change } = changeSet(fields, limits, refuse.tooMany);
    const sizes = await sizesOf(g, cwd, [...new Set(touched)]);
    const changedBytes = touched.reduce((sum, id) => sum + present(sizes.get(id), 'size').size, 0);
    if (changedBytes > limits.maxChangedBytes) throw refuse.tooLarge(changedBytes, limits.maxChangedBytes);
    return { ...change, changedBytes };
  }
  async function measureHistory(g: HostGit, bare: string, start: string, result: string, limits: ChangeLimits, refuse: ChangeRefusals) {
    const text = await bounded(refuse, 'brings so many objects', () => g.output(bare,
      ['rev-list', '--objects', '--no-object-names', result, '--not', start], { maxOutputBytes: listBytes, timeoutMs: applyTimeout }));
    const ids = text.split('\n').filter(Boolean);
    if (ids.length > limits.maxChangedEntries) throw refuse.tooMany(`brings more than ${limits.maxChangedEntries} objects`, limits.maxChangedEntries);
    const sizes = await sizesOf(g, bare, ids);
    let bytes = 0;
    for (const id of ids) {
      const { type, size } = present(sizes.get(id), 'size');
      bytes += size;
      if (type !== 'blob' && size > objectBytes) throw new SpaceError('result_too_large',
        `The work of the space holds a ${type} of ${size} bytes, more than the ${objectBytes} bytes one of those may hold. Nothing reached the repository.`,
        { step: 'measure the result', limit: objectBytes, objectType: type, objectBytes: size });
    }
    if (bytes > limits.maxChangedBytes) throw refuse.tooLarge(bytes, limits.maxChangedBytes);
    return bytes;
  }

  const bringCodeOut: ReturnType<typeof Api.createCodeOut>['bringCodeOut'] = request => session.withHostGit('code_out_failed', async (g, folder) => {
    const { repository, spaceId, timeoutMs = 10 * minute, innerMarginSeconds = INNER_MARGIN_SECONDS,
      maxTransferBytes = defaults.maxTransferBytes, maxChangedBytes = defaults.maxChangedBytes, maxChangedEntries = defaults.maxChangedEntries } = request ?? {};
    requireSpaceId(spaceId);
    const spacePath = requireSpaceProjectPath(spaceId, request.spacePath);
    requireTimeout(timeoutMs);
    requireInnerMargin(innerMarginSeconds);
    const limits = { maxTransferBytes, maxChangedBytes, maxChangedEntries };
    checkLimits(limits, Object.keys(limits), SpaceError);
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    const start = await requireStart(g, top, spaceId);
    const format = await value(g, top, 'rev-parse', '--show-object-format');
    const argv = await during('reach the space', () => present(place, 'execArgv').execArgv(spaceId));
    const { result, unmerged } = await during('snapshot the space', async () => {
      const step = 'snapshot the space';
      const answer = await present(place, 'exec').exec(spaceId, [IMAGE_TIMEOUT, '-s', 'KILL', String(innerSeconds(5 * minute, innerMarginSeconds)),
        IMAGE_SH, '-c', snapshotScript, 'sh', spacePath, workMessage, SNAPSHOT_IDENTITY.GIT_COMMITTER_NAME, SNAPSHOT_IDENTITY.GIT_COMMITTER_EMAIL],
      { timeoutMs: 5 * minute });
      if (answer.code) throw new SpaceError('code_out_failed', `Could not take the snapshot inside the space: ${said(answer)}`, { step, cause: 'inside_command_failed', exitCode: answer.code });
      const report = readReport(answer.stdout);
      if (!objectIdPattern(format).test(report.result)) throw new SpaceError('code_out_failed', 'The space did not say which commit its snapshot made.', { step, cause: 'inside_command_failed' });
      return report;
    });
    const bare = join(folder, 'quarantine.git');
    await during('fetch into the quarantine', async () => {
      const step = 'fetch into the quarantine';
      await g.output(folder, ['init', '--quiet', '--bare', '--template=', `--object-format=${format}`, bare]);
      const objects = resolve(top, await value(g, top, 'rev-parse', '--git-path', 'objects'));
      await fs.mkdir(join(bare, 'objects', 'info'), { recursive: true });
      await fs.writeFile(join(bare, 'objects', 'info', 'alternates'), `${objects.replaceAll('\\', '/')}\n`);
      const url = buildExtUrl([...argv, IMAGE_TIMEOUT, '-s', 'KILL', String(innerSeconds(timeoutMs, innerMarginSeconds)), IMAGE_GIT, 'upload-pack', spacePath]);
      await fetchResult(g, bare, url, timeoutMs, maxTransferBytes);
      await requireFetched(g, bare, resultInside, step, result);
      if (await value(g, bare, 'cat-file', '-t', result) !== 'commit') throw new SpaceError('result_not_a_commit', 'What the space offered as its result is not a commit. Nothing was changed.', { step });
    });
    const summary = await during('measure the result', async () => {
      const step = 'measure the result';
      const refuse: ChangeRefusals = {
        tooMany: (what, limit) => new SpaceError('result_too_many_changes', `The work of the space ${what}, the limit of one result. Nothing reached the repository.`, { step, limit }),
        tooLarge: (newBytes, limit) => new SpaceError('result_too_large', `The work of the space brings ${newBytes} bytes, more than the limit of ${limit}. Nothing reached the repository.`, { step, limit, newBytes }),
      };
      const newBytes = await measureHistory(g, bare, start, result, limits, refuse);
      const unlimited = Number.MAX_SAFE_INTEGER;
      const { changedPaths, changedBytes, nestedRepositories } = await measureChange(g, bare,
        { maxChangedEntries, maxChangedBytes: unlimited, maxFolders: unlimited, maxFolderSteps: unlimited }, refuse, () => listChange(g, bare, start, result));
      return { changedPaths, changedBytes, nestedRepositories, newBytes };
    });
    await during('promote the result', async () => {
      const step = 'promote the result';
      const ref = `${spaceRefPrefix(spaceId)}result`;
      const moved = await g.run(top, [...fetchConfig, 'fetch', ...fetchFlags, bare.replaceAll('\\', '/'), `+${resultInside}:${ref}`],
        { timeoutMs, maxOutputBytes: 1048576, killTree: true });
      if (moved.code) throw new SpaceError('code_out_failed', `Taking the result into the repository failed: ${said(moved)}`, { step, cause: null });
      await requireFetched(g, top, ref, step, result);
    });
    return { result, ...summary, unmerged };
  });

  async function branchInTheWay(g: HostGit, top: string, name: string) {
    const parts = name.split('/');
    for (let end = 1; end < parts.length; end++) {
      const parent = parts.slice(0, end).join('/');
      if (await readRef(g, top, `refs/heads/${parent}`)) return parent;
    }
    const child = await value(g, top, 'for-each-ref', '--count=1', '--format=%(refname)', `refs/heads/${name}/`);
    return child ? child.slice(11) : null;
  }
  const applyAsBranch: ReturnType<typeof Api.createCodeOut>['applyAsBranch'] = request => session.withHostGit('code_out_failed', async (g, folder) => {
    const { repository, spaceId, branch } = request ?? {};
    requireSpaceId(spaceId);
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    const valid = String(branch ?? '') === branch && branch !== '' && !branch.startsWith('-') && !EXT_UNCARRIABLE.test(branch);
    const check = valid ? await g.run(top, ['check-ref-format', '--branch', branch]) : null;
    if (!check || check.code || line(check.stdout) !== branch) throw new SpaceError('invalid_branch_name', 'That name is not one git accepts for a new branch.');
    const commit = await requireResult(g, top, spaceId);
    const format = await value(g, top, 'rev-parse', '--show-object-format');
    const ref = `refs/heads/${branch}`;
    const exists = () => new SpaceError('branch_exists', `A branch named ${branch} already exists. Choose another name; the existing branch was not changed.`);
    if (await readRef(g, top, ref)) throw exists();
    const made = await g.run(top, ['update-ref', '-m', `openchamber: work of space ${spaceId}`, ref, commit, zeroObjectId(format)]);
    if (made.code) {
      if (await readRef(g, top, ref)) throw exists();
      const clash = await branchInTheWay(g, top, branch);
      if (clash !== null) throw new SpaceError('branch_exists', `A branch named ${clash} already exists, and git cannot keep a branch named ${branch} beside it. Choose another name; the existing branch was not changed.`, { branch: clash });
      throw new SpaceError('git_command_failed', `Could not create the branch ${branch}: ${said(made)}`, { exitCode: made.code });
    }
    return { branch, commit };
  });

  const undecided = (why?: string) => new SpaceError('changes_undecided', why === undefined
    ? `Reading your project back took longer than ${Math.round(readBackTimeoutMs / 1000)} seconds, so it is not known how much of what was last applied from this space is still there.`
    : `Reading your project back failed, so it is not known how much of what was last applied from this space is still there. ${why}`,
  why === undefined ? { limitMs: readBackTimeoutMs } : { limitMs: readBackTimeoutMs, cause: 'read_back_failed' });
  const startCall = (g: HostGit, directory: string, top: string): ApplyCall => ({
    g, directory, top, until: Date.now() + readBackTimeoutMs, files: 0, settings: null,
    listings: new Map(), patches: new Map(), readings: new Map(), folders: new Map(), commits: new Map(),
  });
  function readingBack(call: ApplyCall): HostGit {
    const limited = <T>(run: (cwd: string, args: string[], options?: CommandOptions) => Promise<T>) =>
      async (cwd: string, args: string[], options: CommandOptions = {}) => {
        const left = call.until - Date.now();
        if (left <= 0) throw undecided();
        try { return await run(cwd, args, { ...options, killTree: true, timeoutMs: Math.min(options.timeoutMs ?? applyTimeout, left) }); }
        catch (error) {
          const code = field(error, 'code');
          throw code === 'command_timeout' || code === 'command_output_too_large' ? undecided() : error;
        }
      };
    return { run: limited(call.g.run), output: limited(call.g.output) };
  }
  async function listed(call: ApplyCall, g: HostGit, from: string, to: string) {
    const key = `${from} ${to}`;
    const entries = call.listings.get(key) ?? await listChange(g, call.top, from, to);
    call.listings.set(key, entries);
    return entries;
  }
  async function patchOf(call: ApplyCall, g: HostGit, from: string, to: string) {
    const key = `${from} ${to}`;
    let patch = call.patches.get(key);
    if (!patch) {
      const file = join(call.directory, `change-${++call.files}.patch`).replaceAll('\\', '/');
      await g.output(call.top, [...patchArgs, `--output=${file}`, from, to], { timeoutMs: applyTimeout });
      patch = { file, check: null };
      call.patches.set(key, patch);
    }
    return patch;
  }
  const dryRun = (g: HostGit, top: string, file: string, ...flags: string[]) => g.run(top, [...applyArgs, '--check', ...flags, file],
    { timeoutMs: applyTimeout, maxOutputBytes: outputTail, keepTail: true, killTree: true });
  async function checkOf(call: ApplyCall, g: HostGit, from: string, to: string) {
    const patch = await patchOf(call, g, from, to);
    return patch.check ??= await dryRun(g, call.top, patch.file);
  }
  const settingsOf = async (call: ApplyCall) => call.settings ??= {
    algorithm: await value(call.g, call.top, 'rev-parse', '--show-object-format'),
    filemode: await configFlag(call.g, call.top, 'core.filemode', true),
    symlinks: await configFlag(call.g, call.top, 'core.symlinks', true),
  };
  const comparedPaths = async (call: ApplyCall, g: HostGit, from: string, to: string) =>
    compare(await listed(call, g, from, to), (await settingsOf(call)).filemode);

  async function plainWay(call: ApplyCall, path: string) {
    const names = path.split('/');
    for (let end = 1; end < names.length; end++) {
      const folder = names.slice(0, end).join('/');
      const plain = call.folders.get(folder) ?? await files.lstat(join(call.top, ...names.slice(0, end))).then(stats => stats.isDirectory(), () => false);
      call.folders.set(folder, plain);
      if (!plain) return false;
    }
    return true;
  }
  async function lookAt(call: ApplyCall, path: string): Promise<FileReading> {
    const { algorithm } = await settingsOf(call);
    const full = join(call.top, ...path.split('/'));
    if (!await plainWay(call, path)) return { kind: 'absent' };
    const stats = await files.lstat(full).catch(() => null);
    if (!stats) return { kind: 'absent' };
    if (stats.isSymbolicLink()) {
      const target = await files.readlink(full, { encoding: 'buffer' }).catch(() => null);
      return target ? { kind: 'link', raw: createHash(algorithm).update(`blob ${target.length}\0`).update(target).digest('hex') } : { kind: 'other' };
    }
    if (!stats.isFile()) return { kind: 'other' };
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt) await pause(100);
      const raw = await hashFile(files, full, algorithm, call.until)
        .catch(error => { throw field(error, 'code') === 'command_timeout' ? undecided() : error; });
      if (raw === null) throw undecided(`${reported([path]).paths[0]} could not be read as a plain file.`);
      if (raw !== changing) return { kind: 'file', executable: (stats.mode & 0o100) !== 0, raw, clean: undefined };
    }
    throw undecided(`${reported([path]).paths[0]} kept changing while it was read.`);
  }
  async function lookAtAll(call: ApplyCall, entries: ComparedPath[]) {
    const waiting = entries.values();
    let failure: { error: unknown } | undefined;
    await Promise.all(Array.from({ length: Math.min(8, entries.length) }, async () => {
      for (const { path } of waiting) {
        if (failure) return;
        try { if (!call.readings.has(path)) call.readings.set(path, await lookAt(call, path)); }
        catch (error) { failure ??= { error }; }
      }
    }));
    if (failure) throw failure.error;
  }
  const readingOf = (call: ApplyCall, path: string) => present(call.readings.get(path));

  async function cleanIds(call: ApplyCall, g: HostGit, paths: string[]) {
    const idLength = (await settingsOf(call)).algorithm === 'sha256' ? 64 : 40;
    const wanted = paths.filter(path => {
      const reading = call.readings.get(path);
      return reading?.kind === 'file' && reading.clean === undefined;
    });
    async function hash(names: string[], args: string[], stdin: string) {
      const result = await g.run(call.top, ['hash-object', ...args], { stdin, env: { GIT_INDEX_FILE: join(call.directory, 'no-index') },
        maxOutputBytes: names.length * (idLength + 1) + outputTail, keepTail: true });
      const ids = result.stdout.split('\n').filter(Boolean);
      if (result.code || ids.length !== names.length) throw undecided(`Git said: ${said(result)}`);
      names.forEach((path, i) => { readingOf(call, path).clean = ids[i]; });
    }
    const odd = (path: string) => /[\n\r]/.test(path) || path.startsWith('"');
    const batch = wanted.filter(path => !odd(path));
    if (batch.length) await hash(batch, ['--stdin-paths'], batch.map(path => `${path}\n`).join(''));
    for (const path of wanted.filter(odd)) await hash([path], ['--', path], '');
  }
  async function sidesHeld(call: ApplyCall, g: HostGit, entries: ComparedPath[]) {
    await lookAtAll(call, entries);
    const match = (entry: ComparedPath, kind: 'raw' | 'clean') => {
      const reading = readingOf(call, entry.path);
      if (held(reading, entry.to, call.settings) === kind) return 'to';
      return held(reading, entry.from, call.settings) === kind ? 'from' : null;
    };
    await cleanIds(call, g, entries.filter(entry => (isRegular(entry.to) || isRegular(entry.from)) && !match(entry, 'raw')).map(entry => entry.path));
    return entries.map(entry => match(entry, 'raw') ?? match(entry, 'clean') ?? 'neither');
  }
  async function committedAmong(call: ApplyCall, g: HostGit, since: string | null, head: string | null, paths: string[]) {
    if (since === head || head === null || !paths.length) return new Set<string>();
    const range = since === null ? [head] : [head, `^${since}`];
    const key = range.join(' ');
    let names = call.commits.get(key);
    if (!names) {
      const log = await g.output(call.top, ['--literal-pathspecs', 'log', '--format=', '--name-only', '-z', '--no-renames', '--no-show-signature', ...range, '--'], { maxOutputBytes: listBytes });
      names = new Set(log.split('\0').filter(Boolean).flatMap(name => [name, name.replace(/^\n+/, '')]));
      call.commits.set(key, names);
    }
    const changed = names;
    return new Set(paths.filter(path => changed.has(path)));
  }

  type Heads = { appliedHead: string | null; head: string | null };
  async function whatBecameOf(call: ApplyCall, g: HostGit, from: string, applied: string, { appliedHead, head }: Heads, untilTrace = false) {
    const entries = await comparedPaths(call, g, from, applied);
    const kept: string[] = [];
    const edited: string[] = [];
    const thrown: string[] = [];
    for (let at = 0, size = untilTrace ? 1 : entries.length; at < entries.length; at += size, size *= 16) {
      const part = entries.slice(at, at + size);
      const sides = await sidesHeld(call, g, part);
      const committed = await committedAmong(call, g, appliedHead, head, part.filter((_, i) => sides[i] === 'from').map(entry => entry.path));
      part.forEach(({ path }, i) => {
        if (sides[i] === 'to') kept.push(path);
        else if (sides[i] === 'neither' || committed.has(path)) edited.push(path);
        else thrown.push(path);
      });
      if (untilTrace && kept.length + edited.length) break;
    }
    return { thrown, stillThere: [...kept, ...edited], trace: kept.length + edited.length > 0 || !thrown.length };
  }
  async function interruptedState(call: ApplyCall, g: HostGit, from: string, to: string) {
    const sides = await sidesHeld(call, g, await comparedPaths(call, g, from, to));
    if (sides.every(side => side === 'to')) return 'finished';
    if (sides.every(side => side === 'from')) return 'not_started';
    if (!sides.includes('to') && (await checkOf(call, g, from, to)).code === 0) return 'not_started';
    if (!sides.includes('from') && (await dryRun(g, call.top, (await patchOf(call, g, from, to)).file, '--reverse')).code === 0) return 'finished';
    return 'partly';
  }
  async function readInterrupted(call: ApplyCall, g: HostGit, applying: string, base: string, others: (string | null)[]) {
    for (const candidate of new Set([base, ...others])) {
      if (candidate === null) continue;
      const state = await interruptedState(call, g, candidate, applying);
      if (state !== 'partly') return { state, base: candidate };
    }
    return { state: 'partly' as const, base };
  }
  type Recorded = Heads & { start: string; applied: string | null; appliedFrom: string | null };
  async function decideBase(call: ApplyCall, g: HostGit, { start, applied, appliedFrom, ...heads }: Recorded) {
    if (applied === null) return { from: start };
    if (appliedFrom === null) return { from: applied };
    if (appliedFrom !== start && !(await whatBecameOf(call, g, start, applied, heads, true)).trace) return { from: start };
    const { thrown, stillThere } = await whatBecameOf(call, g, appliedFrom, applied, heads);
    if (thrown.length && stillThere.length) return { from: applied, partly: { gone: thrown, stillThere } };
    return { from: thrown.length ? appliedFrom : applied };
  }
  async function readApplied(g: HostGit, top: string, id: string) {
    const refs = spaceRefPrefix(id);
    const applied = await readRef(g, top, `${refs}applied`);
    return { applied, appliedFrom: applied && await readRef(g, top, `${refs}applied-from`), appliedHead: applied && await readRef(g, top, `${refs}applied-head`) };
  }
  async function applyLocked<T>(g: HostGit, top: string, id: string, work: () => Promise<T>) {
    const common = await fs.realpath(resolve(top, await value(g, top, 'rev-parse', '--git-common-dir')));
    return inTurn(`${common}\0${id}`, work);
  }

  const describeApplyState: ReturnType<typeof Api.createCodeOut>['describeApplyState'] = request => session.withHostGit('code_out_failed', async (g, folder) => {
    const { repository, spaceId } = request ?? {};
    requireSpaceId(spaceId);
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    return applyLocked(g, top, spaceId, async (): Promise<ApplyState> => {
      const call = startCall(g, folder, top);
      const back = readingBack(call);
      const refs = spaceRefPrefix(spaceId);
      const start = await requireStart(g, top, spaceId);
      const result = await readRef(g, top, `${refs}result`);
      const recorded = await readApplied(g, top, spaceId);
      const lastApplied = recorded.applied;
      const closed = await readRef(g, top, `${refs}changes-closed`);
      const applying = closed ? null : await readRef(g, top, `${refs}applying`);
      let from: string | null = lastApplied ?? start;
      if (result) {
        try {
          let state;
          if (applying) {
            const base = await readRef(g, top, `${refs}applying-from`) ?? lastApplied ?? start;
            const read = await readInterrupted(call, back, applying, base, [recorded.appliedFrom, start]);
            state = read.state;
            if (state === 'finished') Object.assign(recorded, { applied: applying, appliedFrom: read.base, appliedHead: await readRef(g, top, `${refs}applying-head`) });
          }
          from = recorded.applied ?? start;
          if (!closed && state !== 'partly') from = (await decideBase(call, back, { start, ...recorded, head: await readRef(g, top, 'HEAD') })).from;
        } catch (error) {
          if (field(error, 'code') !== 'changes_undecided') throw error;
          from = null;
        }
      }
      let newPaths: number | null = null;
      if (result && from !== null) {
        try {
          newPaths = (await g.output(top, ['diff-tree', '-r', '-z', '--name-only', '--no-renames', from, result],
            { maxOutputBytes: listBytes, timeoutMs: applyTimeout })).split('\0').filter(Boolean).length;
        } catch (error) { if (field(error, 'code') !== 'command_output_too_large') throw error; }
      }
      return { changesRoute: closed ? 'closed' : 'open', result, lastApplied, newPaths, newPathsUndecided: from === null,
        newPathsOverLimit: result !== null && newPaths === null && from !== null, interruptedApply: applying !== null };
    });
  });

  async function filteredInTheWay(call: ApplyCall, g: HostGit, from: string, result: string) {
    const entries = (await comparedPaths(call, g, from, result)).filter(entry => isRegular(entry.from));
    await lookAtAll(call, entries);
    const same = entries.filter(entry => held(readingOf(call, entry.path), entry.from, call.settings) === 'raw');
    if (!same.length) return [];
    const config = await g.run(call.top, ['config', '-z', '--get-regexp', '^filter\\..*\\.(clean|process)$']);
    const drivers = new Set(config.stdout.split('\0').filter(Boolean)
      .map(entry => entry.slice(0, entry.indexOf('\n')).replace(/^filter\./, '').replace(/\.(?:clean|process)$/, '')));
    const attributes = (await g.output(call.top, ['check-attr', '-z', '--stdin', 'filter'],
      { env: { GIT_INDEX_FILE: join(call.directory, 'no-index') }, stdin: same.map(entry => `${entry.path}\0`).join('') })).split('\0');
    const covered = new Set<string | undefined>();
    for (let i = 0; i + 2 < attributes.length; i += 3) if (drivers.has(present(attributes[i + 2]))) covered.add(attributes[i]);
    const asked = same.filter(entry => covered.has(entry.path));
    await cleanIds(call, g, asked.map(entry => entry.path));
    return asked.filter(entry => readingOf(call, entry.path).clean !== entry.from.id).map(entry => entry.path);
  }
  async function differFromHead(call: ApplyCall, g: HostGit, head: string | null, paths: string[]) {
    const sides = new Map<string, GitSide>();
    const tree = head === null ? '' : await g.output(call.top, ['ls-tree', '-r', '-z', '--full-tree', head], { maxOutputBytes: listBytes });
    for (const entry of tree.split('\0')) {
      const tab = entry.indexOf('\t');
      const [mode, , id] = entry.slice(0, tab).split(' ');
      if (tab >= 0) sides.set(entry.slice(tab + 1), { mode, id });
    }
    const matches = (path: string) => held(readingOf(call, path), sides.get(path) ?? { mode: '000000', id: '' }, call.settings);
    await cleanIds(call, g, paths.filter(path => isRegular(sides.get(path) ?? { mode: '', id: '' }) && matches(path) !== 'raw'));
    return paths.some(path => !matches(path));
  }

  async function preparePatch(call: ApplyCall, from: string, result: string, { maxChangedBytes, maxChangedEntries }: ChangeLimits) {
    const { g, top } = call;
    const tooMany: ChangeRefusals['tooMany'] = (what, limit) => new SpaceError('changes_too_large',
      `The work of the space is too large to apply as uncommitted changes: it ${what}. Nothing was changed. Apply it as a branch instead.`, { limit });
    const refuse: ChangeRefusals = { tooMany, tooLarge: (bytes, limit) => tooMany(`would read and write ${bytes} bytes, more than the limit of ${limit}`, limit) };
    const change = await measureChange(g, top, { maxChangedBytes, maxChangedEntries, maxFolders: maxChangedEntries, maxFolderSteps: maxChangedEntries * 32 },
      refuse, () => listed(call, g, from, result));
    if (!change.changedPaths) return { outcome: 'nothing' as const };
    const names = { ignoreCase: await configFlag(g, top, 'core.ignorecase'), precompose: await configFlag(g, top, 'core.precomposeunicode') };
    if (change.created.length) {
      const all = names.ignoreCase || names.precompose
        ? (await g.output(top, ['ls-tree', '-r', '-z', '--name-only', result], { maxOutputBytes: listBytes })).split('\0').filter(Boolean) : [];
      const refused = nameNotAllowedHere(change.created, all, { platform, ...names, deleted: change.deleted, top, longPaths: await configFlag(g, top, 'core.longpaths') });
      if (refused) {
        const { rule } = refused;
        const [path, other = null] = reported([refused.path, refused.other ?? '']).paths;
        const details = { path, rule, other };
        if (rule === 'case_only_rename') throw new SpaceError(rule,
          `The agent renamed ${other} to ${path}, changing only the case of the name, and on this computer that cannot be applied as uncommitted changes, so nothing was changed. The branch holds it: apply the work as a branch, or have the agent choose a new name and bring the work out again.`, details);
        const why = rule === 'differs_only_in_case' ? `differs from ${other} only in case, and this computer takes the two for one file`
          : rule === 'path_too_long' ? "is a path too long for this computer, in your project's folder" : 'has a name this computer cannot hold';
        throw new SpaceError('name_not_allowed_here', `The agent made ${path}, which ${why}, so nothing was changed. Have the agent rename it, then bring the work out again.`, details);
      }
    }
    const folder = await firstRedirectedFolder(top, change.paths, { ...names, deletedLinks: change.deletedLinks });
    if (folder !== null) return { outcome: 'blocked' as const, folder };
    const patch = await patchOf(call, g, from, result).catch(error => {
      throw new SpaceError('patch_not_possible', `A patch of the work of the space could not be built, so nothing was changed. Apply it as a branch instead. Git said: ${field(error, 'message')}`, { cause: field(error, 'code') ?? null });
    });
    try { return { outcome: 'checked' as const, change, patch: patch.file, check: await checkOf(call, g, from, result) }; }
    catch (error) {
      if (field(error, 'code') === 'command_timeout') return { outcome: 'slow' as const };
      throw error;
    }
  }

  async function explainConflict(call: ApplyCall, from: string, result: string, start: string, created: string[], check: CommandResult) {
    const { g, top } = call;
    const blocked: string[] = [];
    for (const path of created) if (await fs.lstat(join(top, ...path.split('/'))).then(() => true, () => false)) blocked.push(path);
    const ignored = await listIgnoredPathsWithin(async (args, { input, indexFile, timeoutMs, signal }) => {
      const { code, stdout } = await g.run(top, args, { stdin: input, timeoutMs, signal, killTree: indexFile !== undefined, maxOutputBytes: listBytes,
        env: indexFile === undefined ? {} : { GIT_INDEX_FILE: indexFile } });
      return { exitCode: code, stdout };
    }, blocked, applyTimeout).catch(() => []);
    const code = 'changes_do_not_apply';
    const exitCode = check.code;
    if (ignored.length) {
      const shown = reported(ignored);
      return new SpaceError(code, `Your project already has ${shown.paths[0]}, which git ignores here, and the work of the space adds a file of the same name, so nothing was changed. ${branchFromNow} Git said: ${said(check)}`, { exitCode, ignoredInTheWay: shown });
    }
    const filtered = await filteredInTheWay(call, readingBack(call), from, result).catch(() => []);
    if (filtered.length) {
      const shown = reported(filtered);
      return new SpaceError(code, `The work of the space changes ${someOf(shown)} again, which a filter such as Git LFS handles in your project. Files like that cannot be updated as uncommitted changes a second time, so nothing was changed. ${branchFromNow}`, { exitCode, filteredInTheWay: shown });
    }
    const since = from === start ? 'since the space was made' : 'since its work was last applied here';
    return new SpaceError(code, `The work of the space does not fit your project any more: your project changed ${since}, so nothing was changed now. ${branchFromNow} Git said: ${said(check)}`, { exitCode });
  }

  async function applyChanges(call: ApplyCall, id: string, limits: ChangeLimits): Promise<ApplyChangesResult> {
    const { g, top } = call;
    const refs = spaceRefPrefix(id);
    const start = await requireStart(g, top, id);
    const result = await requireResult(g, top, id);
    if (await readRef(g, top, `${refs}changes-closed`)) throw new SpaceError('changes_route_closed', `The work of this space is no longer applied as uncommitted changes: it and your project went apart. ${branchFromNow}`);
    type Intent = { at: string; base: string | null; head: string | null };
    const update = (message: string, lines: string[]) => g.run(top, ['update-ref', '-m', `openchamber: ${message}`, '--stdin'], { stdin: lines.map(entry => `${entry}\n`).join('') });
    const closing = `the work of space ${id} is applied as a branch now`;
    const forget = ({ at, base, head }: Intent) => [`delete ${refs}applying ${at}`,
      ...(base ? [`delete ${refs}applying-from ${base}`] : []), ...(head ? [`delete ${refs}applying-head ${head}`] : [])];
    const remember = (intent: Intent, base: string) => [`update ${refs}applied ${intent.at}`, `update ${refs}applied-from ${base}`,
      intent.head ? `update ${refs}applied-head ${intent.head}` : `delete ${refs}applied-head`, ...forget(intent)];
    const close = async (intent?: Intent | null) => (await update(closing,
      [`update ${refs}changes-closed ${intent?.at ?? result}`, ...(intent ? forget(intent) : [])])).code === 0;
    const recorded = await readApplied(g, top, id);
    const head = await readRef(g, top, 'HEAD');
    const back = readingBack(call);
    const applying = await readRef(g, top, `${refs}applying`);
    let intent: Intent | null = applying === null ? null
      : { at: applying, base: await readRef(g, top, `${refs}applying-from`), head: await readRef(g, top, `${refs}applying-head`) };
    let decision;
    try {
      if (intent) {
        const { state, base } = await readInterrupted(call, back, intent.at, intent.base ?? recorded.applied ?? start, [recorded.appliedFrom, start]);
        if (state === 'partly') throw new SpaceError('changes_partly_applied',
          `An earlier apply of the work of this space was interrupted, and part of it is in your project: look at what changed. Your project is now in a state this cannot reason about. ${branchFromNow}`,
          { interrupted: true, recorded: await close(intent) });
        const finished = state === 'finished';
        await g.output(top, ['update-ref', '-m', `openchamber: sorted out an interrupted apply of space ${id}`, '--stdin'],
          { stdin: (finished ? remember(intent, base) : forget(intent)).map(entry => `${entry}\n`).join('') });
        if (finished) Object.assign(recorded, { applied: intent.at, appliedFrom: base, appliedHead: intent.head });
        intent = null;
      }
      decision = await decideBase(call, back, { start, ...recorded, head });
    } catch (error) {
      if (field(error, 'code') !== 'changes_undecided') throw error;
      const saved = await close(intent);
      throw new SpaceError('changes_undecided', `${field(error, 'message')} So nothing was changed. ${branchFromNow}`, withTransferErrorDetails(field(error, 'details'), { recorded: saved }));
    }
    if (decision.partly) {
      await close();
      const gone = reported(decision.partly.gone);
      const kept = reported(decision.partly.stillThere);
      const inTheWay = await differFromHead(call, back, head, decision.partly.stillThere).catch(() => true);
      throw new SpaceError('changes_do_not_apply',
        `You threw away part of what was last applied from this space: ${someOf(gone)} ${gone.count === 1 ? 'is' : 'are'} back as before, while ${someOf(kept)} ${kept.count === 1 ? 'is' : 'are'} still there or changed since. An apply now would leave out what you threw away without a word, so nothing was changed. ${branchFromNow}${inTheWay ? ' Before you merge that branch or switch to it, remove or commit the files of this space that are still in your project, or git will refuse.' : ''}`,
        { thrownAway: gone, stillThere: kept });
    }
    const { from } = decision;
    const prepared = await preparePatch(call, from, result, limits);
    if (prepared.outcome === 'nothing') return { status: 'nothing_to_apply' };
    if (prepared.outcome === 'blocked') {
      await close();
      const path = reported([prepared.folder]).paths[0];
      throw new SpaceError('changes_blocked_by_link', `The work of the space writes into ${path}, which in your project is a link to another place, so nothing was changed. ${branchFromNow}`, { path });
    }
    if (prepared.outcome === 'slow') {
      await close();
      throw new SpaceError('changes_undecided', `Checking whether the work of the space fits your project took longer than ${applyTimeout / 1000} seconds, so nothing was changed. ${branchFromNow}`, { limitMs: applyTimeout });
    }
    const { change, patch, check } = prepared;
    if (check.code) {
      await close();
      throw await explainConflict(call, from, result, start, change.created, check);
    }
    const current = { at: result, base: from, head };
    await g.output(top, ['update-ref', '-m', `openchamber: applying the work of space ${id}`, '--stdin'],
      { stdin: `update ${refs}applying ${result}\nupdate ${refs}applying-from ${from}\n${head ? `update ${refs}applying-head ${head}\n` : ''}` });
    const done = await g.run(top, [...applyArgs, patch], { timeoutMs: applyTimeout, maxOutputBytes: outputTail, keepTail: true, killTree: true, keepAtExit: true });
    if (done.code) throw new SpaceError('changes_partly_applied',
      `Applying the work of the space stopped in the middle, so part of it may be in your project already: look at what changed. Your project is now in a state this cannot reason about. ${branchFromNow} Git said: ${said(done)}`,
      { exitCode: done.code, recorded: await close(current) });
    const remembered = (await update(`applied the work of space ${id}`, remember(current, from))).code === 0;
    return { status: 'applied', appliedPaths: change.changedPaths, remembered, nestedRepositories: change.nestedRepositories, conflicted: reported(await conflictedPaths(patch)) };
  }
  const applyAsChanges: ReturnType<typeof Api.createCodeOut>['applyAsChanges'] = request => session.withHostGit('code_out_failed', async (g, folder) => {
    const { repository, spaceId, maxChangedBytes = defaults.maxChangedBytes, maxChangedEntries = defaults.maxChangedEntries } = request ?? {};
    requireSpaceId(spaceId);
    const limits = { maxChangedBytes, maxChangedEntries };
    checkLimits(limits, Object.keys(limits), SpaceError);
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    return applyLocked(g, top, spaceId, () => applyChanges(startCall(g, folder, top), spaceId, limits));
  });
  return { bringCodeOut, applyAsBranch, applyAsChanges, describeApplyState };
};
