import { spawn } from 'node:child_process';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { SimpleGit, FileStatusResult } from 'simple-git';
import { binding } from './native.js';
import { branchBase } from './git-branch.js';
import { spawnGit } from './lib/git-process/index.js';
import { directoryReachability } from './lib/directory-reachability/index.js';
import { GIT_LAUNCH_DIRECTORY, gitArgsIn } from './lib/git/git-launch.js';
import { readPorcelainStatus, readStatusLayoutSeparately, type StatusLayout } from './lib/git/status-layout.js';
import type { GitCommandResult } from './lib/git/service-contracts.js';

type Status = Awaited<ReturnType<typeof import('../contracts/lib/git/service.js').getStatus>>;
type Summary = Awaited<ReturnType<typeof readPorcelainStatus>>;
type Diff = NonNullable<Status['diffStats']>;
type Counts = Pick<Status, 'ahead' | 'behind' | 'aheadBase' | 'upstreamComparison'>;
type Run = (args: string[]) => Promise<GitCommandResult>;
const numstat = binding<(raw: string) => Diff['working']>('git.numstat');
const target = binding<(file: FileStatusResult, stats: Diff) => Diff['working'] | null>('git.newStatsPath');
const count = binding<(table: Diff['working'], path: string, data: Buffer) => void>('git.newStats');
const result = binding<(status: Summary, layout: StatusLayout, counts: Counts, stats: Diff | undefined,
  merge: string, message: string, branch: string, onto: string) => Status>('git.statusResult');
const remotes = new Map<string, { at: number; exists: boolean }>();

async function children(root: string, directory: string, binary: string, environment: () => Promise<NodeJS.ProcessEnv>) {
  const env = await environment();
  await directoryReachability.assertReachable(root);
  const args = ['ls-files', '--others', '--exclude-standard', '-z', '--', directory];
  return new Promise<string[] | null>((done, reject) => {
    const child = spawnGit(binary, gitArgsIn(root, args), { cwd: GIT_LAUNCH_DIRECTORY, env, stdio: ['ignore', 'pipe', 'ignore'] });
    const entries: string[] = [];
    let tail = '';
    function stop() {
      if (!child.pid) return;
      if (process.platform === 'win32') {
        try {
          spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
          return;
        } catch { void 0; }
      }
      child.kill('SIGKILL');
    }
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`git ls-files produced no output for 60000ms in ${directory}`));
    }, 60_000);
    child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
      if (entries.length > 1000) return;
      timer.refresh();
      const parts = (tail + chunk).split('\0');
      tail = parts.pop() ?? '';
      for (const path of parts) {
        if (path) entries.push(path);
        if (entries.length > 1000) {
          clearTimeout(timer);
          stop();
          done(null);
          break;
        }
      }
    });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => {
      clearTimeout(timer);
      if (tail) entries.push(tail);
      if (code !== 0) reject(new Error(`git ls-files exited with code ${code} for ${directory}`));
      else done(entries.includes(directory) ? null : entries);
    });
  });
}

async function diff(git: SimpleGit, root: string, files: FileStatusResult[]) {
  const [staged, working] = await Promise.all([
    git.raw(['diff', '--cached', '--numstat', '-z']).catch(() => ''),
    git.raw(['diff-files', '-M', '--numstat', '-z']).catch(() => ''),
  ]);
  const stats = { staged: numstat(staged), working: numstat(working) };
  let remaining = 200;
  for (const file of files) {
    const table = target(file, stats);
    if (!table) continue;
    const path = join(root, file.path);
    try {
      const info = await stat(path);
      if (info.isFile() && info.size <= 1024 * 1024) {
        count(table, file.path, await readFile(path));
        if (!--remaining) break;
      }
    } catch (error) {
      if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
        console.warn('Failed to estimate diff stats for new file', file.path, error);
      }
    }
  }
  return stats;
}

async function comparison(git: SimpleGit, directory: string, status: Summary, run: Run, skipBase: boolean) {
  const { current, tracking, ahead, behind } = status;
  const counts: Counts = { ahead, behind, aheadBase: null, upstreamComparison: undefined };
  const read = (...args: string[]) => git.raw(args).then(text => text.trim()).catch(() => '');
  const gone = tracking && !ahead && !behind && !await read('rev-parse', '--verify', '--quiet', '@{upstream}^{commit}');
  if (current && !skipBase && (!tracking || gone)) {
    const base = await branchBase(git, current, run).catch(() => null);
    const refs = base ? [base, ...(await read('remote')).split(/\r?\n/).filter(Boolean).map(remote => `${remote}/${base}`)] : [];
    const origin = await read('symbolic-ref', '-q', 'refs/remotes/origin/HEAD');
    if (origin) refs.push(origin.replace(/^refs\/remotes\//, ''));
    let found = null;
    for (const ref of [...refs, 'origin/main', 'origin/master', 'main', 'master']) {
      if (ref !== current && await read('rev-parse', '--verify', ref)) { found = ref; break; }
    }
    if (found || gone) {
      const args = ['rev-list', '--count', '--ignore-missing', 'HEAD', '--not', ...found ? [found] : [], '--remotes', '--'];
      const value = parseInt(gone ? await git.raw(args) : await read(...args), 10);
      if (Number.isFinite(value)) Object.assign(counts, { ahead: value, behind: 0, aheadBase: found });
    }
  }
  if (current && !tracking?.startsWith('upstream/')) {
    const key = resolve(directory);
    let cached = remotes.get(key);
    if (!cached || Date.now() - cached.at >= 30_000) {
      cached = { exists: !!await read('remote', 'get-url', '--', 'upstream'), at: Date.now() };
      remotes.set(key, cached);
    }
    if (cached.exists) {
      counts.upstreamComparison = null;
      const ref = `refs/remotes/upstream/${current}`;
      if (await read('rev-parse', '--verify', ref)) {
        const text = await read('rev-list', '--left-right', '--count', `HEAD...${ref}`);
        const [left, right] = text.split(/\s+/).map(item => parseInt(item, 10));
        if (left !== undefined && right !== undefined && Number.isFinite(left) && Number.isFinite(right)) {
          counts.upstreamComparison = { remote: 'upstream', branch: current, ahead: left, behind: right };
        }
      }
    }
  }
  return counts;
}

export async function readStatus(directory: string, root: string, git: SimpleGit, light: boolean, probe: StatusLayout | null,
  run: Run, binary: string, environment: () => Promise<NodeJS.ProcessEnv>): Promise<Status> {
  const [status, layout] = await Promise.all([
    readPorcelainStatus(git, ['-unormal']),
    probe ?? readStatusLayoutSeparately(root, git, () => run(['rev-parse', '--verify', '--quiet', 'HEAD'])),
  ]);
  const files = [];
  for (const file of status.files) {
    const paths = file.index === '?' && file.working_dir === '?' && file.path.endsWith('/')
      ? await children(root, file.path, binary, environment).catch(error => {
        console.warn(`[GitService] Could not expand untracked directory ${file.path}:`, error?.message || error);
        return null;
      }) : null;
    if (paths) for (const path of paths) files.push({ ...file, path });
    else files.push(file);
  }
  status.files = files;
  const stats = light ? undefined : await diff(git, root, files);
  const counts = light ? { ahead: status.ahead, behind: status.behind, aheadBase: null, upstreamComparison: undefined }
    : await comparison(git, directory, status, run, layout.unborn);
  const [head, msg, merge, apply] = layout.gitPaths;
  const exists = (file?: string) => file && stat(file).then(() => true, () => false);
  const read = (file?: string) => file ? readFile(file, 'utf8').catch(() => '') : '';
  const sha = await exists(head) ? (await git.raw(['rev-parse', 'MERGE_HEAD']).catch(() => '')).trim() : '';
  const dir = await exists(merge) ? merge : await exists(apply) ? apply : undefined;
  return result(status, layout, counts, stats, sha, sha ? await read(msg) : '',
    dir ? await read(join(dir, 'head-name')) : '', dir ? await read(join(dir, 'onto')) : '');
}
