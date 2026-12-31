import { constants, lstat, open, realpath } from 'node:fs/promises';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { binding } from '../../native.js';
import { decodeDetectedText } from '../fs/text-encoding.js';
import { literalPathspec } from './directory-entry.js';
import { execFileAsync } from './reachable-disk.js';
import { isInsideOrSameDirectory, toGitPath } from './repository-paths.js';
import { buildGitEnv, getGitBinary, getRepositoryRoot, runGitCommand } from './service.js';

type Blame = typeof import('../../../contracts/lib/git/blame.js').getBlame;
type Result = Extract<Awaited<ReturnType<Blame>>, { kind: 'blame' }>;
const parse = binding<(output: string, source: string, decode: (raw: string) => string) => Omit<Result, 'text'> | null>('git.blame');
const missing = () => Object.assign(new Error('File not found in repository'), { code: 'path_not_found' });
async function snapshot(path: string) {
  if (!(await lstat(path).catch(() => null))?.isFile()) throw missing();
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const opened = await handle.stat({ bigint: true });
    const named = await lstat(path, { bigint: true }).catch(() => null);
    if (!opened.isFile() || opened.ino !== named?.ino || opened.dev !== named.dev ||
      await realpath(dirname(path)).catch(() => null) !== dirname(path)) throw missing();
    const buffer = Buffer.alloc(1_000_001);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
      if (!bytesRead) return buffer.subarray(0, length);
      length += bytesRead;
    }
    return null;
  } finally { await handle.close(); }
}
export const getBlame: Blame = async (directory, filePath) => {
  const cwd = await getRepositoryRoot(directory);
  const requested = resolve(directory, filePath);
  const root = await realpath(cwd);
  const parent = await realpath(dirname(requested)).catch(() => null);
  if (!parent || !isInsideOrSameDirectory(root, parent)) throw missing();
  const file = join(parent, basename(requested));
  const path = toGitPath(relative(root, file));
  const bytes = await snapshot(file);
  if (!bytes) return { kind: 'too-large' };
  const raw = bytes.toString('latin1');
  if (raw.split('\n', 50_002).length > (raw.endsWith('\n') ? 50_001 : 50_000)) return { kind: 'too-large' };
  const env = { ...await buildGitEnv(cwd, false), GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1' };
  const tree = await runGitCommand(cwd, ['ls-tree', '-z', '--full-tree', 'HEAD', '--', literalPathspec(path)], { env });
  if (!tree.success) {
    const head = await runGitCommand(cwd, ['rev-parse', '--verify', '--quiet', 'HEAD'], { env });
    if (head.exitCode === 1 && !head.stderr.trim()) return { kind: 'untracked' };
    throw new Error(tree.stderr || tree.message || 'Failed to read the committed file');
  }
  if (!tree.stdout.split('\0').some(row => row.startsWith('100') && row.endsWith(`\t${path}`))) return { kind: 'untracked' };
  try {
    const { stdout } = await execFileAsync(getGitBinary(), ['blame', '--porcelain', '--no-textconv', '--contents', '-', '--', path],
      { cwd, env, input: bytes, encoding: 'buffer', windowsHide: true, maxBuffer: 20 * 1024 * 1024 });
    const result = parse(stdout.toString('latin1'), raw, value => Buffer.from(value, 'latin1').toString('utf8'));
    return result ? { ...result, text: decodeDetectedText(bytes) } : { kind: 'converted' };
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return { kind: 'too-large' };
    throw error;
  }
};
