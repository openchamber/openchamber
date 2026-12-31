import { randomBytes as random, randomUUID, timingSafeEqual } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createCallbackAddress } from '../agent-tool/callback-address.js';
import { isString } from '../shared/guards.js';
import { parseGitCredentialQuery } from './credential-broker.js';
import { parseGitCredentialReference } from './credential-resolver.js';
import { helperShellCommand } from './helper-launch.js';
import { isLoopbackHost } from './loopback-http.js';
import type { RepositoryCredentialRuntimeOptions } from '../../../contracts/lib/git/repository-credential-runtime.js';
export type { RepositoryCredentialRuntimeOptions } from '../../../contracts/lib/git/repository-credential-runtime.js';
type Factory = typeof import('../../../contracts/lib/git/repository-credential-runtime.js').createGitRepositoryCredentialRuntime;
type Read = Awaited<ReturnType<RepositoryCredentialRuntimeOptions['readBinding']>>;
const select = binding<(read: Read, origin: string, path: string) => 'none' | 'system' | { credentialId: string; url: string }>('git.repositoryGrant');
const payload = z.object({ cwd: z.string().min(1), query: z.string().min(1).max(65536) });
const none = Object.freeze({ mode: 'none' });
const system = Object.freeze({ mode: 'system' });
export const createGitRepositoryCredentialRuntime: Factory = ({
  readBinding, credentialResolver, dataDir, fsPromises: fs, getActivePort, getActiveHost = () => null,
  helperPath = fileURLToPath(new URL('./repository-credential-helper.js', import.meta.url)), helperLaunch, randomBytes = random,
}) => {
  if (!(readBinding instanceof Function) || !credentialResolver || !isString(dataDir) || !fs || !(getActivePort instanceof Function)) {
    throw new TypeError('Git repository credential runtime dependencies are invalid');
  }
  const { callbackHost, isSameMachineAddress } = createCallbackAddress(getActiveHost);
  const file = join(dataDir, 'git-credential-endpoint.json');
  const launcher = join(dataDir, 'bin', 'git-credential-openchamber');
  let active: Buffer | undefined;
  async function answer({ cwd, query }: z.infer<typeof payload>) {
    try {
      const { protocol, host, path } = parseGitCredentialQuery(query);
      if (!host || (protocol !== 'https' && protocol !== 'http')) return none;
      const origin = new URL(`${protocol}://${host}`);
      if (protocol === 'http' && !isLoopbackHost(origin.hostname)) return none;
      const grant = select(await readBinding(cwd), origin.origin, isString(path) ? path : '');
      if (grant === 'system') return system;
      if (grant === 'none' || parseGitCredentialReference(grant.credentialId).transport !== 'https') return none;
      const url = new URL(grant.url);
      const result = await credentialResolver.resolve({
        mode: 'managed', credentialId: grant.credentialId, deadline: Date.now() + 15000,
        operationId: `git_repo_${randomBytes(8).toString('hex')}`,
        endpoint: { protocol, host: url.hostname.toLowerCase(), port: Number(url.port || (protocol === 'http' ? 80 : 443)), path: url.pathname },
      });
      if (result?.transport !== 'https' || !result.username || !result.password) return none;
      return { mode: 'managed', username: result.username, password: result.password };
    } catch { return none; }
  }
  async function save(path: string, data: string, mode: number) {
    await fs.mkdir(dirname(path), { recursive: true });
    const tmp = `${path}.${randomUUID()}.tmp`;
    await fs.writeFile(tmp, data, { mode, encoding: 'utf8' });
    await fs.chmod(tmp, mode);
    await fs.rename(tmp, path);
  }
  const runtime: ReturnType<Factory> = {
    helperCommand: () => `!'${launcher.replaceAll('\\', '/').replaceAll("'", "'\\''")}'`,
    async publish() {
      const port = getActivePort();
      if (!port || !Number.isInteger(port) || port < 1) throw new Error('OpenChamber listener port is unavailable for the Git credential helper');
      const secret = randomBytes(32).toString('base64url');
      active = Buffer.from(secret);
      const url = `http://${callbackHost()}:${port}/api/git/repository-credential`;
      await save(file, `${JSON.stringify({ version: 1, url, secret })}\n`, 0o600);
      await save(launcher, `#!/bin/sh\n${helperShellCommand(resolve(helperPath), [file], helperLaunch)} "$@"\n`, 0o700);
    },
    registerRoutes(app) {
      app.post('/api/git/repository-credential', async (req, res) => {
        res.set('Cache-Control', 'no-store');
        const header = req.headers?.authorization;
        const bytes = isString(header) && header.startsWith('Bearer ') ? Buffer.from(header.slice(7)) : null;
        if (!active || !isSameMachineAddress(req.socket?.remoteAddress) || bytes?.length !== active.length ||
          !timingSafeEqual(bytes, active)) return res.status(403).end();
        const parsed = payload.safeParse(req.body);
        return res.json(parsed.success ? await answer(parsed.data) : none);
      });
    },
  };
  return Object.freeze(runtime);
};
