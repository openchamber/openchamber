import { lstat, mkdir, rm, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { binding } from '../../native.js';
import { directoryReachability } from '../directory-reachability/index.js';
import { spawnGit } from '../git-process/index.js';
import { gitArgsIn, GIT_LAUNCH_DIRECTORY } from './git-launch.js';
import type { GitCommandOptions } from './service-contracts.js';
import type { WorktreeState } from './worktree-snapshot.js';
import type { SubmoduleRecord as Record } from '../../../contracts/lib/git/worktree-archive-submodules.js';
export type { SubmoduleRecord } from '../../../contracts/lib/git/worktree-archive-submodules.js';
export { submoduleRecordsSchema } from '../../git-archive-schema.js';

type Factory = typeof import('../../../contracts/lib/git/worktree-archive-submodules.js').createSubmoduleArchive;
const parse = binding<(branches: string, tags: string, stash: string, remotes: string) =>
  Pick<Record, 'branches' | 'tags' | 'stash' | 'remotes'>>('git.archiveRefs');
const tips = binding<(record: Record) => string[]>('git.archiveTips');
const links = binding<(bytes: Buffer, decoder: TextDecoder, paths: string[]) => Buffer>('git.archiveLinks');
const quiet = [`core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`, 'submodule.recurse=false',
  'fetch.recurseSubmodules=false', 'protocol.file.allow=always'].flatMap(setting => ['-c', setting]);
const saving = 'refs/openchamber/archive-save/';
const restoring = 'refs/openchamber/archive-restore/';
const message = <E>(error: E) => error instanceof Error ? error.message : String(error);
class SubmoduleWorkError extends Error {
  readonly code = 'WORKTREE_ARCHIVE_SUBMODULE';
  constructor(path: string, reason: string) {
    super(`Couldn't save the work in ${path}: ${reason}. Nothing was archived.`);
  }
}
export const createSubmoduleArchive: Factory = ({ runGit, getGitBinary, gitEnv, snapshots, commitEnv, canonicalPath }) => {
  async function git(cwd: string, args: string[], options?: GitCommandOptions) {
    const result = await runGit(cwd, [...quiet, ...args], options);
    if (!result.success) throw new Error(result.message || `git ${args[0]} failed`);
    return result.stdout;
  }
  async function probe(cwd: string, ...args: string[]) {
    const result = await runGit(cwd, args);
    return result.success ? result.stdout.trim() : '';
  }
  const revision = (cwd: string, ref: string) => probe(cwd, 'rev-parse', '--verify', '--quiet', ref);
  async function owns(cwd: string) {
    const marker = await lstat(join(cwd, '.git')).catch(error => {
      if (error?.code !== 'ENOENT') throw error;
      return null;
    });
    if (!marker) return false;
    const top = (await git(cwd, ['rev-parse', '--show-toplevel'])).replace(process.platform === 'win32' ? /\r?\n$/ : /\n$/, '');
    if (!top.trim()) throw new Error('git rev-parse did not report the submodule checkout root');
    return await canonicalPath(top) === await canonicalPath(cwd);
  }
  async function paths(cwd: string, tree: string) {
    await directoryReachability.assertReachable(cwd);
    const child = spawnGit(getGitBinary(), gitArgsIn(cwd, [...quiet, 'ls-tree', '-r', '-z', tree]), {
      cwd: GIT_LAUNCH_DIRECTORY, env: await gitEnv(cwd), stdio: ['ignore', 'pipe', 'pipe'],
    });
    return new Promise<string[]>((done, reject) => {
      const result: string[] = [];
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let tail: Buffer = Buffer.alloc(0);
      let diagnostic: Buffer = Buffer.alloc(0);
      let failure: Error | undefined;
      const stop = (error: Error) => {
        if (failure) return;
        failure = error;
        child.kill('SIGKILL');
      };
      child.once('error', reject);
      child.stderr?.on('error', stop).on('data', (data: Buffer) => {
        if (diagnostic.length < 4096) diagnostic = Buffer.concat([diagnostic, data.subarray(0, 4096 - diagnostic.length)]);
      });
      child.stdout?.on('error', stop).on('data', (data: Buffer) => {
        if (failure) return;
        try { tail = links(tail.length ? Buffer.concat([tail, data]) : data, decoder, result); }
        catch (error) { stop(error instanceof Error ? error : new Error(String(error))); }
      });
      child.once('close', (code, signal) => {
        if (failure) reject(failure);
        else if (code !== 0 || signal) reject(new Error(diagnostic.toString().trim() || `git ls-tree failed (${signal ?? code ?? 'unknown status'})`));
        else if (!child.stdout || tail.length) reject(new Error('git ls-tree produced an incomplete listing'));
        else done(result);
      });
    });
  }
  async function clear(cwd: string, prefix: string) {
    const refs = await probe(cwd, 'for-each-ref', '--format=%(refname)', prefix);
    if (refs) await git(cwd, ['update-ref', '--stdin'], { input: refs.split('\n').map(ref => `delete ${ref.trim()}\n`).join('') });
  }
  async function describe(cwd: string, path: string, state: WorktreeState) {
    const snapshot = await snapshots.commit(cwd, state, 'OpenChamber submodule archive');
    const refs = parse(
      await git(cwd, ['for-each-ref', '--format=%(refname:short)%00%(objectname)%00%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads/']),
      await git(cwd, ['for-each-ref', '--format=%(refname:lstrip=2)%00%(objectname)', 'refs/tags/']),
      await revision(cwd, 'refs/stash') ? await git(cwd, ['log', '-g', '--format=%H%x00%gs', 'refs/stash']) : '',
      await probe(cwd, 'config', '--get-regexp', '^remote\\..*\\.url$'),
    );
    const record = { path, head: state.head, branch: await probe(cwd, 'symbolic-ref', '--quiet', '--short', 'HEAD'), snapshot, ...refs };
    const input = tips(record).map(oid => `^${oid}\n`).join('');
    for (const ref of (await git(cwd, ['for-each-ref', '--format=%(refname)'])).split('\n').map(line => line.trim())) {
      if (!ref || ref === 'refs/stash' || /^refs\/(heads|tags|remotes)\//.test(ref)) continue;
      if ((await git(cwd, ['rev-list', '-n1', ref, '--not', '--remotes', '--stdin'], { input })).trim()) {
        throw new Error(`${ref} holds commits that no remote has`);
      }
    }
    return record;
  }
  async function collect(cwd: string, tree: string, prefix = ''): Promise<Record[]> {
    const result: Record[] = [];
    for (const link of await paths(cwd, tree)) {
      const path = prefix ? `${prefix}/${link}` : link;
      const child = join(cwd, link);
      try {
        if (!await owns(child)) continue;
        const state = await snapshots.readState(child);
        const nested = await collect(child, state.tree, path);
        const dirty = state.staged || (await git(child, ['rev-parse', `${state.head}^{tree}`])).trim() !== state.tree;
        const local = (await git(child, ['rev-list', '-n1', '--all', '--not', '--remotes'])).trim();
        if (!dirty && !local && !nested.length && await revision(cwd, `HEAD:${link}`) === state.head) continue;
        result.push(await describe(child, path, state), ...nested);
      } catch (error) {
        if (error instanceof SubmoduleWorkError) throw error;
        throw new SubmoduleWorkError(path, message(error));
      }
    }
    return result;
  }
  async function copy(cwd: string, store: string, records: Record[]) {
    await mkdir(dirname(store), { recursive: true });
    await git(dirname(store), ['init', '--bare', '--quiet', '--template=', store]);
    for (const [index, record] of records.entries()) {
      const dir = join(cwd, record.path);
      try {
        const input = tips(record).map((oid, i) => `update ${saving}${i} ${oid}\n`).join('');
        await git(dir, ['update-ref', '--stdin'], { input });
        await git(store, ['fetch', '--quiet', '--no-tags', '--', dir, `+${saving}*:refs/modules/${index}/*`]);
      } catch (error) { throw new SubmoduleWorkError(record.path, message(error)); }
      finally { await clear(dir, saving).catch(() => undefined); }
    }
  }
  async function place(dir: string, prefix: string, name: string, oid: string, active = false) {
    const ref = prefix + name;
    const current = await revision(dir, ref);
    if (!current) {
      await git(dir, ['update-ref', ref, oid, '']);
      return { name, created: true };
    }
    if (current === oid) return { name, created: false };
    if (prefix === 'refs/heads/') {
      const ancestor = async (a: string, b: string) => (await runGit(dir, ['merge-base', '--is-ancestor', a, b])).success;
      if (!active && await ancestor(oid, current)) return { name, created: false };
      if (await ancestor(current, oid)) {
        await git(dir, ['update-ref', ref, oid, current]);
        return { name, created: false };
      }
    }
    const archived = `${name}-archived-${oid.slice(0, 8)}`;
    await git(dir, ['update-ref', prefix + archived, oid]);
    return { name: archived, created: false };
  }
  async function restore(dir: string, store: string, index: number, record: Record) {
    if (!await owns(dir)) {
      await mkdir(dir, { recursive: true });
      await git(dir, ['init', '--quiet']);
      for (const remote of record.remotes) await git(dir, ['remote', 'add', remote.name, remote.url]);
    }
    try {
      await git(dir, ['fetch', '--quiet', '--no-tags', '--', store, `+refs/modules/${index}/*:${restoring}*`]);
      await git(dir, ['checkout', '--quiet', '--detach', record.head]);
      let checkout = '';
      for (const item of record.branches) {
        const active = item.name === record.branch;
        const placed = await place(dir, 'refs/heads/', item.name, item.commit, active);
        if (placed.created && item.remote && item.merge) {
          await git(dir, ['config', `branch.${placed.name}.remote`, item.remote]);
          await git(dir, ['config', `branch.${placed.name}.merge`, item.merge]);
        }
        if (active) checkout = placed.name;
      }
      for (const tag of record.tags) await place(dir, 'refs/tags/', tag.name, tag.object);
      if (checkout) await git(dir, ['checkout', '--quiet', checkout]);
      const raw = await git(dir, ['rev-parse', `${record.snapshot}^{tree}`, `${record.head}^{tree}`, `${record.snapshot}^@`]);
      const [tree, head, , staged] = raw.trim().split('\n');
      if (staged) {
        await git(dir, ['-c', 'apply.whitespace=nowarn', 'stash', 'apply', '--quiet', '--index', record.snapshot]);
        await snapshots.stageAgainWhatNeitherIndexNorFilesHold(dir, record.head, staged);
      } else if (tree !== head) {
        await git(dir, ['cherry-pick', '--no-commit', record.snapshot], { env: await commitEnv(dir) });
        await git(dir, ['reset', '--quiet']);
      }
      for (const entry of [...record.stash].reverse()) await git(dir, ['stash', 'store', '--quiet', '-m', entry.message, entry.commit]);
    } finally { await clear(dir, restoring).catch(() => undefined); }
  }
  async function location(root: string, id: string) {
    const common = await git(root, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    return join(common.trim(), 'openchamber', 'archive', id);
  }
  const discard = (store: string) => rm(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    .catch(error => console.warn(`Could not delete the worktree archive copy ${store}:`, error));
  return {
    discard: async (root, id) => discard(await location(root, id)),
    async archive(root, id, cwd, write) {
      const store = await location(root, id);
      if (await lstat(store).catch(() => null)) throw new Error('This archive id is already used');
      const state = await snapshots.readState(cwd);
      const records = await collect(cwd, state.tree);
      try {
        if (records.length) await copy(cwd, store, records);
        return await write(state, records);
      } catch (error) { await discard(store); throw error; }
    },
    async restore(cwd, root, id, read) {
      try {
        const records = await read();
        const store = await location(root, id);
        const stored = await stat(store).then(info => info.isDirectory(), () => false);
        for (const [index, record] of records.entries()) {
          try {
            if (!stored) throw new Error('its saved copy is missing');
            await restore(join(cwd, record.path), store, index, record);
          } catch (error) { throw new Error(`The work in ${record.path} could not be restored (${message(error)})`); }
        }
      } catch (error) { throw Object.assign(new Error(`${message(error)}. The archive is kept.`), { code: 'WORKTREE_ARCHIVE_NOT_APPLIED' }); }
    },
  };
};
