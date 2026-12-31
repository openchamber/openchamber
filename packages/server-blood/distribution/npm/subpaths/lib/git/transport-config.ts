import { createHash } from 'node:crypto';
import { binding } from '../../native.js';
import { execGit, type GitExecOptions } from '../git-process/index.js';
import type { TransportRevisionOptions } from '../../../contracts/lib/git/transport-config.js';
export type { TransportRevisionOptions };

const normalize = binding<(bytes: string) => string>('git.transportRevision');
const pattern = `^(${[
  String.raw`credential(\..*)?\.(helper|usehttppath|username)`,
  String.raw`core\.(sshcommand|askpass)`, String.raw`url\..*\.(insteadof|pushinsteadof)`,
  String.raw`http(\..*)?\..+`, String.raw`remote\..*\.proxy`, String.raw`remote\..*\.lfsurl`,
  String.raw`lfs\.(url|standalonetransferagent)`, String.raw`lfs\.customtransfer\..*`,
  String.raw`filter\.lfs\.(clean|smudge|process|required)`, String.raw`submodule\..*\.(url|update)`,
].join('|')})$`;
export async function readEffectiveGitTransportRevision(directory: string, {
  gitBinary = 'git', execFileImpl = execGit, timeoutMs = 5000, maxBuffer = 256 * 1024,
}: TransportRevisionOptions = {}) {
  const options: GitExecOptions & { encoding: 'buffer' } = {
    cwd: directory, encoding: 'buffer', timeout: timeoutMs, maxBuffer, windowsHide: true,
  };
  async function read(args: string[]) {
    try { return (await execFileImpl(gitBinary, args, options)).stdout; }
    catch (error) {
      if (!error || typeof error !== 'object' || !('code' in error)) throw error;
      if (args[0] === 'config' && error.code === 1 && !('killed' in error && error.killed) &&
        !('signal' in error && error.signal)) return Buffer.alloc(0);
      if (args[0] === 'ls-tree' && error.code === 128 && 'stderr' in error &&
        (Buffer.isBuffer(error.stderr) || typeof error.stderr === 'string') &&
        /not a valid object name HEAD|bad revision 'HEAD'/i.test(String(error.stderr))) return Buffer.alloc(0);
      throw error;
    }
  }
  try {
    const config = await read(['config', '--includes', '--show-origin', '--show-scope', '--null', '--get-regexp', pattern]);
    const objects = await read(['ls-tree', '-z', 'HEAD', '--', '.gitmodules', '.lfsconfig', '.gitattributes']);
    return createHash('sha256').update(normalize(config.toString('latin1')), 'latin1').update('\0').update(objects).digest('base64url');
  } catch {
    throw Object.assign(new Error('Effective Git transport configuration is unavailable'), { code: 'STALE_CONFIG', status: 409 });
  }
}
