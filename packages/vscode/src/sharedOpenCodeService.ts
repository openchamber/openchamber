import { execFile, spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import { OpenCode } from '@opencode/client';
import { fallback, headers } from '@opencode/client/service';
import { z } from 'zod';
import { requireOpenCodeV2, type OpenCodeCliLaunch } from '../../host-shared/lib/opencode/compatibility.js';
import { isEnterpriseMode } from '../../host-shared/lib/enterprise-mode.js';
import { sharedOpenCodeServiceEnvironment } from '../../host-shared/lib/opencode/shared-service.js';
import { isLoopbackBindHost } from '../../host-shared/lib/security/bind-host.js';
import { parseJsonFileText } from '../../host-shared/lib/shared/json-values.js';

const registrationSchema = z.object({
  url: z.string().url(),
  pid: z.int().positive().max(0x7fffffff),
  password: z.string().optional(),
});
const execute = promisify(execFile);

const isServiceLoopbackHost = (hostname: string) => isLoopbackBindHost(hostname)
  || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/i.test(hostname);

export type SharedOpenCodeConnection = { url: string; authHeaders: Record<string, string>; version: string };

const UNVERIFIED_REGISTRATION_GRACE_MS = 5000;
const responderSchema = z.object({ pid: z.int().nonnegative() });

const answeredPid = async (response: Response): Promise<number | undefined> => {
  const body: unknown = await response.clone().json().catch(() => null);
  return responderSchema.safeParse(body).data?.pid;
};

async function probeSharedService(signal: AbortSignal): Promise<SharedOpenCodeConnection | 'unready' | { unverified: string } | null> {
  let text: string;
  try {
    text = await readFile(fallback(), { encoding: 'utf8', signal });
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = parseJsonFileText(text);
  } catch {
    throw new Error('OpenCode has an invalid shared service registration.');
  }
  const registration = registrationSchema.safeParse(parsed);
  if (!registration.success) throw new Error('OpenCode has an invalid shared service registration.');
  const { pid, password } = registration.data;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ESRCH') return null;
  }
  const url = new URL(registration.data.url);
  if (!isServiceLoopbackHost(url.hostname) || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
    throw new Error('The registered OpenCode service is not on loopback. Set openchamber.apiUrl to use an external server.');
  }
  const authorization = password && headers({ url: url.origin, auth: { type: 'basic', username: 'opencode', password } })?.authorization;
  const authHeaders: Record<string, string> = authorization ? { Authorization: authorization } : {};
  let responderPid: number | undefined;
  const client = OpenCode.make({
    baseUrl: url.origin,
    headers: authHeaders,
    fetch: async (input, init) => {
      const response = await fetch(input, { ...init, redirect: 'error' });
      responderPid = await answeredPid(response);
      return response;
    },
  });
  const timeout = new AbortController();
  const abort = () => timeout.abort();
  signal.throwIfAborted();
  const timer = setTimeout(abort, 3000);
  signal.addEventListener('abort', abort, { once: true });
  const info = await client.server.info({ signal: timeout.signal }).catch(() => null).finally(() => {
    clearTimeout(timer);
    signal.removeEventListener('abort', abort);
  });
  signal.throwIfAborted();
  if (info?.pid === pid && typeof info.version === 'string') return { url: url.origin, authHeaders, version: info.version };
  const responder = info?.pid ?? responderPid;
  if (responder === pid) return 'unready';
  if (responder !== undefined) return null;
  return { unverified: `${pid}@${url.origin}` };
}

export async function connectSharedOpenCodeService(
  signal: AbortSignal,
  resolveLaunch?: () => OpenCodeCliLaunch | null,
  { unverifiedGraceMs = UNVERIFIED_REGISTRATION_GRACE_MS }: { unverifiedGraceMs?: number } = {},
): Promise<SharedOpenCodeConnection | null> {
  const enterpriseError = 'Enterprise mode can only connect to an already running shared OpenCode service.';
  let child: ReturnType<typeof spawn> | undefined;
  let spawnError: Error | undefined;
  let launches = 0;
  const deadline = Date.now() + 30_000;
  let unverified: { key: string; since: number } | undefined;
  const probe = async () => {
    const result = await probeSharedService(signal);
    if (result === null || result === 'unready' || !('unverified' in result)) {
      unverified = undefined;
      return result;
    }
    if (unverified?.key !== result.unverified) unverified = { key: result.unverified, since: Date.now() };
    return Date.now() - unverified.since >= unverifiedGraceMs ? null : 'unready';
  };
  do {
    const endpoint = await probe();
    if (endpoint && endpoint !== 'unready') return endpoint;
    if (!resolveLaunch) return null;
    if (isEnterpriseMode()) throw new Error(enterpriseError);
    if (spawnError) throw spawnError;
    if (child && child.exitCode !== null && child.exitCode !== 0) {
      throw new Error(`OpenCode exited with code ${child.exitCode} before the shared service was ready.`);
    }
    if (child?.exitCode === 0) child = undefined;
    if (endpoint === null && !child && launches < 2) {
      const launch = resolveLaunch();
      if (!launch) throw new Error('Install the standalone OpenCode CLI or set openchamber.opencodeBinary to start the shared service.');
      const env = sharedOpenCodeServiceEnvironment({ ...process.env, ...launch.env });
      const cwd = homedir();
      await requireOpenCodeV2(launch, { cwd, env, signal });
      const { stdout } = await execute(launch.binary, [...launch.args, 'service', 'get', 'hostname'], {
        cwd, env, signal, encoding: 'utf8', windowsHide: true, timeout: 10_000, maxBuffer: 16 * 1024,
      });
      const hostname = stdout.trim() || '127.0.0.1';
      const bracketed = hostname.includes(':') && !hostname.startsWith('[') ? `[${hostname}]` : hostname;
      if (!isServiceLoopbackHost(bracketed)) {
        throw new Error('The shared OpenCode service is configured to listen outside loopback. Use a loopback hostname or set openchamber.apiUrl.');
      }
      const latest = await probe();
      if (latest && latest !== 'unready') return latest;
      if (latest === 'unready') continue;
      signal.throwIfAborted();
      if (isEnterpriseMode()) throw new Error(enterpriseError);
      child = spawn(launch.binary, [...launch.args, 'serve', '--service', '--hostname', hostname], {
        cwd, env, detached: true, stdio: 'ignore', windowsHide: true,
      });
      launches += 1;
      child.once('error', (error) => { spawnError = error; });
      child.unref();
    }
    await sleep(200, undefined, { signal });
  } while (Date.now() < deadline);
  throw new Error('The shared OpenCode service did not become ready. Check it with opencode service status.');
}
