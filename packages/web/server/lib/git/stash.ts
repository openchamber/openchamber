import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { SimpleGit } from 'simple-git';
import type { GitProcess } from '../git-process/index.js';
import { isGitString } from './input-guards.js';
import { normalizeGitOutputPath } from './output-path.js';

type OpenRepository = (directory: string) => Promise<{ git: Pick<SimpleGit, 'raw'> }>;
type StartGit = (directory: string, args: string[]) => Promise<GitProcess>;

const STASH_COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const STASH_POSITION = /^stash@\{\d+\}$/;
const LOGGED_AT = /\{(\d+)\}/;
const FIELD_SEPARATOR = '\x1f';
const NOT_LISTED = 'This stash is no longer in the list';
const LIST_CHANGED = 'The stash list changed while this stash was being dropped';
const PREPARE_TIMEOUT_MS = 10_000;
const FLUSHES_PREPARE = 2_033_001;

type StashOptions = { ref?: unknown };
type StashRow = { hash: string; message: string };

const describe = ({ hash, message }: StashRow) => `${hash} "${message}"`;
const messageOf = <Value>(error: Value) => (error instanceof Error ? error.message : String(error)).trim();
const sameRow = (left: StashRow) => (right: StashRow) => left.hash === right.hash && left.message === right.message;
const quoted = (text: string) => `'${text.replaceAll("'", "'\\''")}'`;
const stashRef = (git: Pick<SimpleGit, 'raw'>) => git.raw(['rev-parse', '-q', '--verify', 'refs/stash'])
  .then((output) => ({ hash: output.trim(), error: '' }), (error) => ({ hash: '', error: `refs/stash could not be read: ${messageOf(error)}` }));
const separatesByTime = (stashes: { loggedAt: number }[], entry: { loggedAt: number }) => {
  const index = stashes.indexOf(entry);
  return stashes.every((stash, position) => position === index || (position < index) === (stash.loggedAt > entry.loggedAt));
};

const requestedRef = ({ ref }: StashOptions) => {
  if (ref === undefined) return 'stash@{0}';
  const trimmed = isGitString(ref) ? ref.trim() : '';
  if (!STASH_POSITION.test(trimmed) && !STASH_COMMIT_HASH.test(trimmed)) {
    throw Object.assign(new Error('Invalid stash reference'), { statusCode: 400 });
  }
  return trimmed;
};

export function createStashOperations(openRepository: OpenRepository, startGit: StartGit) {
  async function listStashes(directory: string) {
    const { git } = await openRepository(directory);
    const output = await git.raw(['stash', 'list', '--date=unix', '--format=%gd%x1f%H%x1f%cr%x1f%gs']);
    return String(output || '')
      .split(/\r?\n/)
      .map((line) => line.split(FIELD_SEPARATOR))
      .filter(([selector = '']) => selector.trim())
      .map(([selector = '', hash = '', relativeTime = '', ...messageParts], index) => ({
        ref: `stash@{${index}}`,
        loggedAt: Number(LOGGED_AT.exec(selector)?.[1]),
        message: messageParts.join(FIELD_SEPARATOR),
        relativeTime,
        hash,
      }));
  }

  async function listedOnce(directory: string, hash: string) {
    const stashes = await listStashes(directory);
    const [entry, ...others] = stashes.filter((stash) => stash.hash === hash);
    if (!entry) throw new Error(NOT_LISTED);
    if (others.length) throw new Error('This stash is listed more than once; use git to pick the entry');
    return { entry, stashes };
  }

  async function stashApply(directory: string, options: StashOptions = {}) {
    const { git } = await openRepository(directory);
    const ref = requestedRef(options);
    await git.raw(['stash', 'apply', '--index', ref]).catch(async () => {
      await git.raw(['stash', 'apply', ref]);
    });
    return { success: true, ref };
  }

  async function putBack(git: Pick<SimpleGit, 'raw'>, directory: string, dropped: StashRow, expected: number) {
    const stored = await git.raw(['stash', 'store', '-m', dropped.message, dropped.hash]).then(() => '', messageOf);
    const listed = await listStashes(directory).catch(() => null);
    if (listed && listed.filter(sameRow(dropped)).length >= expected) return;
    const kept = listed?.find((stash) => stash.hash === dropped.hash);
    const cause = kept ? `its commit is still listed as "${kept.message}", so its changes are kept` : `put it back with git stash store -m ${quoted(dropped.message)} ${dropped.hash}, or find it among the dangling commits git fsck --lost-found lists`;
    throw new Error(`${LIST_CHANGED}, and a row of stash ${describe(dropped)} was dropped in its place and is not listed again${stored ? ` (${stored})` : ''}: ${cause}`);
  }

  function droppedRow(before: StashRow[], after: StashRow[], labels: string[], label: string, leftover: string) {
    if (leftover && after.length === 0) return { hash: leftover, message: label };
    const sameLabel = (rows: { message: string }[]) => rows.filter((row) => row.message === label).length;
    if (labels.filter((row) => row === label).length > sameLabel(before)) return null;
    const remaining = [...after];
    const missing = before.filter((stash) => {
      const index = remaining.findIndex(sameRow(stash));
      if (index !== -1) remaining.splice(index, 1);
      return index === -1;
    });
    const [candidate, ...others] = missing.filter((stash) => stash.message === label);
    return candidate && others.every(sameRow(candidate)) ? candidate : null;
  }

  async function reflogEmpty(git: Pick<SimpleGit, 'raw'>) {
    const output = await git.raw(['rev-parse', '--show-ref-format', '--path-format=absolute', '--git-path', 'logs/refs/stash']);
    const format = output.slice(0, output.indexOf('\n')).replace(/\r$/, '');
    const file = normalizeGitOutputPath(output.slice(output.indexOf('\n') + 1).replace(/\r?\n$/, ''));
    if (format !== 'reftable' && !path.isAbsolute(file)) throw new Error(`git named no absolute path for the stash reflog: ${file}`);
    return async () => (format === 'reftable' ? !(await git.raw(['log', '-g', '--format=%H', 'refs/stash', '--'])).trim() : (await readFile(file, 'utf8')) === '');
  }

  async function deleteRefUnderLock(directory: string, hash: string, confirm: () => Promise<boolean>) {
    const child = await startGit(directory, ['update-ref', '--stdin']);
    let output = '';
    let errors = '';
    const closed = new Promise<number | null>((resolve) => child.on('close', resolve));
    const prepared = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(false), PREPARE_TIMEOUT_MS);
      child.stdout?.on('data', (chunk) => {
        output += chunk;
        if (output.includes('prepare: ok\n')) resolve(true);
      });
      void closed.then(() => resolve(false));
      void closed.finally(() => clearTimeout(timer));
    });
    child.stderr?.on('data', (chunk) => { errors += chunk; });
    child.on('error', (error) => { errors ||= messageOf(error); });
    child.stdin?.on('error', () => {});
    child.stdin?.write(`start\ndelete refs/stash ${hash}\nprepare\n`);
    const held = await prepared;
    const verdict = held ? await confirm().then((commit) => ({ commit }), (error) => ({ commit: false, error })) : { commit: false };
    child.stdin?.end(verdict.commit ? 'commit\n' : 'abort\n');
    const code = await closed;
    if ('error' in verdict) throw verdict.error;
    if (!held) throw new Error(errors.trim() || `git update-ref --stdin did not report the ref locked within ${PREPARE_TIMEOUT_MS / 1000} seconds`);
    if (code !== 0) throw new Error(errors.trim() || `git update-ref --stdin exited with code ${code}`);
  }

  async function gitVersion(directory: string) {
    const child = await startGit(directory, ['version']);
    let output = '';
    child.stdout?.on('data', (chunk) => { output += chunk; });
    child.stderr?.resume();
    await new Promise((resolve) => { child.on('close', resolve); child.on('error', resolve); });
    return output.trim();
  }

  async function clearEmptiedRef(git: Pick<SimpleGit, 'raw'>, directory: string, hash: string) {
    const version = await gitVersion(directory).catch(() => '');
    const known = /^git version (\d+)\.(\d+)\.(\d+)/.exec(version);
    if (known && Number(known[1]) * 1_000_000 + Number(known[2]) * 1_000 + Number(known[3]) < FLUSHES_PREPARE) return `${version} answers a ref transaction only when it exits, so the ref was left in place; git 2.33.1 or later removes it`;
    const failure = await reflogEmpty(git).then((confirm) => deleteRefUnderLock(directory, hash, confirm)).then(() => '', messageOf);
    if (!failure) return '';
    const named = await stashRef(git);
    return named.error || named.hash === hash ? [failure, named.error].filter(Boolean).join('; ') : '';
  }

  async function stashDrop(directory: string, options: StashOptions = {}) {
    const { git } = await openRepository(directory);
    const ref = requestedRef(options);
    if (!STASH_COMMIT_HASH.test(ref)) {
      await git.raw(['stash', 'drop', ref]);
      return { success: true, ref };
    }
    let { entry, stashes: before } = await listedOnce(directory, ref);
    const untilNextSecond = (entry.loggedAt + 1) * 1000 - Date.now();
    if (untilNextSecond > 0 && untilNextSecond <= 1000) {
      await new Promise((resolve) => setTimeout(resolve, untilNextSecond + 20));
      ({ entry, stashes: before } = await listedOnce(directory, ref));
    }
    const byTime = (entry.loggedAt + 1) * 1000 <= Date.now() && separatesByTime(before, entry);
    const selector = byTime ? `stash@{@${entry.loggedAt + 1} +0000}` : entry.ref;
    const report = await git.raw(['reflog', 'delete', '--rewrite', '--updateref', '--verbose', `refs/${selector}`]).catch((error) => {
      throw new Error(`${LIST_CHANGED}, so nothing was dropped: ${messageOf(error)}`);
    });
    const rows = report.split(/\r?\n/).filter(Boolean);
    const labels = rows.map((row) => row.replace(/^(?:keep|prune) /, ''));
    const label = labels[rows.findIndex((row) => row.startsWith('prune '))];
    if (label === undefined) throw new Error(`${LIST_CHANGED}, so nothing was dropped`);
    const named = rows.length === 1 ? await stashRef(git) : { hash: '', error: '' };
    const leftover = named.hash;
    const after = await listStashes(directory).catch((error) => {
      throw new Error(`The stash list could not be read after the drop (${messageOf(error)}), so it is unknown whether the stash git removed, "${label}", is this one. Before the drop the list held ${before.map(describe).join(', ')}. Put back any of them that git stash list no longer shows with git stash store -m "<label>" <hash>; a stash added at that moment is among the dangling commits git fsck --lost-found lists`);
    });
    const stale = after.length > 0 ? '' : await (leftover ? clearEmptiedRef(git, directory, leftover) : named.error);
    const dropped = droppedRow(before, after, labels, label, leftover);
    if (stale && dropped) {
      throw new Error(sameRow(dropped)(entry)
        ? `The stash was dropped, but refs/stash may still name its commit ${dropped.hash}, as removing that ref was not confirmed (${stale}). While git stash list is empty, git stash pop and git stash apply without a stash name would apply it again; the next stash saved replaces it`
        : `${LIST_CHANGED}, and git dropped stash ${describe(dropped)} in its place. It is no longer listed, and refs/stash may still name it, as removing that ref was not confirmed (${stale}). Apply its changes with git stash apply ${dropped.hash}`);
    }
    if (dropped && sameRow(dropped)(entry)) return { success: true, ref };
    if (!dropped) {
      throw new Error(`Git dropped the stash "${label}", which another worktree added at that moment, in place of this one, and its commit is not known here. Find it among the dangling commits git fsck --lost-found lists, and put it back with git stash store -m ${quoted(label)} <hash>`);
    }
    await putBack(git, directory, dropped, after.filter(sameRow(dropped)).length + 1);
    throw new Error(after.some((stash) => stash.hash === ref) ? `${LIST_CHANGED}, so it is still listed` : NOT_LISTED);
  }

  async function stashPop(directory: string, options: StashOptions = {}) {
    const ref = requestedRef(options);
    if (STASH_COMMIT_HASH.test(ref)) await listedOnce(directory, ref);
    await stashApply(directory, { ref });
    await stashDrop(directory, { ref }).catch((error) => {
      throw Object.assign(new Error(`The changes are applied, but dropping the stash failed: ${messageOf(error)}. Remove it with Drop if it is still listed`), { applied: true });
    });
    return { success: true, ref };
  }

  return { listStashes, stashApply, stashDrop, stashPop };
}
