import { binding } from '../../native.js';
import { z } from 'zod';
import { isString } from '../shared/guards.js';
import { normalizeDiscoveryEndpoint } from './discovery-endpoint.js';
type API = typeof import('../../../contracts/lib/git/lfs-ssh-authentication.js');
const alias = 'alias.openchamber-ssh=!f() { c=${GIT_SSH_COMMAND:-$(git config --get core.sshCommand)}; if [ -n "$c" ]; then eval "$c \\"\\$@\\""; else "${GIT_SSH:-ssh}" "$@"; fi; }; f';
const loginArgs = binding<(url: string, remote: ReturnType<typeof normalizeDiscoveryEndpoint>, alias: string) => string[] | null>('git.lfsArgs');
const answer = z.object({ href: z.json().optional(), header: z.record(z.string(), z.json()) });
const validHeaders = binding<(input: z.infer<typeof answer>['header']) => [string, string][]>('git.lfsHeaders');
export const withLfsLogin: API['withLfsLogin'] = binding<API['withLfsLogin']>('git.lfsContext');
export const requestSshLfsLogin: API['requestSshLfsLogin'] = async (context, url, fallback, run) => {
  const args = loginArgs(url, normalizeDiscoveryEndpoint(url, { ownRemote: true }), alias);
  if (!args) return null;
  const result = await run(args, { ...context.env, GIT_TERMINAL_PROMPT: '0' });
  if (result.cancelled || result.timedOut) {
    throw Object.assign(new Error('Git LFS authentication was interrupted'), { code: result.timedOut ? 'TIMEOUT' : 'CANCELLED' });
  }
  if (result.code !== 0) return null;
  try {
    const reply = answer.parse(JSON.parse(result.stdout));
    if (reply.href && !isString(reply.href)) return null;
    const { endpoint, kind } = normalizeDiscoveryEndpoint(isString(reply.href) && reply.href || fallback, { trailingSlash: true });
    const headers = validHeaders(reply.header);
    return kind === 'https' && headers.length ? { endpoint, headers } : null;
  } catch { return null; }
};
