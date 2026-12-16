import type { GitProcess } from '../git-process/index.js';
import { isGitVersionAtLeast, parseGitVersion } from '../spaces/host-git.js';
import { isGitString } from './input-guards.js';

type StashGit = { raw(args: string[]): Promise<string> };
type OpenRepository = (directory: string) => Promise<{ git: StashGit }>;
type StartGit = (directory: string, args: string[]) => Promise<GitProcess>;

const STASH_COMMIT_HASH = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const STASH_POSITION = /^stash@\{\d+\}$/;
const FIELD_SEPARATOR = '\x1f';
const NOT_LISTED = 'This stash is no longer in the list';
const LIST_CHANGED = 'The stash list changed while this stash was being dropped';
const PREPARE_TIMEOUT_MS = 10_000;
const HASH_ACTION_MINIMUM_GIT = { major: 2, minor: 33, patch: 1 };

type StashOptions = { ref?: unknown };
type StashEntry = { ref: string; hash: string; message: string; relativeTime: string };
type StashError = Error & { code?: string | undefined; reason?: string | undefined; applied?: boolean | undefined };

export type StashHashActionReason = 'multiple-stashes' | 'git-too-old' | 'git-version-unknown';
export type StashHashActions =
  | { available: true }
  | { available: false; reason: StashHashActionReason; version?: string };
export type StashListState = { stashes: StashEntry[]; hashActions: StashHashActions };
const fail = (message: string, fields: { code?: string | undefined; reason?: string | undefined; applied?: boolean | undefined } = {}): StashError => Object.assign(new Error(message), fields);
const notListed = () => fail(NOT_LISTED, { code: 'STASH_NOT_LISTED' });
const versionText = (version: { major: number; minor: number; patch: number }) => `${version.major}.${version.minor}.${version.patch}`;
const unavailableText = (action: 'Dropping' | 'Popping', reason: StashHashActionReason, version?: string) => {
  const opening = action === 'Dropping' ? 'Dropping a stash by hash' : 'Popping a stash by hash';
  const ending = action === 'Dropping' ? 'the stash is still listed.' : 'nothing was applied and the stash is still listed.';
  if (reason === 'multiple-stashes') return `${opening} needs it to be the only stash listed, but several stashes are listed; ${ending}`;
  if (reason === 'git-too-old') return `${opening} needs Git 2.33.1 or later; this Git is ${version}; ${ending}`;
  return `${opening} needs Git 2.33.1 or later, and the installed Git version could not be read; ${ending}`;
};
const unavailableError = (action: 'Dropping' | 'Popping', reason: StashHashActionReason, version?: string) =>
  fail(unavailableText(action, reason, version), { code: 'STASH_HASH_ACTION_UNAVAILABLE', reason });

const requestedRef = ({ ref }: StashOptions, allowPosition = false) => {
  if (ref === undefined && allowPosition) return 'stash@{0}';
  const trimmed = isGitString(ref) ? ref.trim() : '';
  if (!STASH_COMMIT_HASH.test(trimmed) && !(allowPosition && STASH_POSITION.test(trimmed))) {
    throw Object.assign(new Error('Invalid stash reference'), { statusCode: 400 });
  }
  return trimmed;
};

export function createStashOperations(openRepository: OpenRepository, startGit: StartGit) {
  async function readStashes(git: StashGit): Promise<StashEntry[]> {
    const output = await git.raw(['stash', 'list', '--format=%gd%x1f%H%x1f%cr%x1f%gs']);
    return String(output || '')
      .split(/\r?\n/)
      .filter((line) => line.trim())
      .map((line) => {
        const [ref = '', hash = '', relativeTime = '', ...messageParts] = line.split(FIELD_SEPARATOR);
        return { ref: ref.trim(), message: messageParts.join(FIELD_SEPARATOR).trim(), relativeTime, hash };
      })
      .filter((entry) => entry.ref);
  }

  async function listStashes(directory: string) {
    const { git } = await openRepository(directory);
    return readStashes(git);
  }

  async function countStashFiles<Refs>(directory: string, refs?: Refs) {
    const { git } = await openRepository(directory);
    const uniqueRefs = [...new Set((Array.isArray(refs) ? refs : []).map((ref) => String(ref || '').trim()).filter(Boolean))];
    const counts: Record<string, number> = {};
    let cursor = 0;
    const worker = async () => {
      while (cursor < uniqueRefs.length) {
        const ref = uniqueRefs[cursor++];
        if (!ref) continue;
        try {
          const names = await git.raw(['stash', 'show', '--include-untracked', '--name-only', ref]);
          counts[ref] = String(names || '').split('\n').map((line) => line.trim()).filter(Boolean).length;
        } catch {
          counts[ref] = 0;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, uniqueRefs.length) }, () => worker()));
    return counts;
  }

  async function readGitVersion(directory: string) {
    let child: GitProcess;
    try {
      child = await startGit(directory, ['version']);
    } catch {
      return null;
    }
    let stdout = '';
    child.stdout?.on('data', (chunk) => { stdout += chunk; });
    child.stderr?.resume();
    const code = await new Promise<number | null>((resolve) => {
      let settled = false;
      const settle = (value: number | null) => {
        if (settled) return;
        settled = true;
        resolve(value);
      };
      child.on('error', () => settle(null));
      child.on('close', (exitCode: number | null) => settle(exitCode));
    });
    if (code !== 0) return null;
    const text = stdout.trim();
    return { raw: text, parsed: parseGitVersion(text) };
  }

  async function hashActionSupport(directory: string): Promise<StashHashActions> {
    const found = await readGitVersion(directory);
    if (!found?.parsed) return { available: false, reason: 'git-version-unknown' };
    if (!isGitVersionAtLeast(found.parsed, HASH_ACTION_MINIMUM_GIT)) {
      return { available: false, reason: 'git-too-old', version: versionText(found.parsed) };
    }
    return { available: true };
  }

  async function listStashesWithActions(directory: string): Promise<StashListState> {
    const stashes = await listStashes(directory);
    if (stashes.length > 1) return { stashes, hashActions: { available: false, reason: 'multiple-stashes' } };
    if (stashes.length === 0) return { stashes, hashActions: { available: true } };
    return { stashes, hashActions: await hashActionSupport(directory) };
  }

  async function stashApply(directory: string, options: StashOptions = {}) {
    const ref = requestedRef(options, true);
    const { git } = await openRepository(directory);
    await git.raw(['stash', 'apply', '--index', ref]);
    return { success: true, ref };
  }

  async function requireHashActionSupport(directory: string, action: 'Dropping' | 'Popping') {
    const support = await hashActionSupport(directory);
    if (!support.available) throw unavailableError(action, support.reason, support.version);
  }

  async function deleteSingleRefWithRecheck(directory: string, git: StashGit, entry: StashEntry, apply?: () => Promise<void>) {
    let child: GitProcess;
    try {
      child = await startGit(directory, ['update-ref', '--stdin']);
    } catch (error) {
      throw new Error((error instanceof Error ? error.message : String(error)).trim() || 'git update-ref --stdin could not be started');
    }
    let stdout = '';
    let stderr = '';
    let closed = false;
    let closeCode: number | null = null;
    let closeSignal: string | null = null;
    let resolvePrepared: (locked: boolean) => void = () => {};
    let preparedSettled = false;
    const prepared = new Promise<boolean>((resolve) => { resolvePrepared = resolve; });
    const settlePrepared = (locked: boolean) => {
      if (preparedSettled) return;
      preparedSettled = true;
      resolvePrepared(locked);
    };
    const closePromise = new Promise<void>((resolve) => {
      let resolved = false;
      const finish = () => {
        if (resolved) return;
        resolved = true;
        closed = true;
        settlePrepared(false);
        resolve();
      };
      child.on('error', (error) => {
        stderr ||= error instanceof Error ? error.message : String(error);
        finish();
      });
      child.on('close', (code: number | null, signal: string | null) => {
        closeCode = code;
        closeSignal = signal;
        finish();
      });
    });
    child.stdout?.on('data', (chunk) => {
      stdout += String(chunk);
      if (stdout.includes('prepare: ok\n')) settlePrepared(true);
    });
    child.stderr?.on('data', (chunk) => { stderr += String(chunk); });
    child.stdin?.on('error', () => {});
    const timer = setTimeout(() => settlePrepared(false), PREPARE_TIMEOUT_MS);
    const stopChild = async () => {
      try { child.stdin?.end('abort\n'); } catch (error) { void error; }
      await Promise.race([closePromise, new Promise((resolve) => setTimeout(resolve, 1000))]);
      if (!closed) {
        try { child.kill('SIGKILL'); } catch (error) { void error; }
        await Promise.race([closePromise, new Promise((resolve) => setTimeout(resolve, 1000))]);
      }
    };
    try {
      child.stdin?.write(`start\ndelete refs/stash ${entry.hash}\nprepare\n`);
      const locked = await prepared;
      clearTimeout(timer);
      if (!locked) {
        await stopChild();
        const detail = stderr.trim() || stdout.trim();
        if (detail) throw new Error(detail);
        throw new Error(`git update-ref --stdin did not lock refs/stash within ${PREPARE_TIMEOUT_MS / 1000} seconds`);
      }
      let failure: Error | undefined;
      try {
        if (closed) throw new Error(stderr.trim() || 'Git released the stash lock');
        const rows = await readStashes(git);
        const matches = rows.filter((row) => row.hash === entry.hash);
        if (matches.length === 0) throw notListed();
        if (rows.length !== 1 || matches[0]?.message !== entry.message) throw new Error(LIST_CHANGED);
        if (closed) throw new Error(stderr.trim() || 'Git released the stash lock');
        await apply?.();
      } catch (error) {
        failure = error instanceof Error ? error : new Error(String(error));
      }
      if (closed) {
        if (failure) throw failure;
        throw new Error(stderr.trim() || `git update-ref --stdin exited with code ${closeCode ?? closeSignal ?? 'unknown'}`);
      }
      if (failure) {
        await stopChild();
        throw failure;
      }
      child.stdin?.end('commit\n');
      await closePromise;
      if (!stdout.includes('commit: ok\n')) {
        throw new Error(stderr.trim() || `Git did not acknowledge the stash deletion (exit ${closeCode ?? closeSignal ?? 'unknown'})`);
      }
    } finally {
      clearTimeout(timer);
      if (!closed) {
        try { child.kill('SIGKILL'); } catch (error) { void error; }
      }
    }
  }

  async function dropSingleStash(directory: string, git: StashGit, entry: StashEntry) {
    try {
      await deleteSingleRefWithRecheck(directory, git, entry);
    } catch (error) {
      const reason = (error instanceof Error ? error.message : String(error)).trim();
      if (reason === NOT_LISTED) throw notListed();
      if (reason === LIST_CHANGED || /cannot lock ref 'refs\/stash': is at [0-9a-f]+ but expected [0-9a-f]+/.test(reason)) {
        throw fail(LIST_CHANGED, { code: 'STASH_LIST_CHANGED' });
      }
      throw fail(`Could not confirm the stash was dropped: ${reason}`, { code: 'STASH_DROP_FAILED' });
    }
    return { success: true, ref: entry.hash };
  }

  async function listedHashEntry(directory: string, git: StashGit, hash: string, action: 'Dropping' | 'Popping') {
    const rows = await readStashes(git);
    const matches = rows.filter((row) => row.hash === hash);
    if (matches.length === 0) throw notListed();
    if (matches.length > 1) {
      throw fail('This stash is listed more than once; use git to pick the entry', { code: 'STASH_HASH_ACTION_UNAVAILABLE', reason: 'multiple-stashes' });
    }
    if (rows.length > 1) throw unavailableError(action, 'multiple-stashes');
    const [entry] = matches;
    if (!entry) throw notListed();
    await requireHashActionSupport(directory, action);
    return entry;
  }

  async function stashDrop(directory: string, options: StashOptions = {}) {
    const ref = requestedRef(options);
    const { git } = await openRepository(directory);
    const entry = await listedHashEntry(directory, git, ref, 'Dropping');
    return dropSingleStash(directory, git, entry);
  }

  async function stashPop(directory: string, options: StashOptions = {}) {
    const ref = requestedRef(options);
    const { git } = await openRepository(directory);
    const entry = await listedHashEntry(directory, git, ref, 'Popping');
    let applied = false;
    try {
      await deleteSingleRefWithRecheck(directory, git, entry, async () => {
        await git.raw(['stash', 'apply', '--index', entry.hash]);
        applied = true;
      });
    } catch (error) {
      if (!applied) throw error;
      const reason = (error instanceof Error ? error.message : String(error)).trim();
      throw fail(`The changes are applied, but Git did not confirm the stash was dropped: ${reason}`, { applied: true });
    }
    return { success: true, ref };
  }

  return { listStashes, listStashesWithActions, countStashFiles, stashApply, stashDrop, stashPop };
}
