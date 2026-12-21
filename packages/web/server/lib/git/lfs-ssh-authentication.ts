import { isString } from '../shared/guards.js';
import { isRecord } from '../shared/object-guards.js';
import { normalizeDiscoveryEndpoint } from './discovery-endpoint.js';
import type { RunResult, TransportContext } from './network-execution-contracts.js';

const SSH_ALIAS = `!f() { c=\${GIT_SSH_COMMAND:-$(git config --get core.sshCommand)}; if [ -n "$c" ]; then eval "$c \\"\\$@\\""; else "\${GIT_SSH:-ssh}" "$@"; fi; }; f`;
const SAFE_DESTINATION = /^(?:[\w.+][\w.+-]*@)?\w[\w.-]*$/;
const SAFE_PATH = /^[\p{L}\p{N}_.+@%/~-]+$/u;
const HEADER_NAME = /^[\w-]+$/;
const HEADER_VALUE = /^[\x20-\x7e]+$/;

const authenticateArgs = (sshRemote: string) => {
  const { kind, port, path } = normalizeDiscoveryEndpoint(sshRemote, { ownRemote: true });
  const destination = sshRemote.replace(/^ssh:\/\//i, '').match(/^[^:/]+/)?.[0] ?? '';
  if (kind !== 'ssh' || !SAFE_DESTINATION.test(destination) || !SAFE_PATH.test(path)) return null;
  return [
    '-c', `alias.openchamber-ssh=${SSH_ALIAS}`, 'openchamber-ssh',
    ...(port ? ['-p', port] : []), destination, `git-lfs-authenticate ${path} download`,
  ];
};

interface SshLfsLogin {
  endpoint: string;
  headers: [string, string][];
}

const parseLogin = (output: string, derivedEndpoint: string): SshLfsLogin | null => {
  try {
    const answer: unknown = JSON.parse(output);
    if (!isRecord(answer) || !isRecord(answer.header) || (answer.href && !isString(answer.href))) return null;
    const { kind, endpoint } = normalizeDiscoveryEndpoint(isString(answer.href) && answer.href ? answer.href : derivedEndpoint, { trailingSlash: true });
    const headers = Object.entries(answer.header).flatMap(([name, value]): [string, string][] => (
      HEADER_NAME.test(name) && isString(value) && HEADER_VALUE.test(value) ? [[name, value]] : []));
    return kind === 'https' && headers.length ? { endpoint, headers } : null;
  } catch {
    return null;
  }
};

export async function requestSshLfsLogin(
  context: TransportContext, sshRemote: string, derivedEndpoint: string,
  runGit: (args: string[], env: NodeJS.ProcessEnv) => Promise<RunResult>,
): Promise<SshLfsLogin | null> {
  const args = authenticateArgs(sshRemote);
  if (!args) return null;
  const result = await runGit(args, { ...context.env, GIT_TERMINAL_PROMPT: '0' });
  if (result.cancelled || result.timedOut) {
    throw Object.assign(new Error('Git LFS authentication was interrupted'), { code: result.timedOut ? 'TIMEOUT' : 'CANCELLED' });
  }
  return result.code === 0 ? parseLogin(result.stdout, derivedEndpoint) : null;
}

export function withLfsLogin(context: TransportContext, { endpoint, headers }: SshLfsLogin): TransportContext {
  const env: NodeJS.ProcessEnv = { ...context.env };
  const inherited = Number(env.GIT_CONFIG_COUNT) || 0;
  headers.forEach(([name, value], index) => {
    env[`GIT_CONFIG_KEY_${inherited + index}`] = `http.${endpoint}/objects/batch.extraHeader`;
    env[`GIT_CONFIG_VALUE_${inherited + index}`] = `${name}: ${value}`;
  });
  env.GIT_CONFIG_COUNT = String(inherited + headers.length);
  return { ...context, env, secrets: [...context.secrets, ...headers.map(([, value]) => value)] };
}
