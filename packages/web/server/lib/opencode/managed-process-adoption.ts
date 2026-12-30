import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readOpenCodeInfo } from './compatibility.js';
import { waitForManagedPortRelease } from './network-runtime.js';
import type { ManagedProcessCandidate, ManagedProcessRecovery, ManagedProcessRegistry } from './managed-process-registry.js';
import type { ManagedOpenCodeLaunchSpec, OpenCodeLifecycleDependencies } from './lifecycle.js';
import { MANAGED_PROXY_KEYS, sameProxyValue } from './managed-proxy-env.js';
import { isUiPasswordVariable } from '../ui-auth/password-env.js';
import type { ProcessEnvironment } from '../environment/variables.js';

interface AdoptionTarget {
  launch: ManagedOpenCodeLaunchSpec;
  args: string[];
  version: string;
  env: ProcessEnvironment;
  cwd: string;
  instanceDirectory: string;
  previousDirectory: string;
  password: string | null;
}

export const managedLaunchFingerprint = async (binary: string, args: string[]) => {
  const { APPDIR, APPIMAGE } = process.env;
  const mountedPath = (file: string) => APPIMAGE && APPDIR && file.startsWith(`${APPDIR}/`);
  const normalize = (file: string) => mountedPath(file) ? path.relative(APPDIR ?? '', file) : file;
  const files = await Promise.all([binary, ...args.filter(arg => arg.startsWith('/'))].map(async file => {
    const stat = await fs.stat(mountedPath(file) && APPIMAGE ? APPIMAGE : file, { bigint: true });
    return `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeNs}:${stat.ctimeNs}`;
  }));
  const launchArgs = args.filter((arg) => !arg.startsWith('--title='));
  return createHash('sha256').update(JSON.stringify([normalize(binary), launchArgs.map(normalize), files])).digest('hex');
};

export const managedUserEnvironmentKeyList = 'OPENCHAMBER_MANAGED_USER_ENV_KEYS';
export const managedLaunchEnvironmentKeys = (env: ProcessEnvironment, userEnvironment: ProcessEnvironment) => [...new Set([
  ...Object.keys(env).filter(name => /^(OPENCODE_|XDG_|HOME$|OPENCHAMBER_AGENT_TOOL_URL$|OPENCHAMBER_CHATS_DIR$|OPENCHAMBER_ENTERPRISE_MODE$|OPENCHAMBER_PLUGIN_KEY_FILE$)/.test(name)),
  ...Object.keys(userEnvironment),
])].sort().join(',');

export interface ManagedOpenCodeAdoptionOptions {
  appVersion: string;
  configuredPassword: string | null;
  callbackUrl?: () => string | undefined;
  instanceId: string;
  instanceDirectory: (id: string) => string;
  matchesConfig: (directory: string) => Promise<boolean>;
  restore: (options: { directory: string; password: string; callbackToken: string | undefined }) => void;
}

const verifyManagedOpenCode = async (candidate: ManagedProcessCandidate, target: AdoptionTarget, hostname: string, readWorker: ManagedProcessRecovery['readWorker']) => {
  const { pid, port, launchFingerprint } = candidate;
  if (launchFingerprint !== await managedLaunchFingerprint(target.launch.binary, target.args)) return null;
  const worker = await readWorker(pid, port, target.cwd, hostname, target.launch.binary);
  if (!worker) return null;
  const { env, origin } = worker;
  if (Object.keys(env).some(isUiPasswordVariable)) return null;
  const password = env.OPENCODE_PASSWORD;
  if (!password || password !== env.OPENCODE_SERVER_PASSWORD || (target.password && password !== target.password)) return null;

  const expected = { ...target.env, ...target.launch.env };
  const launchKeys = [env[managedUserEnvironmentKeyList], expected[managedUserEnvironmentKeyList]].flatMap(value => value ? value.split(',') : []);
  for (const name of new Set([...launchKeys, ...Object.keys(target.launch.env ?? {}), ...MANAGED_PROXY_KEYS])) {
    if (name === 'OPENCODE_PASSWORD' || name === 'OPENCODE_SERVER_PASSWORD') continue;
    const oldValue = env[name];
    const previous = target.previousDirectory;
    const current = target.instanceDirectory;
    const normalized = name === 'OPENCODE_CONFIG' || name === 'OPENCODE_CONFIG_CONTENT'
      ? oldValue?.replaceAll(`${previous}/`, `${current}/`)
      : oldValue;
    if (MANAGED_PROXY_KEYS.includes(name) ? !sameProxyValue(normalized, expected[name]) : normalized !== expected[name]) return null;
  }
  if (expected.OPENCHAMBER_AGENT_TOOL_URL && !/^[A-Za-z0-9_-]{43}$/.test(env.OPENCHAMBER_AGENT_TOOL_TOKEN ?? '')) return null;

  const response = await fetch(new URL('/api/info', origin), {
    headers: { Authorization: `Basic ${Buffer.from(`opencode:${password}`).toString('base64')}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(5000),
    redirect: 'error',
  });
  if (response.status >= 500) throw new Error('Surviving OpenCode server is temporarily unavailable');
  const info = await readOpenCodeInfo(response, { propagateBodyError: true });
  return info?.version === target.version ? { env, password, origin } : null;
};

type RecoveryDependencies = Pick<OpenCodeLifecycleDependencies, 'env' | 'state' | 'setOpenCodePort' | 'syncToHmrState' | 'diagnosticJournal'> & {
  registry: ManagedProcessRegistry;
  adoption: ManagedOpenCodeAdoptionOptions | undefined;
  allowAdoption: boolean;
  signal: AbortSignal;
  prepareTarget: () => Promise<Pick<AdoptionTarget, 'env' | 'version' | 'launch'>>;
  serveArgs: (hostname: string, port: number) => string[];
  publishEnvironment: (env: ProcessEnvironment) => void;
};

export const recoverManagedOpenCode = async ({
  registry, adoption, allowAdoption, env, state, prepareTarget, serveArgs, signal,
  setOpenCodePort, syncToHmrState, diagnosticJournal, publishEnvironment,
}: RecoveryDependencies) => {
  if (!registry.recovery) return false;
  const { readWorker } = registry.recovery;
  const hostname = env.ENV_CONFIGURED_OPENCODE_HOSTNAME;
  const { adopted, portOwnedByAnotherListener, legacyPortPid, timedOut } = await registry.recoverOrphanedProcess(async (candidate) => {
    if (!allowAdoption || !adoption || !candidate.instanceId || candidate.appVersion !== adoption.appVersion) return null;
    if (!['127.0.0.1', 'localhost', '0.0.0.0', '::', '[::]', '::1', '[::1]'].includes(hostname)) return null;
    if (env.ENV_CONFIGURED_OPENCODE_PORT && candidate.port !== env.ENV_CONFIGURED_OPENCODE_PORT) return null;
    if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
    const target = await prepareTarget();
    const instanceDirectory = adoption.instanceDirectory(adoption.instanceId);
    const previousDirectory = adoption.instanceDirectory(candidate.instanceId);
    if (!await adoption.matchesConfig(previousDirectory)) return null;
    const verified = await verifyManagedOpenCode(candidate, {
      ...target,
      args: [...target.launch.args, ...serveArgs(hostname, candidate.port)],
      cwd: state.openCodeWorkingDirectory,
      instanceDirectory,
      previousDirectory,
      password: adoption.configuredPassword,
    }, hostname, readWorker);
    if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
    return verified ? { ...verified, directory: previousDirectory, port: candidate.port, launch: target.launch, cwd: state.openCodeWorkingDirectory } : null;
  }, { log: console.log, callbackUrl: adoption?.callbackUrl?.(), requestedPort: env.ENV_CONFIGURED_OPENCODE_PORT, signal });
  if (!adopted && !env.ENV_CONFIGURED_OPENCODE_HOST && !env.ENV_SKIP_OPENCODE_START) {
    if (timedOut) throw new Error('OpenCode recovery did not finish before the startup deadline');
    if (portOwnedByAnotherListener) {
      throw new Error(`OpenCode port ${env.ENV_CONFIGURED_OPENCODE_PORT} is reserved by a different OpenChamber listener`);
    }
    if (legacyPortPid && !await waitForManagedPortRelease(env.ENV_CONFIGURED_OPENCODE_PORT, 0, hostname)) {
      throw new Error(`OpenCode port ${env.ENV_CONFIGURED_OPENCODE_PORT} is in use and has an unverified legacy registry entry. Free the port or choose a different port.`);
    }
  }
  if (!adopted || !adoption) return false;
  if (!adopted.isAlive() || state.isShuttingDown) {
    await adopted.close();
    return false;
  }

  const { env: childEnv, password, origin, directory, port, launch, cwd } = adopted.value;
  let closing: Promise<void> | null = null;
  let exited = false;
  const verifyAlive = adopted.verifyAlive;
  const launchContext = { binary: launch.binary, args: launch.args, cwd, env: childEnv, wrapperType: launch.wrapperType ?? null };
  state.openCodeProcess = {
    readLaunch: () => launchContext,
    pid: adopted.pid,
    url: origin,
    get exitCode() { return !exited && adopted.isAlive() ? null : 1; },
    signalCode: null,
    stderrTail: '',
    ...(verifyAlive && { verifyAlive: async () => {
      exited = !await verifyAlive();
      return !exited;
    } }),
    close: () => (closing ??= adopted.close().catch(error => {
      closing = null;
      throw error;
    })),
  };
  adoption.restore({ directory, password, callbackToken: childEnv.OPENCHAMBER_AGENT_TOOL_TOKEN });
  publishEnvironment(childEnv);
  state.openCodeBaseUrl = origin;
  state.isExternalOpenCode = false;
  setOpenCodePort(port);
  state.isOpenCodeReady = true;
  state.lastOpenCodeError = null;
  state.openCodeNotReadySince = 0;
  syncToHmrState();
  diagnosticJournal?.record('managed ready');
  console.log(`[lifecycle] adopted managed OpenCode pid ${adopted.pid} on port ${port}`);
  return true;
};
