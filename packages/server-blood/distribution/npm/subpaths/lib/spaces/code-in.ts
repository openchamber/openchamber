import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { binding } from '../../native.js';
import {
  EXT_UNCARRIABLE, INNER_MARGIN_SECONDS, SNAPSHOT_IDENTITY, buildExtUrl, createTransferSession, innerSeconds, line,
  objectIdPattern, requireInnerMargin, requireTimeout, spaceRefPrefix, startRef, zeroObjectId,
} from './code-transfer.js';
import { SpaceError } from './errors.js';
import { tail } from './exec-http.js';
import { requiredFailureProperty as field } from './failure.js';
import { requireSpaceId } from './labels.js';
import {
  IMAGE_GIT, IMAGE_ONLY_PATH, IMAGE_SH, IMAGE_TIMEOUT, requireSpaceProjectPath, spaceHistoryPath, spaceProjectPath,
} from './layout.js';
import type { HostGit } from './code-transfer.js';
import type { CommandResult } from './command-contracts.js';
import type {
  createCodeIn as Create, HistoryRequest, HistoryResult, SnapshotRequest,
} from '../../../contracts/lib/spaces/code-in.js';
export type {
  CodeTransferPlace, CodeInOptions, SnapshotRequest, BringRequest, HistoryRequest, HistoryResult,
} from '../../../contracts/lib/spaces/code-in.js';

const minute = 60000;
const listBytes = 67108864;
const baseRef = 'refs/openchamber/base';
const indexRef = 'refs/openchamber/start-index';
const workRef = 'refs/openchamber/start';
const scripts = {
  init: `${IMAGE_ONLY_PATH} if [ -e "$1" ] || [ -L "$1" ]; then exit 3; fi; `
    + 'if [ -n "$3" ]; then git init --quiet --object-format="$2" --initial-branch="$3" "$1"; '
    + 'else git init --quiet --object-format="$2" "$1"; fi && git -C "$1" config receive.shallowUpdate true',
  shallow: `${IMAGE_ONLY_PATH} cd "$1" && git rev-parse --is-shallow-repository`,
  unfold: `${IMAGE_ONLY_PATH} cd "$1" || exit 1; `
    + 'if [ -n "$3" ]; then git config user.name "$3" || exit 1; fi; '
    + 'if [ -n "$4" ]; then git config user.email "$4" || exit 1; fi; '
    + `if [ -n "$2" ]; then git checkout --quiet -B "$2" ${workRef}; else git checkout --quiet --detach ${workRef}; fi || exit 1; `
    + `git reset --quiet --soft ${baseRef} && git read-tree ${indexRef}`,
  side: `${IMAGE_ONLY_PATH} rm -rf "$1" && git init --quiet --bare --object-format="$2" "$1"`,
  unshallow: `${IMAGE_ONLY_PATH} cd "$1" || { rm -rf "$2"; exit 1; }; `
    + `timeout -s KILL "$3" git fetch --quiet --unshallow --no-tags "$2" +${baseRef}:${baseRef}; `
    + 'status=$?; rm -rf "$2"; exit $status',
  discard: `${IMAGE_ONLY_PATH} rm -rf "$1"`,
};
const passes = binding<(stage: 'snapshot' | 'transfer', code: string) => boolean>('isolated.transferPasses');
const printable = binding<(value: string) => string>('isolated.gitIdentity');

const said = (result: CommandResult) => tail(result.stderr) || `exit code ${result.code}`;
const codeOf = <Cause>(error: Cause) => field(error, 'code') ?? null;
const detailsOf = <Cause>(error: Cause) => Object(field(error, 'details') ?? {});
function bringFailure<Cause>(error: Cause, stage: 'snapshot' | 'transfer', step: string): SpaceError<unknown> {
  const known = error instanceof SpaceError;
  if (known && passes(stage, error.code)) return error;
  return new SpaceError('code_transfer_failed', known ? error.message : `Code in failed on the host: ${field(error, 'message')}`,
    { step: known ? step : 'host side', ...detailsOf(error), cause: codeOf(error) });
}
function historyFailure<Cause>(error: Cause, step: string): SpaceError<unknown> {
  const known = error instanceof SpaceError;
  if (known && error.code === 'history_transfer_failed') return error;
  const details = known && error.code === 'code_transfer_failed' ? error.details : { step, ...detailsOf(error), cause: codeOf(error) };
  return new SpaceError('history_transfer_failed', known ? error.message : `The history failed on the host: ${field(error, 'message')}`, details);
}

type HistoryRun = { spacePath: string; base: string; checkout: string; promise: Promise<HistoryResult> };
const histories = new Map<string, HistoryRun>();

export const createCodeIn: typeof Create = ({ git, place, temporaryDirectory = os.tmpdir(), removeDirectory }) => {
  const session = createTransferSession({ git, name: 'code in', temporaryDirectory, removeDirectory });
  const value = async (g: HostGit, cwd: string, ...args: string[]) => line(await g.output(cwd, args));

  async function branchOf(g: HostGit, top: string) {
    const head = await g.run(top, ['symbolic-ref', '--quiet', 'HEAD']);
    const ref = head.code === 0 ? line(head.stdout) : '';
    if (!ref.startsWith('refs/heads/')) return null;
    const name = ref.slice(11);
    const check = await g.run(top, ['check-ref-format', '--branch', name]);
    if (check.code || line(check.stdout) !== name || name.startsWith('-') || EXT_UNCARRIABLE.test(name)) {
      throw new SpaceError('invalid_branch_name', 'The name of the current branch is not one git accepts as a branch name.');
    }
    return name;
  }
  async function identityOf(g: HostGit, top: string, key: string) {
    const result = await g.run(top, ['config', '--get', key]);
    return result.code === 0 ? printable(line(result.stdout)) : '';
  }
  async function captureChanges(g: HostGit, folder: string, top: string, base: string) {
    const index = join(folder, 'index');
    const original = resolve(top, await value(g, top, 'rev-parse', '--git-path', 'index'));
    await copyFile(original, index).catch(error => { if (field(error, 'code') !== 'ENOENT') throw error; });
    const options = { env: { GIT_INDEX_FILE: index }, timeoutMs: 10 * minute };
    const writeTree = async () => line(await g.output(top, ['-c', 'core.splitIndex=false', 'write-tree'], options));
    const commit = async (tree: string, parent: string, message: string) => line(await g.output(top,
      ['commit-tree', '--no-gpg-sign', tree, '-p', parent, '-m', message], { env: SNAPSHOT_IDENTITY }));
    const untracked = await g.output(top, ['ls-files', '--others', '--exclude-standard', '-z'], { maxOutputBytes: listBytes });
    const nested = untracked.split('\0').filter(name => name.endsWith('/')).map(name => `:(exclude,literal)${name.slice(0, -1)}`);
    const stagedTree = await writeTree();
    await g.output(top, ['-c', 'core.splitIndex=false', 'add', '--all', '--pathspec-from-file=-', '--pathspec-file-nul'],
      { ...options, stdin: ['.', ...nested, ''].join('\0') });
    const workTree = await writeTree();
    const staged = await commit(stagedTree, base, 'openchamber: staged snapshot');
    return { staged, start: await commit(workTree, staged, 'openchamber: working tree snapshot') };
  }
  async function snapshot(g: HostGit, folder: string, { repository, spaceId, mode }: SnapshotRequest) {
    requireSpaceId(spaceId);
    if (mode !== 'clean' && mode !== 'uncommitted') {
      throw new SpaceError('invalid_snapshot_mode', 'A snapshot is taken with the uncommitted changes or from the last commit');
    }
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    const head = await g.run(top, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}']);
    if (head.code) throw new SpaceError('repository_has_no_commit', 'The repository has no commit yet. Make a first commit, then create the space.');
    if (await g.output(top, ['ls-files', '--unmerged', '-z'], { maxOutputBytes: listBytes })) {
      throw new SpaceError('repository_has_unmerged_changes', 'The repository is in the middle of a merge or a rebase with unresolved conflicts. Finish or abort it, then create the space.');
    }
    const base = line(head.stdout);
    const prefix = await value(g, repository, 'rev-parse', '--show-prefix');
    const objectFormat = await value(g, top, 'rev-parse', '--show-object-format');
    const ref = startRef(spaceId);
    if ((await g.run(top, ['rev-parse', '--verify', '--quiet', ref])).code === 0) {
      throw new SpaceError('space_ref_exists', `The repository already holds a start snapshot for space ${spaceId}: code already went into that space once. Remove the space, which removes this snapshot too, and create a new one.`);
    }
    const branch = await branchOf(g, top);
    const identity = { name: await identityOf(g, top, 'user.name'), email: await identityOf(g, top, 'user.email') };
    const { staged, start } = mode === 'clean' ? { staged: base, start: base } : await captureChanges(g, folder, top, base);
    const inner = prefix.replace(/\/$/, '');
    if (prefix && line((await g.run(top, ['cat-file', '-t', `${start}:${inner}`])).stdout) !== 'tree') {
      throw new SpaceError('project_folder_does_not_travel', `The project folder ${inner} is empty or ignored by git, so none of it would reach the space. Open the repository folder, or a folder that holds files git keeps, and create the space from there.`);
    }
    await g.output(top, ['update-ref', ref, start, zeroObjectId(objectFormat)]);
    return { repository: top, prefix, objectFormat, base, staged, start, branch, identity, ref };
  }

  const target = () => {
    if (place === null) throw new TypeError('Code transfer needs a place');
    return place;
  };
  const inside = (id: string, script: string, args: string[], timeoutMs = 5 * minute) =>
    target().exec(id, [IMAGE_SH, '-c', script, 'sh', ...args], { timeoutMs });
  const insideFailure = (code: string, step: string, result: CommandResult) => new SpaceError(code,
    `Could not ${step} inside the space: ${said(result)}`, { step, cause: 'inside_command_failed', exitCode: result.code });
  const receiver = (argv: string[], seconds: number, path: string) =>
    buildExtUrl([...argv, IMAGE_TIMEOUT, '-s', 'KILL', String(seconds), IMAGE_GIT, 'receive-pack', path]);

  async function sender(g: HostGit, folder: string, top: string, format: string, shallow?: string) {
    const bare = join(folder, 'sender.git');
    await g.output(folder, ['init', '--quiet', '--bare', '--template=', `--object-format=${format}`, bare]);
    const objects = resolve(top, await value(g, top, 'rev-parse', '--git-path', 'objects'));
    await mkdir(join(bare, 'objects', 'info'), { recursive: true });
    await writeFile(join(bare, 'objects', 'info', 'alternates'), `${objects.replaceAll('\\', '/')}\n`);
    if (shallow) await writeFile(join(bare, 'shallow'), `${shallow}\n`);
    return bare;
  }
  async function push(g: HostGit, bare: string, url: string, refs: string[], timeoutMs: number, step: string) {
    let result;
    try {
      result = await g.run(bare, ['-c', 'protocol.ext.allow=always', '-c', 'push.pushOption=', 'push', '--quiet', '--no-verify',
        '--no-signed', '--no-follow-tags', '--no-recurse-submodules', url, ...refs], { timeoutMs, maxOutputBytes: 1048576, killTree: true });
    } catch (error) {
      throw new SpaceError('code_transfer_failed', `Sending ${step} into the space did not finish: ${field(error, 'message')}`, { step, cause: codeOf(error) });
    }
    if (result.code) throw new SpaceError('code_transfer_failed', `Sending ${step} into the space failed: ${said(result)}`, { step, cause: null });
  }

  async function transferHistory(g: HostGit, folder: string, request: Required<HistoryRequest>): Promise<HistoryResult> {
    const { repository, spaceId, spacePath, base, timeoutMs, innerMarginSeconds } = request;
    const failed = 'history_transfer_failed';
    await session.requireGitVersion(g, folder);
    const top = await session.requireWorkTree(g, repository);
    const format = await value(g, top, 'rev-parse', '--show-object-format');
    if (await value(g, top, 'rev-parse', '--is-shallow-repository') === 'true') return { status: 'host_shallow' };
    if (!objectIdPattern(format).test(base) || (await g.run(top, ['cat-file', '-e', `${base}^{commit}`])).code) {
      throw new SpaceError(failed, 'The base of the history is not a commit of this repository.', { step: 'check the base', cause: 'not_a_commit' });
    }
    const argv = await target().execArgv(spaceId);
    const state = await inside(spaceId, scripts.shallow, [spacePath]);
    const answer = state.code === 0 ? state.stdout.trim() : '';
    if (answer === 'false') return { status: 'already_complete' };
    if (answer !== 'true') throw insideFailure(failed, 'tell whether the repository still needs its history', state);
    const side = spaceHistoryPath(spaceId);
    const seconds = innerSeconds(timeoutMs, innerMarginSeconds);
    try {
      const made = await inside(spaceId, scripts.side, [side, format]);
      if (made.code) throw insideFailure(failed, 'make the side repository for the history', made);
      const url = receiver(argv, seconds, side);
      await push(g, await sender(g, folder, top, format), url, [`${base}:${baseRef}`], timeoutMs, 'the history');
      const joined = await inside(spaceId, scripts.unshallow, [spacePath, side, String(seconds)], timeoutMs + 5 * minute);
      if (joined.code) throw insideFailure(failed, 'take the history into the repository', joined);
    } catch (error) {
      await inside(spaceId, scripts.discard, [side]).catch(() => null);
      throw error;
    }
    return { status: 'sent' };
  }

  return {
    takeSnapshot: request => session.withHostGit('code_in_failed', (g, folder) => snapshot(g, folder, request ?? {})),
    removeSpaceRefs: request => session.withHostGit('code_in_failed', async g => {
      const { repository, spaceId } = request ?? {};
      requireSpaceId(spaceId);
      const top = await session.requireWorkTree(g, repository);
      const refs = (await g.output(top, ['for-each-ref', '--format=%(refname)', spaceRefPrefix(spaceId)])).split('\n').filter(Boolean);
      if (refs.length) await g.output(top, ['update-ref', '--stdin'], { stdin: refs.map(ref => `delete ${ref}\n`).join('') });
      return refs;
    }),
    bringCodeIn: request => session.withHostGit('code_transfer_failed', async (g, folder) => {
      const { repository, spaceId, mode = 'uncommitted', timeoutMs = 10 * minute, innerMarginSeconds = INNER_MARGIN_SECONDS } = request ?? {};
      requireInnerMargin(innerMarginSeconds);
      requireTimeout(timeoutMs);
      const taken = await snapshot(g, folder, { repository, spaceId, mode })
        .catch(error => { throw bringFailure(error, 'snapshot', 'take the snapshot'); });
      const { base, staged, start, branch, objectFormat, identity, prefix, repository: top, ref } = taken;
      const spacePath = spaceProjectPath(spaceId, top);
      try {
        const argv = await target().execArgv(spaceId);
        const made = await inside(spaceId, scripts.init, [spacePath, objectFormat, branch ?? '']);
        if (made.code === 3) throw new SpaceError('space_path_in_use', `The space already holds a project at ${spacePath}. Code goes into a space once: remove this space and create a new one.`);
        if (made.code) throw insideFailure('code_transfer_failed', 'make the repository', made);
        const url = receiver(argv, innerSeconds(timeoutMs, innerMarginSeconds), spacePath);
        const bare = await sender(g, folder, top, objectFormat, base);
        await push(g, bare, url, [`${base}:${baseRef}`], timeoutMs, 'the base commit');
        await push(g, bare, url, [`${staged}:${indexRef}`, `${start}:${workRef}`], timeoutMs, 'the snapshot');
        const unfolded = await inside(spaceId, scripts.unfold, [spacePath, branch ?? '', identity.name, identity.email]);
        if (unfolded.code) throw insideFailure('code_unfold_failed', 'unfold the snapshot', unfolded);
      } catch (error) {
        const failure = bringFailure(error, 'transfer', 'reach the space');
        const removed = await g.run(top, ['update-ref', '-d', ref, start]).then(result => result.code === 0, () => false);
        if (!removed) failure.details = { ...Object(failure.details ?? {}), refNotRemoved: ref };
        throw failure;
      }
      const projectPath = prefix ? `${spacePath}/${prefix.replace(/\/$/, '')}` : spacePath;
      return { spacePath, projectPath, base, staged, start, branch, objectFormat,
        identityCopied: { name: identity.name !== '', email: identity.email !== '' } };
    }),
    sendHistory(request) {
      const { repository, spaceId, base, timeoutMs = 30 * minute, innerMarginSeconds = INNER_MARGIN_SECONDS } = request ?? {};
      let spacePath: string;
      try {
        requireSpaceId(spaceId);
        spacePath = requireSpaceProjectPath(spaceId, request.spacePath);
        requireInnerMargin(innerMarginSeconds);
        requireTimeout(timeoutMs);
        if (!/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/.test(String(base ?? ''))) throw new SpaceError('not_a_commit', 'The base of the history is not a commit id.');
      } catch (error) { return Promise.reject(historyFailure(error, 'check the request')); }
      const checkout = resolve(String(repository ?? ''));
      const active = histories.get(spaceId);
      if (active) {
        if (active.spacePath === spacePath && active.base === base && active.checkout === checkout) return active.promise;
        return Promise.reject(new SpaceError('history_transfer_failed', `A history transfer for space ${spaceId} with other arguments is still running. Wait for it to end, then try again.`, { step: 'check the request', cause: 'history_in_progress' }));
      }
      const options = { repository, spaceId, spacePath, base, timeoutMs, innerMarginSeconds };
      const promise = session.withHostGit('history_transfer_failed', (g, folder) => transferHistory(g, folder, options))
        .catch(error => { throw historyFailure(error, 'send the history'); })
        .finally(() => { if (histories.get(spaceId)?.promise === promise) histories.delete(spaceId); });
      histories.set(spaceId, { spacePath, base, checkout, promise });
      return promise;
    },
  };
};
