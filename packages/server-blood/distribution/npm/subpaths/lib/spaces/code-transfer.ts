import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { binding } from '../../native.js';
import { SpaceError } from './errors.js';
import { requiredFailureProperty } from './failure.js';
import { requireSpaceId } from './labels.js';
import { isGitVersionAtLeast, parseGitVersion } from './host-git.js';
import type { HostGit, createTransferSession as Create } from '../../../contracts/lib/spaces/code-transfer.js';
export type { HostGit, RemoveDirectory } from '../../../contracts/lib/spaces/code-transfer.js';

export function transferValue<T>(value: T | null | undefined, property = ''): T {
  if (value == null) throw new TypeError(`Cannot read properties of ${value} (reading '${property}')`);
  return value;
}
export const transferErrorProperty = <T>(error: T, key: 'code' | 'message' | 'details') => requiredFailureProperty(error, key);
export const withTransferErrorDetails = <T, E extends object>(details: T, extra: E): E => ({ ...details, ...extra });
const email = 'spaces@openchamber.invalid';
export const SNAPSHOT_IDENTITY = Object.freeze({
  GIT_AUTHOR_NAME: 'OpenChamber', GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: 'OpenChamber', GIT_COMMITTER_EMAIL: email,
});
export const EXT_UNCARRIABLE = /(?![\x80-\x9f])\p{Cc}/u;
export const INNER_MARGIN_SECONDS = 5;
export const spaceRefPrefix = (id: string) => `refs/openchamber/spaces/${requireSpaceId(id)}/`;
export const startRef = (id: string) => spaceRefPrefix(id) + 'start';
export const line = (output: string) => output.replace(/\r?\n$/, '');
export const zeroObjectId = (format: string) => '0'.repeat(format === 'sha256' ? 64 : 40);
export const objectIdPattern = (format: string) => format === 'sha256' ? /^[0-9a-f]{64}$/ : /^[0-9a-f]{40}$/;
export const innerSeconds = binding<(ms: number, margin: number) => number>('isolated.innerSeconds');
const limit = binding<(n: number, margin: boolean, ctor: typeof SpaceError) => number>('isolated.transferLimit');
export const requireTimeout = (n: number) => limit(n, false, SpaceError);
export const requireInnerMargin = (n: number) => limit(n, true, SpaceError);
const url = binding<(argv: readonly string[], control: RegExp, ctor: typeof SpaceError) => string>('isolated.transferUrl');
export const buildExtUrl = (argv: readonly string[]) => url(argv, EXT_UNCARRIABLE, SpaceError);

const remove = (dir: string) => rm(dir, { force: true, recursive: true, maxRetries: 5, retryDelay: 200 });
export const createTransferSession: typeof Create = ({ git, name, temporaryDirectory, removeDirectory = remove }) => {
  const label = transferValue(name[0], 'toUpperCase').toUpperCase() + name.slice(1);
  const cause = (error: unknown) => transferErrorProperty(error, 'code') ?? null;
  const message = (error: unknown) => transferErrorProperty(error, 'message');
  async function withHostGit<T>(code: string, work: (client: HostGit, folder: string) => Promise<T>) {
    let dir;
    try { dir = await mkdtemp(join(temporaryDirectory, `openchamber-${name.replace(' ', '-')}-`)); }
    catch (error) {
      throw new SpaceError(code, `Could not make a temporary folder for ${name}: ${message(error)}`,
        { step: 'make a temporary folder', cause: cause(error) });
    }
    let failure: SpaceError<unknown> | undefined;
    try {
      const hooks = join(dir, 'no-hooks');
      await mkdir(hooks);
      const flags = ['-c', `core.hooksPath=${hooks.replaceAll('\\', '/')}`, '-c', 'core.fsmonitor='];
      return await work({
        run: (cwd, args, options) => git.run(cwd, flags.concat(args), options),
        output: (cwd, args, options) => git.output(cwd, flags.concat(args), options),
      }, dir);
    } catch (error) {
      failure = error instanceof SpaceError ? error :
        new SpaceError(code, `${label} failed on the host: ${message(error)}`, { step: 'host side', cause: cause(error) });
      throw failure;
    } finally {
      await removeDirectory(dir).catch(() => {
        if (failure) failure.details = withTransferErrorDetails(failure.details, { temporaryDirectoryLeft: dir });
      });
    }
  }
  async function requireGitVersion(client: HostGit, cwd: string) {
    const unreadable = (cause: unknown) => new SpaceError('git_version_unreadable',
      `Could not tell which git this computer has. ${label} needs git to be installed and working.`, { cause });
    let answer;
    try { answer = await client.run(cwd, ['version']); } catch (error) { throw unreadable(cause(error)); }
    const version = answer.code === 0 && parseGitVersion(answer.stdout);
    if (!version) throw unreadable(null);
    if (!isGitVersionAtLeast(version, { major: 2, minor: 29, patch: 0 })) {
      const { major, minor, patch } = version;
      throw new SpaceError('git_too_old', `${label} needs git 2.29 or newer, and this computer has git ${major}.${minor}.${patch}. Update git, then try again.`, { version });
    }
  }
  async function requireWorkTree(client: HostGit, cwd: string) {
    if (!(await stat(cwd).catch(() => null))?.isDirectory()) throw new SpaceError('project_folder_missing', `${cwd} does not exist, or is not a folder.`);
    const check = await client.run(cwd, ['rev-parse', '--is-inside-work-tree']);
    if (check.code || line(check.stdout) !== 'true') throw new SpaceError('not_a_git_work_tree',
      `${cwd} is not inside a git working tree. Code can travel between a space and this computer only for a git repository.`);
    return resolve(line(await client.output(cwd, ['rev-parse', '--show-toplevel'])));
  }
  return { withHostGit, requireGitVersion, requireWorkTree };
};
