import { createHash } from 'node:crypto';
import { stat } from 'node:fs/promises';
import { relative } from 'node:path';
import { binding } from '../../native.js';
import { isUiPasswordVariable } from '../ui-auth/password-env.js';
import { readOpenCodeInfo } from './compatibility.js';
import { MANAGED_PROXY_KEYS, sameProxyValue } from './managed-proxy-env.js';
import { waitForManagedPortRelease } from './network-runtime.js';
import type * as API from '../../../contracts/lib/opencode/managed-process-adoption.js';
import type { ManagedProcessCandidate, ManagedProcessRegistry } from './managed-process-registry.js';
import type { ProcessEnvironment } from '../environment/variables.js';
export type * from '../../../contracts/lib/opencode/managed-process-adoption.js';

type Recovery = Parameters<typeof API.recoverManagedOpenCode>[0];
type Launch = Awaited<ReturnType<Recovery['prepareTarget']>>;
type Target = Launch & { instanceDirectory: string; previousDirectory: string; password: string | null | undefined };
type Outcome = Pick<Awaited<ReturnType<ManagedProcessRegistry['recoverOrphanedProcess']>>,
  'adopted' | 'portOwnedByAnotherListener' | 'legacyPortPid' | 'timedOut'>;
interface Adopted { directory: string; password: string; env: ProcessEnvironment; origin: string; port: number }
const validators = { isUiPasswordVariable, sameProxyValue, proxy: MANAGED_PROXY_KEYS, token: /^[A-Za-z0-9_-]{43}$/ };
const eligible = binding<(api: Recovery, candidate: ManagedProcessCandidate) => boolean>('core.adoptCandidate');
const compatible = binding<(env: ProcessEnvironment, target: Target, io: typeof validators) => string | null>('core.adoptWorker');
const checkPort = binding<(env: Recovery['env'], result: Outcome, occupied?: boolean) => boolean>('core.adoptResult');
const publish = binding<(api: Recovery, value: Adopted, process: Recovery['state']['openCodeProcess']) => void>('core.adoptPublish');
export const managedUserEnvironmentKeyList = 'OPENCHAMBER_MANAGED_USER_ENV_KEYS';
const relevant = /^(OPENCODE_|XDG_|HOME$|OPENCHAMBER_AGENT_TOOL_URL$|OPENCHAMBER_CHATS_DIR$|OPENCHAMBER_ENTERPRISE_MODE$|OPENCHAMBER_PLUGIN_KEY_FILE$)/;
export const managedLaunchEnvironmentKeys: typeof API.managedLaunchEnvironmentKeys = (env, user) =>
  [...new Set([...Object.keys(env).filter(key => relevant.test(key)), ...Object.keys(user)])].sort().join(',');

export const managedLaunchFingerprint: typeof API.managedLaunchFingerprint = async (binary, args) => {
  const { APPDIR, APPIMAGE } = process.env;
  const mounted = (file: string) => APPIMAGE && APPDIR && file.startsWith(`${APPDIR}/`);
  const normalize = (file: string) => mounted(file) ? relative(APPDIR ?? '', file) : file;
  const files = await Promise.all([binary, ...args.filter(arg => arg.startsWith('/'))].map(async file => {
    const info = await stat(mounted(file) && APPIMAGE ? APPIMAGE : file, { bigint: true });
    return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
  }));
  const identity = [normalize(binary), args.filter(arg => !arg.startsWith('--title=')).map(normalize), files];
  return createHash('sha256').update(JSON.stringify(identity)).digest('hex');
};

export const recoverManagedOpenCode: typeof API.recoverManagedOpenCode = async api => {
  const { registry, adoption, env, state, signal, prepareTarget, serveArgs } = api;
  if (!registry.recovery) return false;
  const { readWorker } = registry.recovery;
  const { ENV_CONFIGURED_OPENCODE_HOSTNAME: host, ENV_CONFIGURED_OPENCODE_PORT: requestedPort } = env;
  const result = await registry.recoverOrphanedProcess(async candidate => {
    if (!adoption || !candidate.instanceId || !eligible(api, candidate)) return null;
    const target = await prepareTarget();
    const instanceDirectory = adoption.instanceDirectory(adoption.instanceId);
    const previousDirectory = adoption.instanceDirectory(candidate.instanceId);
    if (!await adoption.matchesConfig(previousDirectory)) return null;
    const { launch } = target;
    const { port, pid } = candidate;
    const args = [...launch.args, ...serveArgs(host, port)];
    const cwd = state.openCodeWorkingDirectory;
    async function verify() {
      if (candidate.launchFingerprint !== await managedLaunchFingerprint(launch.binary, args)) return null;
      const worker = await readWorker(pid, port, cwd, host, launch.binary);
      if (!worker) return null;
      const password = compatible(worker.env, { ...target, instanceDirectory, previousDirectory,
        password: adoption?.configuredPassword }, validators);
      if (!password) return null;
      const response = await fetch(new URL('/api/info', worker.origin), {
        headers: { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, Accept: 'application/json' },
        signal: AbortSignal.timeout(5000), redirect: 'error',
      });
      if (response.status >= 500) throw new Error('Surviving OpenCode server is temporarily unavailable');
      const info = await readOpenCodeInfo(response, { propagateBodyError: true });
      return info?.version === target.version ? { env: worker.env, password, origin: worker.origin } : null;
    }
    const verified = await verify();
    if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
    return verified && { ...verified, directory: previousDirectory, port, launch, cwd: state.openCodeWorkingDirectory };
  }, { log: console.log, callbackUrl: adoption?.callbackUrl?.(), requestedPort, signal });
  if (checkPort(env, result) && !await waitForManagedPortRelease(requestedPort, 0, host)) checkPort(env, result, true);
  const { adopted } = result;
  if (!adopted || !adoption) return false;
  if (!adopted.isAlive() || state.isShuttingDown) {
    await adopted.close();
    return false;
  }
  const { launch, env: childEnv, origin, cwd, port } = adopted.value;
  const context = { binary: launch.binary, args: launch.args, cwd, env: childEnv, wrapperType: launch.wrapperType ?? null };
  const { verifyAlive } = adopted;
  let exited = false;
  let closing: Promise<void> | undefined;
  publish(api, adopted.value, {
    readLaunch: () => context, pid: adopted.pid, url: origin,
    get exitCode() { return !exited && adopted.isAlive() ? null : 1; },
    signalCode: null, stderrTail: '',
    ...(verifyAlive && { verifyAlive: async () => {
      exited = !await verifyAlive();
      return !exited;
    } }),
    close: () => closing ??= adopted.close().catch(error => {
      closing = undefined;
      throw error;
    }),
  });
  console.log(`[lifecycle] adopted managed OpenCode pid ${adopted.pid} on port ${port}`);
  return true;
};
