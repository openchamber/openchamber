import fsp from 'node:fs/promises';
import path from 'node:path';
import { z } from 'zod';

import { directoryReachability } from '../directory-reachability/index.js';
import { spawnGit } from '../git-process/index.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from './git-launch.js';
import type { GitCommandOptions, GitCommandResult } from './service-contracts.js';
import type { createWorktreeSnapshots, WorktreeState } from './worktree-snapshot.js';

type RunGit = (cwd: string, args: string[], options?: GitCommandOptions) => Promise<GitCommandResult>;

interface Dependencies {
  runGit: RunGit;
  getGitBinary: () => string;
  gitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
  snapshots: Pick<ReturnType<typeof createWorktreeSnapshots>, 'readState' | 'commit' | 'stageAgainWhatNeitherIndexNorFilesHold'>;
  commitEnv: (directory: string) => Promise<NodeJS.ProcessEnv>;
  canonicalPath: (input: string) => Promise<string>;
}

const submoduleRecordSchema = z.object({
  path: z.string().min(1),
  head: z.string().min(1),
  branch: z.string(),
  snapshot: z.string().min(1),
  branches: z.array(z.object({ name: z.string().min(1), commit: z.string().min(1), remote: z.string(), merge: z.string() })),
  tags: z.array(z.object({ name: z.string().min(1), object: z.string().min(1) })),
  stash: z.array(z.object({ commit: z.string().min(1), message: z.string() })),
  remotes: z.array(z.object({ name: z.string().min(1), url: z.string() })),
});

export const submoduleRecordsSchema = z.array(submoduleRecordSchema);
export type SubmoduleRecord = z.infer<typeof submoduleRecordSchema>;

const QUIET_CONFIG = [
  '-c', `core.hooksPath=${process.platform === 'win32' ? 'NUL' : '/dev/null'}`,
  '-c', 'submodule.recurse=false',
  '-c', 'fetch.recurseSubmodules=false',
  '-c', 'protocol.file.allow=always',
];
const SAVE_REF_PREFIX = 'refs/openchamber/archive-save/';
const RESTORE_REF_PREFIX = 'refs/openchamber/archive-restore/';
const GITLINK_MODE = Buffer.from('160000 ');
const MAX_TREE_RECORD_BYTES = 1024 * 1024;
const MAX_TREE_ERROR_BYTES = 4096;

class SubmoduleWorkError extends Error {
  readonly code = 'WORKTREE_ARCHIVE_SUBMODULE';

  constructor(submodulePath: string, reason: string) {
    super(`Couldn't save the work in ${submodulePath}: ${reason}. Nothing was archived.`);
  }
}


const lines = (text: string) => String(text || '').split('\n').map((line) => line.trim()).filter(Boolean);

export const createSubmoduleArchive = ({ runGit, getGitBinary, gitEnv, snapshots, commitEnv, canonicalPath }: Dependencies) => {
  const { readState: readStateTree, commit: commitState, stageAgainWhatNeitherIndexNorFilesHold: stageAgain } = snapshots;
  const git = async (cwd: string, args: string[], options?: GitCommandOptions) => {
    const result = await runGit(cwd, [...QUIET_CONFIG, ...args], options);
    if (!result.success) throw new Error(result.message || `git ${args[0]} failed`);
    return result.stdout;
  };
  const probe = async (cwd: string, args: string[]) => {
    const result = await runGit(cwd, args);
    return result.success ? result.stdout.trim() : '';
  };

  const ownsRepository = async (directory: string) => {
    const entry = await fsp.lstat(path.join(directory, '.git')).catch((error) => {
      if (error?.code === 'ENOENT') return null;
      throw error;
    });
    if (!entry) return false;
    const top = (await git(directory, ['rev-parse', '--show-toplevel'])).replace(process.platform === 'win32' ? /\r?\n$/ : /\n$/, '');
    if (!top.trim()) throw new Error('git rev-parse did not report the submodule checkout root');
    return await canonicalPath(top) === await canonicalPath(directory);
  };

  const gitlinkPaths = async (directory: string, tree: string) => {
    await directoryReachability.assertReachable(directory);
    const child = spawnGit(getGitBinary(), gitArgsIn(directory, [...QUIET_CONFIG, 'ls-tree', '-r', '-z', tree]), {
      cwd: GIT_LAUNCH_DIRECTORY,
      env: await gitEnv(directory),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return new Promise<string[]>((resolve, reject) => {
      const paths: string[] = [];
      const stderr = Buffer.alloc(MAX_TREE_ERROR_BYTES);
      const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
      let stderrLength = 0;
      let remainder: Buffer = Buffer.alloc(0);
      let readError: Error | undefined;
      const stop = (error: Error) => {
        if (readError) return;
        readError = error;
        child.kill('SIGKILL');
      };
      child.on('error', reject);
      child.stdout?.on('error', stop);
      child.stderr?.on('error', stop);
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderrLength < stderr.length) stderrLength += chunk.copy(stderr, stderrLength);
      });
      child.stdout?.on('data', (chunk: Buffer) => {
        if (readError) return;
        const input = remainder.length ? Buffer.concat([remainder, chunk]) : chunk;
        let start = 0;
        try {
          for (let end; (end = input.indexOf(0, start)) !== -1; start = end + 1) {
            if (end - start > MAX_TREE_RECORD_BYTES) throw new Error('git ls-tree produced an oversized record');
            if (!input.subarray(start, Math.min(end, start + GITLINK_MODE.length)).equals(GITLINK_MODE)) continue;
            const tab = input.indexOf('\t', start + GITLINK_MODE.length);
            if (tab === -1 || tab >= end - 1) throw new Error('git ls-tree produced an invalid gitlink record');
            try {
              paths.push(decoder.decode(input.subarray(tab + 1, end)));
            } catch {
              throw new Error('git ls-tree listed a submodule path that is not valid UTF-8');
            }
          }
          remainder = input.subarray(start);
          if (remainder.length > MAX_TREE_RECORD_BYTES) throw new Error('git ls-tree produced an oversized record');
        } catch (error) {
          stop(error instanceof Error ? error : new Error(String(error)));
        }
      });
      child.once('close', (code: number | null, signal: string | null) => {
        if (readError) return reject(readError);
        if (code !== 0 || signal) {
          const diagnostic = stderr.toString('utf8', 0, stderrLength).trim();
          return reject(new Error(diagnostic || `git ls-tree failed (${signal ?? code ?? 'unknown status'})`));
        }
        if (!child.stdout || remainder.length) return reject(new Error('git ls-tree produced an incomplete listing'));
        resolve(paths);
      });
    });
  };

  const deleteRefs = async (directory: string, prefix: string) => {
    const refs = lines(await probe(directory, ['for-each-ref', '--format=%(refname)', prefix]));
    if (refs.length > 0) await git(directory, ['update-ref', '--stdin'], { input: refs.map((ref) => `delete ${ref}\n`).join('') });
  };

  const describe = async (directory: string, recordPath: string, state: WorktreeState): Promise<SubmoduleRecord> => {
    const snapshot = await commitState(directory, state, 'OpenChamber submodule archive');
    const branches = lines(await git(directory, [
      'for-each-ref', '--format=%(refname:short)%00%(objectname)%00%(upstream:remotename)%00%(upstream:remoteref)', 'refs/heads/',
    ])).map((line) => {
      const [name = '', commit = '', remote = '', merge = ''] = line.split('\0');
      return { name, commit, remote, merge };
    });
    const tags = lines(await git(directory, ['for-each-ref', '--format=%(refname:lstrip=2)%00%(objectname)', 'refs/tags/'])).map((line) => {
      const [name = '', object = ''] = line.split('\0');
      return { name, object };
    });
    const stash = await probe(directory, ['rev-parse', '--verify', '--quiet', 'refs/stash'])
      ? lines(await git(directory, ['log', '-g', '--format=%H%x00%gs', 'refs/stash'])).map((line) => {
        const [commit = '', message = ''] = line.split('\0');
        return { commit, message };
      })
      : [];
    const remotes = lines(await probe(directory, ['config', '--get-regexp', '^remote\\..*\\.url$'])).map((line) => {
      const space = line.indexOf(' ');
      return { name: line.slice('remote.'.length, space).replace(/\.url$/, ''), url: line.slice(space + 1) };
    });
    return {
      path: recordPath,
      head: state.head,
      branch: await probe(directory, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
      snapshot,
      branches,
      tags,
      stash,
      remotes,
    };
  };

  const recordTips = (record: SubmoduleRecord) => [
    record.snapshot,
    record.head,
    ...record.branches.map((branch) => branch.commit),
    ...record.tags.map((tag) => tag.object),
    ...record.stash.map((entry) => entry.commit),
  ];

  const assertNothingElseUnpushed = async (directory: string, tips: string[]) => {
    const refs = lines(await git(directory, ['for-each-ref', '--format=%(refname)']))
      .filter((ref) => ref !== 'refs/stash' && !/^refs\/(heads|tags|remotes)\//.test(ref));
    for (const ref of refs) {
      const unkept = await git(directory, ['rev-list', '-n1', ref, '--not', '--remotes', '--stdin'], { input: tips.map((tip) => `^${tip}\n`).join('') });
      if (unkept.trim()) {
        throw new Error(`${ref} holds commits that no remote has`);
      }
    }
  };

  const collect = async (directory: string, tree: string, prefix: string): Promise<SubmoduleRecord[]> => {
    const records: SubmoduleRecord[] = [];
    for (const gitlink of await gitlinkPaths(directory, tree)) {
      const childDirectory = path.join(directory, gitlink);
      const recordPath = prefix ? `${prefix}/${gitlink}` : gitlink;
      try {
        if (!await ownsRepository(childDirectory)) continue;
        const state = await readStateTree(childDirectory);
        const nested = await collect(childDirectory, state.tree, recordPath);
        const dirty = Boolean(state.staged) || (await git(childDirectory, ['rev-parse', `${state.head}^{tree}`])).trim() !== state.tree;
        const local = Boolean((await git(childDirectory, ['rev-list', '-n1', '--all', '--not', '--remotes'])).trim());
        const recorded = await probe(directory, ['rev-parse', '--verify', '--quiet', `HEAD:${gitlink}`]);
        if (!dirty && !local && nested.length === 0 && recorded === state.head) continue;
        const record = await describe(childDirectory, recordPath, state);
        await assertNothingElseUnpushed(childDirectory, recordTips(record));
        records.push(record, ...nested);
      } catch (error) {
        if (error instanceof SubmoduleWorkError) throw error;
        throw new SubmoduleWorkError(recordPath, error instanceof Error ? error.message : String(error));
      }
    }
    return records;
  };

  const copyIntoStore = async (worktreeDirectory: string, store: string, records: SubmoduleRecord[]) => {
    await git(path.dirname(store), ['init', '--bare', '--quiet', '--template=', store]);
    for (const [index, record] of records.entries()) {
      const directory = path.join(worktreeDirectory, record.path);
      try {
        await git(directory, ['update-ref', '--stdin'], {
          input: recordTips(record).map((commit, tip) => `update ${SAVE_REF_PREFIX}${tip} ${commit}\n`).join(''),
        });
        await git(store, ['fetch', '--quiet', '--no-tags', '--', directory, `+${SAVE_REF_PREFIX}*:refs/modules/${index}/*`]);
      } catch (error) {
        throw new SubmoduleWorkError(record.path, error instanceof Error ? error.message : String(error));
      } finally {
        await deleteRefs(directory, SAVE_REF_PREFIX).catch(() => undefined);
      }
    }
  };

  const storeFor = async (primaryWorktree: string, id: string) => {
    const common = await git(primaryWorktree, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    return path.join(common.trim(), 'openchamber', 'archive', id);
  };

  const discardStore = (store: string) => fsp.rm(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
    .catch((error: Error) => console.warn(`Could not delete the worktree archive copy ${store}:`, error));

  const discard = async (primaryWorktree: string, id: string) => discardStore(await storeFor(primaryWorktree, id));

  const archive = async <Written>(
    primaryWorktree: string,
    id: string,
    worktreeDirectory: string,
    write: (state: WorktreeState, submodules: SubmoduleRecord[]) => Promise<Written>,
  ) => {
    const store = await storeFor(primaryWorktree, id);
    if (await fsp.lstat(store).then(() => true, () => false)) throw new Error('This archive id is already used');
    const state = await readStateTree(worktreeDirectory);
    const records = await collect(worktreeDirectory, state.tree, '');
    try {
      if (records.length > 0) {
        await fsp.mkdir(path.dirname(store), { recursive: true });
        await copyIntoStore(worktreeDirectory, store, records);
      }
      return await write(state, records);
    } catch (error) {
      await discardStore(store);
      throw error;
    }
  };

  const placeRef = async (directory: string, prefix: string, name: string, target: string, headStandsOnIt = false) => {
    const existing = await probe(directory, ['rev-parse', '--verify', '--quiet', `${prefix}${name}`]);
    const isAncestor = async (ancestor: string, of: string) => (await runGit(directory, ['merge-base', '--is-ancestor', ancestor, of])).success;
    if (!existing) {
      await git(directory, ['update-ref', `${prefix}${name}`, target, '']);
      return { name, created: true };
    }
    if (existing === target) return { name, created: false };
    if (prefix === 'refs/heads/' && !headStandsOnIt && await isAncestor(target, existing)) return { name, created: false };
    if (prefix === 'refs/heads/' && await isAncestor(existing, target)) {
      await git(directory, ['update-ref', `${prefix}${name}`, target, existing]);
      return { name, created: false };
    }
    const archived = `${name}-archived-${target.slice(0, 8)}`;
    await git(directory, ['update-ref', `${prefix}${archived}`, target]);
    return { name: archived, created: false };
  };

  const restoreRefs = async (directory: string, record: SubmoduleRecord) => {
    let checkout = '';
    for (const branch of record.branches) {
      const placed = await placeRef(directory, 'refs/heads/', branch.name, branch.commit, branch.name === record.branch);
      if (placed.created && branch.remote && branch.merge) {
        await git(directory, ['config', `branch.${placed.name}.remote`, branch.remote]);
        await git(directory, ['config', `branch.${placed.name}.merge`, branch.merge]);
      }
      if (branch.name === record.branch) checkout = placed.name;
    }
    for (const tag of record.tags) await placeRef(directory, 'refs/tags/', tag.name, tag.object);
    return checkout;
  };

  const restoreOne = async (worktreeDirectory: string, store: string, index: number, record: SubmoduleRecord) => {
    const directory = path.join(worktreeDirectory, record.path);
    if (!await ownsRepository(directory)) {
      await fsp.mkdir(directory, { recursive: true });
      await git(directory, ['init', '--quiet']);
      for (const remote of record.remotes) await git(directory, ['remote', 'add', remote.name, remote.url]);
    }
    try {
      await git(directory, ['fetch', '--quiet', '--no-tags', '--', store, `+refs/modules/${index}/*:${RESTORE_REF_PREFIX}*`]);
      await git(directory, ['checkout', '--quiet', '--detach', record.head]);
      const branch = await restoreRefs(directory, record);
      if (branch) await git(directory, ['checkout', '--quiet', branch]);
      const [snapshotTree, headTree, , stagedParent] = (await git(directory, ['rev-parse', `${record.snapshot}^{tree}`, `${record.head}^{tree}`, `${record.snapshot}^@`])).trim().split('\n');
      if (stagedParent) {
        await git(directory, ['-c', 'apply.whitespace=nowarn', 'stash', 'apply', '--quiet', '--index', record.snapshot]);
        await stageAgain(directory, record.head, stagedParent);
      } else if (snapshotTree !== headTree) {
        await git(directory, ['cherry-pick', '--no-commit', record.snapshot], { env: await commitEnv(directory) });
        await git(directory, ['reset', '--quiet']);
      }
      for (const entry of [...record.stash].reverse()) {
        await git(directory, ['stash', 'store', '--quiet', '-m', entry.message, entry.commit]);
      }
    } finally {
      await deleteRefs(directory, RESTORE_REF_PREFIX).catch(() => undefined);
    }
  };

  const restore = async (worktreeDirectory: string, primaryWorktree: string, id: string, readRecords: () => Promise<SubmoduleRecord[]>) => {
    try {
      const records = await readRecords();
      const store = await storeFor(primaryWorktree, id);
      const stored = await fsp.stat(store).then((stats) => stats.isDirectory(), () => false);
      for (const [index, record] of records.entries()) {
        try {
          if (!stored) throw new Error('its saved copy is missing');
          await restoreOne(worktreeDirectory, store, index, record);
        } catch (error) {
          throw new Error(`The work in ${record.path} could not be restored (${error instanceof Error ? error.message : String(error)})`);
        }
      }
    } catch (error) {
      throw Object.assign(new Error(`${error instanceof Error ? error.message : String(error)}. The archive is kept.`), { code: 'WORKTREE_ARCHIVE_NOT_APPLIED' });
    }
  };

  return { archive, restore, discard };
};
