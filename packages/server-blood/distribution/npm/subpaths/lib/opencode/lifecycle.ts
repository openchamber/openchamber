import { spawn, type ChildProcess } from 'node:child_process';
import { binding } from '../../native.js';
import { serverDiagnosticJournal } from '../diagnostics/server-journal.js';
import { recordStartupPerformance } from '../diagnostics/startup-performance.js';
import { overlayEnvironment, type ProcessEnvironment } from '../environment/variables.js';
import { stripAppImageArgv0Leak, stripAppImageLauncherEnv } from '../inherited-env.js';
import { assignInjectedEnv } from '../injected-env.js';
import { stripUiPasswordEnv } from '../ui-auth/password-env.js';
import {
  isSupportedOpenCodeVersion, readExternalOpenCodeVersion, readOpenCodeInfo, requireOpenCodeV2, UnsupportedOpenCodeVersionError,
} from './compatibility.js';
import { canUseDarwinProcessLease, spawnDarwinLeasedProcess } from './darwin-process-lease.js';
import { createDefaultDirectory } from './default-directory.js';
import { describeOpenCodeLaunch } from './launch-contract.js';
import { checkOpenCodeFileWatching, forgetOpenCodeLaunchNotices } from './launch-notices.js';
import { readManagedLaunch, readManagedPreflight, sharesLocalFilesystem } from './lifecycle-filesystem.js';
import { prepareManagedOpenCodeEnv } from './managed-opencode-env.js';
import {
  managedLaunchEnvironmentKeys, managedLaunchFingerprint, managedUserEnvironmentKeyList, recoverManagedOpenCode,
} from './managed-process-adoption.js';
import { orphanSweepSignal } from './managed-process-registry.js';
import { hasChildProcessExited, isManagedOpenCodeProcessAlive, terminateManagedOpenCodeChild } from './managed-process-stop.js';
import { dropOverriddenProxyVariables, managedOpenCodeSpawnEnv, setActiveOpenCodeProxy } from './managed-proxy-env.js';
import { resolveManagedOpenCodePort, waitForManagedPortRelease } from './network-runtime.js';
import { attachSupportedSharedService, restoreSharedServiceState } from './shared-service.js';
import { createStartRetrySchedule } from './start-retry.js';
import { topUpV1Migration } from './v1-migration-topup.js';
import { readHealth, sanitize, stderrTail, trackProcess, untilServing } from '../../lifecycle-process.js';
import type * as API from '../../../contracts/lib/opencode/lifecycle.js';
export type * from '../../../contracts/lib/opencode/lifecycle.js';

type Dependencies = API.OpenCodeLifecycleDependencies;
type State = API.OpenCodeLifecycleState;
type Process = API.ManagedOpenCodeProcess;
type Health = API.OpenCodeHealthResult;
type Proxy = ReturnType<typeof managedOpenCodeSpawnEnv>['proxy'];
interface Host extends Pick<Dependencies, 'state' | 'setOpenCodePort' | 'syncToHmrState'> {
  journal: NonNullable<Dependencies['diagnosticJournal']>;
  alive: () => boolean;
  now: () => number;
  getActiveSessionCount: () => number;
}
interface Watch { failures: number; busySince: number; countedAt: number; interval: number; limit: number }
interface Failure { cause: unknown }
interface Stopped { process: Process | null; ready: boolean; since: number }
interface Launching {
  resolvedBinary: string | null | undefined;
  port: number;
  env: ProcessEnvironment;
  shellEnvKeysCount: number;
  attempt: number;
}

const move = binding<{
  (host: Host, to: 'connected' | 'unsupported', origin: string | null | undefined, port?: number | null): void;
  (host: Host, to: 'ready', origin: null, port: number, attempt: number): void;
  (host: Host, to: 'failed', message: string): void;
  (host: Host, to: 'again' | 'restarting'): void;
  (host: Host, to: 'restartFailed', cause: unknown, previous: Stopped, port?: number | null): void;
}>('life.state');
const idle = binding<(state: State) => boolean>('life.gate');
const awaitsExternal = binding<(state: State, before?: { origin: string | null; port: number | null }) => boolean>('life.recheck');
const judge = binding<(host: Host, watch: Watch, result: Health, source: string) => string | null>('life.health');

const positive = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return parsed > 0 ? parsed : fallback;
};
const healthTimeout = positive(process.env.OPENCHAMBER_OPENCODE_HEALTH_TIMEOUT_MS, 5000);
const healthLimit = positive(process.env.OPENCHAMBER_OPENCODE_HEALTH_CONSECUTIVE_FAILURES, 20);
const healthInterval = positive(process.env.OPENCHAMBER_OPENCODE_HEALTH_INTERVAL_MS, 0);
const healthCache = positive(process.env.OPENCHAMBER_OPENCODE_HEALTH_CACHE_MS, 750);
const infoPath = '/api/info';
const missingTarget = 'Skip-start mode requires OPENCODE_HOST or OPENCODE_PORT to identify the external OpenCode server.';
const cancelled = 'OpenCode startup cancelled during shutdown';
const startAttempts = 2;

const hasFields = (cause: unknown): cause is { code?: unknown; message?: unknown } => cause !== null && cause !== undefined;
const messageOf = (cause: unknown) => {
  if (!hasFields(cause)) throw new TypeError(`Cannot read properties of ${cause} (reading 'message')`);
  return cause.message;
};
const described = (cause: unknown) => cause instanceof Error ? cause.message : String(cause);
const logged = (cause: unknown) => hasFields(cause) ? cause.message ?? cause : cause;
const rejectsBinary = (cause: unknown) => cause instanceof UnsupportedOpenCodeVersionError
  || (hasFields(cause) && cause.code === 'OPENCODE_BINARY_INVALID');
const serveArgs = (hostname: string, port: number) =>
  ['serve', ...(process.platform === 'win32' ? ['--stdio'] : []), '--hostname', hostname, '--port', String(port)];
const since = (start: number) => performance.now() - start;

export const createOpenCodeLifecycleRuntime: typeof API.createOpenCodeLifecycleRuntime = deps => {
  const {
    state, env, syncToHmrState, setOpenCodePort, getOpenCodeAuthHeaders, buildOpenCodeUrl, setupProxy, managedProcessRegistry, managedAdoption,
    getManagedOpenCodeEnv = async () => ({}),
    getUserEnvironment = () => ({}),
    getActiveSessionCount = () => 0,
    reapManagedOrphanedProcesses = managedProcessRegistry?.reapOrphanedProcesses,
    getWarmupDirectories = async () => [],
    noProjectDirectory = null,
    managedStartupTimeoutMs = 30_000,
    now = Date.now,
    topUpV1SessionMigration = topUpV1Migration,
    checkOpenCodeBinary = launch => {
      const childEnv = { ...process.env };
      stripUiPasswordEnv(childEnv);
      return requireOpenCodeV2(launch, { env: childEnv });
    },
    diagnosticJournal: journal = serverDiagnosticJournal,
    sharedService = null,
  } = deps;
  const noTarget = env.ENV_SKIP_OPENCODE_START && !env.ENV_EFFECTIVE_PORT;
  const host: Host = {
    state, setOpenCodePort, syncToHmrState, journal, now, getActiveSessionCount,
    alive: () => isManagedOpenCodeProcessAlive(state.openCodeProcess),
  };
  const watch: Watch = { failures: 0, busySince: 0, countedAt: 0, interval: 15_000, limit: healthLimit };
  let preflight: Promise<boolean> | null = null;
  let childEnv: ProcessEnvironment | null = null;
  let adoptedProxy: Proxy | null = null;
  let viaShared = false;
  let bootstrapFailure: Failure | null = null;
  let bootstrapping: Promise<void> | null = null;
  let retrying: Promise<void> | null = null;
  let externalTimer: NodeJS.Timeout | null = null;
  let externalProbe: AbortController | null = null;
  let probing: Promise<API.OpenCodeHealthProbeResult> | null = null;
  let probed: API.OpenCodeHealthProbeResult | null = null;
  let checking: Promise<void> | null = null;
  const externalOrigin = () => env.ENV_CONFIGURED_OPENCODE_HOST?.origin;
  const defaultDirectory = createDefaultDirectory({ getWarmupDirectories: () => getWarmupDirectories(), noProjectDirectory, now });
  const waitForPortRelease = (port: number | null, timeout: number, address = env.ENV_CONFIGURED_OPENCODE_HOSTNAME) => waitForManagedPortRelease(port, timeout, address);
  const connectProxy = () => { if (state.expressApp) setupProxy(state.expressApp); };
  const retry = createStartRetrySchedule({
    canRestart: cause => !rejectsBinary(cause) && !retrying && idle(state),
    restart: () => void restartOpenCode('start-retry').catch(() => {}),
  });

  function captureDiagnostics(reason: string) {
    const child = state.openCodeProcess;
    const snapshot = child && {
      pid: child.pid || null, exitCode: child.exitCode ?? null, signalCode: child.signalCode ?? null,
      stderrTail: stderrTail(sanitize(child.stderrTail ?? '')),
    };
    if (snapshot) state.lastManagedOpenCodeProcess = snapshot;
    const failure = state.lastOpenCodeHealthFailure;
    const diagnostics = {
      reason: sanitize(String(reason || 'managed-restart')).slice(0, 256),
      healthFailure: failure ? { ...failure } : null,
      process: snapshot ? { ...snapshot, alive: host.alive() } : null,
      busySessionCount: getActiveSessionCount(),
      at: new Date(now()).toISOString(),
    };
    state.lastOpenCodeRestartDiagnostics = diagnostics;
    console.warn('[lifecycle] managed OpenCode restart diagnostics', diagnostics);
  }

  async function stopChild(child: ChildProcess, lease: boolean, direct: boolean) {
    const { pid } = child;
    forgetOpenCodeLaunchNotices();
    try {
      await terminateManagedOpenCodeChild(child, lease, direct);
    } finally {
      if (!lease && !direct && Number.isInteger(pid) && hasChildProcessExited(child)) {
        await managedProcessRegistry?.unregisterManagedProcess(pid, child).catch(() =>
          console.warn(`[lifecycle] could not clear the stopped OpenCode registry record for pid ${pid}`));
      }
    }
  }

  async function launchProcess({ resolvedBinary, port, env: processEnv, shellEnvKeysCount, attempt }: Launching) {
    const cwd = state.openCodeWorkingDirectory;
    const hostname = env.ENV_CONFIGURED_OPENCODE_HOSTNAME;
    const sourceBinary = (resolvedBinary || process.env.OPENCODE_BINARY || 'opencode').trim() || 'opencode';
    const spec = deps.resolveManagedOpenCodeLaunchSpec(sourceBinary);
    const prepared = managedOpenCodeSpawnEnv(processEnv, spec);
    childEnv = prepared.env;
    setActiveOpenCodeProxy(prepared.proxy);
    const binary = spec?.binary || sourceBinary;
    const wrapperType = spec?.binary && spec.wrapperType || null;
    const prefix = spec?.binary ? prepared.args : [];
    const args = [...prefix, ...serveArgs(hostname, port)];
    if (wrapperType) console.log(`Launching OpenCode via ${wrapperType}: ${binary}`);
    const description = describeOpenCodeLaunch({ sourceBinary, binary, args, cwd, hostname, port, wrapperType, shellEnvKeysCount, proxy: prepared.proxy }, processEnv);
    state.lastOpenCodeLaunchDiagnostics = description;
    console.log('[OpenCode] Launching managed server', description);

    const launchFingerprint = managedProcessRegistry?.supportsRecovery ? await managedLaunchFingerprint(binary, args).catch(() => null) : null;
    const standalone = process.platform === 'darwin' && process.env.OPENCHAMBER_RUNTIME !== 'desktop' && !managedProcessRegistry?.supportsRecovery;
    const darwinLease = standalone && await canUseDarwinProcessLease({ cwd, env: prepared.env });
    const darwinDirect = standalone && !darwinLease;
    Object.assign(prepared.env, await checkOpenCodeFileWatching(prepared.env, wrapperType));
    if (state.isShuttingDown) throw new Error(cancelled);
    const windows = process.platform === 'win32';
    const child = darwinLease ? spawnDarwinLeasedProcess(binary, args, { cwd, env: prepared.env }) : spawn(binary, args, {
      cwd, env: prepared.env, detached: !windows, windowsHide: true, stdio: [windows ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    child.stdin?.on('error', () => {});
    journal.record('managed launch', { attempt });
    const { server, keepErrors } = trackProcess(child, { binary, args: prefix, cwd, env: prepared.env, wrapperType }, state, journal,
      () => Promise.resolve(registration).then(() => stopChild(child, darwinLease, darwinDirect)));
    const registration = managedProcessRegistry?.registerManagedProcess({
      child, ownerPid: process.pid, port, binary, runtime: process.env.OPENCHAMBER_RUNTIME || 'web', launchFingerprint,
      appVersion: managedAdoption?.appVersion, instanceId: managedAdoption?.instanceId,
      callbackUrl: processEnv.OPENCHAMBER_AGENT_TOOL_URL, darwinLease, darwinDirect,
    }).catch(() => console.warn('[lifecycle] Could not register the managed OpenCode process'));
    const serving = untilServing(child, binary, managedStartupTimeoutMs, keepErrors).catch(async error => {
      await server.close();
      if (state.openCodeProcess === server) {
        state.openCodeProcess = null;
        syncToHmrState();
      }
      throw error;
    });
    state.openCodeProcess = server;
    syncToHmrState();
    server.url = await serving;
    await registration;
    return server;
  }

  async function prepareLaunch() {
    await deps.applyOpencodeBinaryFromSettings({ strict: true });
    const resolvedBinary = deps.ensureOpencodeCliEnv();
    const launch = deps.resolveManagedOpenCodeLaunchSpec(resolvedBinary);
    const version = checkOpenCodeBinary(launch);
    preflight = version.then(() => true, () => false);
    return { resolvedBinary, launch, version: await version };
  }

  async function prepareEnvironment(password?: string | null) {
    const PATH = (deps.buildManagedOpenCodePath ?? deps.buildAugmentedPath ?? (() => process.env.PATH))();
    const shell = deps.getManagedOpenCodeShellEnvSnapshot?.() ?? {};
    const managed = await getManagedOpenCodeEnv();
    const user = getUserEnvironment();
    const inherited = overlayEnvironment(dropOverriddenProxyVariables({ ...shell, ...process.env, PATH }, user), user);
    stripUiPasswordEnv(inherited);
    delete inherited.OPENCHAMBER_PLUGIN_KEY_FILE;
    delete inherited.OPENCHAMBER_PLUGIN_SECRETS_DIR;
    const injected = assignInjectedEnv({ ...inherited }, {
      ...managed, PATH: inherited.PATH, OPENCODE_PASSWORD: password ?? undefined, OPENCODE_SERVER_PASSWORD: password ?? undefined,
    });
    const prepared = stripAppImageLauncherEnv(stripAppImageArgv0Leak(prepareManagedOpenCodeEnv(injected)));
    if (managedProcessRegistry?.supportsRecovery) {
      assignInjectedEnv(prepared, { [managedUserEnvironmentKeyList]: managedLaunchEnvironmentKeys(prepared, user) });
    }
    return { env: prepared, inherited, shellEnvKeysCount: Object.keys(shell).length };
  }

  async function startOnce(attempt: number) {
    const started = performance.now();
    let phase = started;
    const finished = (name: string, extra = {}) => {
      recordStartupPerformance(`opencode.${name}.ready`, { attempt, durationMs: since(phase), totalDurationMs: since(started), ...extra });
      phase = performance.now();
    };
    recordStartupPerformance('opencode.attempt.start', { attempt });
    const hostname = env.ENV_CONFIGURED_OPENCODE_HOSTNAME;
    const requested = env.ENV_CONFIGURED_OPENCODE_PORT ?? 0;
    const port = await resolveManagedOpenCodePort(requested, hostname);
    console.log(requested > 0 ? `Starting OpenCode on requested port ${requested}...` : `Starting OpenCode on allocated port ${port}...`);
    const { resolvedBinary } = await prepareLaunch();
    finished('binary');
    const { inherited, ...launching } = await prepareEnvironment(await deps.ensureLocalOpenCodeServerPassword({ rotateManaged: true }));
    finished('environment');
    try {
      const outcome = await topUpV1SessionMigration({ env: inherited, launch: deps.resolveManagedOpenCodeLaunchSpec(resolvedBinary) });
      if (outcome && outcome.status !== 'skipped') console.log('[OpenCode] V1 session migration top-up:', outcome);
    } catch (error) {
      console.warn('[OpenCode] V1 session migration top-up failed:', error instanceof Error ? error.message : error);
    }
    childEnv = launching.env;
    let server: Process | undefined;
    try {
      if (state.isShuttingDown) throw new Error(cancelled);
      server = await launchProcess({ ...launching, resolvedBinary, port, attempt });
      if (!server.url) throw new Error('OpenCode server started but URL is missing');
      finished('process');
      const servedPort = Number.parseInt(new URL(server.url).port, 10);
      const ready = await deps.waitForReady(server.url, 10000);
      if (state.isShuttingDown) throw new Error(cancelled);
      if (!ready) throw new Error('Server started but health check failed (timeout)');
      move(host, 'ready', null, servedPort, attempt);
      finished('health', { outcome: 'ready' });
      return server;
    } catch (error) {
      journal.record('managed startup failed', { attempt });
      await server?.close();
      if (server && state.openCodeProcess === server) state.openCodeProcess = null;
      move(host, 'failed', described(error));
      recordStartupPerformance('opencode.attempt.error', { attempt, totalDurationMs: since(started), outcome: 'error' });
      console.error(`Failed to start OpenCode: ${described(error)}`);
      throw error;
    }
  }

  async function startOpenCode() {
    preflight = null;
    for (let attempt = 1; ; attempt += 1) {
      try {
        return await startOnce(attempt);
      } catch (error) {
        if (state.isShuttingDown || rejectsBinary(error) || attempt >= startAttempts) throw error;
        console.warn(`[OpenCode] Managed server startup failed on attempt ${attempt}/${startAttempts}; retrying: ${described(error)}`);
        move(host, 'again');
        await new Promise(resolve => setTimeout(resolve, 750 * attempt));
      }
    }
  }

  async function recoverSurvivor(allowAdoption: boolean, signal = orphanSweepSignal()) {
    if (managedProcessRegistry?.supportsRecovery) return recoverManagedOpenCode({
      registry: managedProcessRegistry, adoption: managedAdoption, env, state, allowAdoption, diagnosticJournal: journal, signal, serveArgs,
      setOpenCodePort, syncToHmrState,
      publishEnvironment: value => { childEnv = value; setActiveOpenCodeProxy(adoptedProxy); },
      prepareTarget: async () => {
        const { launch, version } = await prepareLaunch();
        const prepared = managedOpenCodeSpawnEnv((await prepareEnvironment()).env, launch);
        adoptedProxy = prepared.proxy;
        return { launch: { ...launch, args: prepared.args }, version, env: prepared.env };
      },
    });
    try {
      await reapManagedOrphanedProcesses?.({ log: console.log, signal });
    } catch (error) {
      console.warn('[lifecycle] orphan reap failed:', logged(error));
    }
    return false;
  }

  async function isHealthy(): Promise<Health> {
    if (hasChildProcessExited(state.openCodeProcess) || !state.openCodePort || await state.openCodeProcess?.verifyAlive?.() === false) {
      return { healthy: false, failure: { class: 'error', detail: 'Managed OpenCode process or port is unavailable' } };
    }
    return readHealth(() => buildOpenCodeUrl(infoPath, ''), getOpenCodeAuthHeaders, healthTimeout);
  }

  async function probeExternal(port: number | null | undefined, base: string | null | undefined, signal?: AbortSignal) {
    if (!port || port <= 0) return false;
    const controller = new AbortController();
    const abort = () => controller.abort();
    const timer = setTimeout(abort, 3000);
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const aborted = new Promise<null>(resolve => controller.signal.addEventListener('abort', () => resolve(null), { once: true }));
    try {
      const response = await fetch(`${base ?? `http://127.0.0.1:${port}`}${infoPath}`, {
        method: 'GET', headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: controller.signal,
      });
      const info = await Promise.race([readOpenCodeInfo(response), aborted]);
      return !controller.signal.aborted && info !== null && isSupportedOpenCodeVersion(info.version);
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
    }
  }

  async function unsupportedExternal(port: number) {
    if (port <= 0) return null;
    const version = await readExternalOpenCodeVersion(externalOrigin() ?? `http://127.0.0.1:${port}`, getOpenCodeAuthHeaders()).catch(() => null);
    return version && !isSupportedOpenCodeVersion(version) ? version : null;
  }

  const sharedTarget = () => ({
    state, setOpenCodePort, syncToHmrState, waitForPortRelease, setupProxy: connectProxy, onOpenCodeRestarted: deps.onOpenCodeRestarted ?? null,
    recordDiagnostic: (event: string) => { journal.record(event); },
  });

  async function reconnectExternal() {
    console.log('Re-probing external OpenCode server...');
    const port = state.openCodePort ?? env.ENV_EFFECTIVE_PORT ?? 4096;
    const base = state.openCodeBaseUrl ?? externalOrigin();
    if (!await probeExternal(port, base)) {
      journal.record('external unavailable');
      const message = `External OpenCode server on port ${port} is not responding`;
      state.lastOpenCodeError = message;
      console.error(message);
      throw new Error(message);
    }
    console.log(`External OpenCode server on port ${port} is healthy`);
    move(host, 'connected', base, port);
    connectProxy();
    return false;
  }

  async function replaceServer(reason: string, stopped: () => Promise<void>) {
    preflight = null;
    move(host, 'restarting');
    console.log('Restarting OpenCode process...');
    if (managedProcessRegistry?.supportsRecovery && !state.openCodeProcess && !state.isExternalOpenCode) await recoverSurvivor(false);
    const wantsShared = !env.ENV_SKIP_OPENCODE_START && !env.ENV_CONFIGURED_OPENCODE_HOST && !env.ENV_EFFECTIVE_PORT && await sharedService?.isEnabled();
    const shared = wantsShared && await attachSupportedSharedService(sharedService, sharedTarget(), { stopManaged: !state.isExternalOpenCode });
    if (shared) {
      viaShared = true;
      await stopped();
      return shared.replaced;
    }
    if (state.isExternalOpenCode && !viaShared) return reconnectExternal();
    const previous = viaShared ? { origin: state.openCodeBaseUrl, port: state.openCodePort } : null;
    if (previous) {
      viaShared = false;
      state.isExternalOpenCode = false;
      state.openCodeBaseUrl = null;
      await deps.ensureLocalOpenCodeServerPassword({ rotateManaged: true });
    }
    captureDiagnostics(reason);
    const port = state.openCodePort;
    if (!previous) {
      if (state.openCodeProcess) {
        console.log('Stopping existing OpenCode process...');
        await state.openCodeProcess.close();
        state.openCodeProcess = null;
        syncToHmrState();
      }
      if (!await waitForPortRelease(port, 5000)) console.warn(`Timed out waiting for OpenCode port ${port} to be released`);
    }
    await stopped();
    resetPort(env.ENV_CONFIGURED_OPENCODE_PORT);
    state.lastOpenCodeError = null;
    try {
      state.openCodeProcess = await startOpenCode();
    } catch (error) {
      if (previous) {
        await restoreSharedServiceState(sharedService, previous, { state, setOpenCodePort, syncToHmrState });
        viaShared = true;
      }
      throw error;
    }
    journal.record('managed restart ready');
    syncToHmrState();
    connectProxy();
    try {
      deps.onOpenCodeRestarted?.();
    } catch (error) {
      console.warn('Failed to rebind event stream after OpenCode restart:', logged(error));
    }
    return false;
  }

  function resetPort(port: number | null | undefined) {
    if (port) {
      console.log(`Using OpenCode port from environment: ${port}`);
      setOpenCodePort(port);
      return;
    }
    state.openCodePort = null;
    syncToHmrState();
  }

  async function restartOpenCode(reason = 'managed-restart', { whileStopped }: { whileStopped?: () => Promise<void> } = {}): Promise<boolean> {
    if (state.isShuttingDown) return false;
    if (noTarget) throw new Error(missingTarget);
    for (let busy = state.currentRestartPromise ?? retrying ?? bootstrapping; busy; busy = state.currentRestartPromise ?? retrying ?? bootstrapping) {
      if (state.currentRestartPromise && !whileStopped) return state.currentRestartPromise;
      await busy.catch(() => {});
    }
    if (state.isShuttingDown) return false;
    if (whileStopped && state.isExternalOpenCode) throw new Error('An external OpenCode server cannot be stopped by OpenChamber.');
    const previous: Stopped = { process: state.openCodeProcess, ready: state.isOpenCodeReady, since: state.openCodeNotReadySince };
    const task: Partial<Failure> = {};
    state.currentRestartPromise = replaceServer(reason, async () => {
      try { await whileStopped?.(); } catch (error) { task.cause = error; }
    });
    let replaced: boolean;
    try {
      replaced = await state.currentRestartPromise;
    } catch (error) {
      if (!state.isExternalOpenCode) journal.record('managed restart failed');
      console.error(`Failed to restart OpenCode: ${messageOf(error)}`);
      move(host, 'restartFailed', error, previous, env.ENV_EFFECTIVE_PORT);
      retry.restartFailed(error);
      throw error;
    } finally {
      state.currentRestartPromise = null;
      state.isRestartingOpenCode = false;
    }
    retry.reset();
    if (task.cause) throw task.cause;
    return replaced;
  }

  async function waitForOpenCodeReady(timeoutMs = 20000, intervalMs = 400) {
    if (!state.openCodePort) throw new Error('OpenCode port is not available');
    const deadline = Date.now() + timeoutMs;
    let failure: Failure | null = null;
    while (Date.now() < deadline) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), healthTimeout);
      try {
        const response = await fetch(buildOpenCodeUrl(infoPath, ''), {
          method: 'GET', headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() }, signal: controller.signal,
        });
        clearTimeout(timer);
        if (!response.ok) throw new Error(`OpenCode info endpoint responded with status ${response.status}`);
        const info = await readOpenCodeInfo(response);
        if (!info) throw new Error('The server did not identify itself as OpenCode 2.x. OpenChamber requires OpenCode 2.x; if the server runs an older OpenCode, upgrade it.');
        if (!isSupportedOpenCodeVersion(info.version)) throw new UnsupportedOpenCodeVersionError(info.version);
        state.isOpenCodeReady = true;
        state.lastOpenCodeError = null;
        return;
      } catch (error) {
        failure = { cause: error };
      } finally {
        clearTimeout(timer);
      }
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    const cause = failure?.cause || new Error('Timed out waiting for OpenCode to become ready');
    state.lastOpenCodeError = messageOf(cause) || String(cause);
    throw cause;
  }

  async function waitForAgentPresence(agentName: string, timeoutMs = 15000, intervalMs = 300) {
    if (!state.openCodePort) throw new Error('OpenCode port is not available');
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const directory = await defaultDirectory.get();
        const response = await fetch(buildOpenCodeUrl('/api/agent'), { method: 'GET', headers: {
          Accept: 'application/json', ...getOpenCodeAuthHeaders(), ...(directory && { 'x-opencode-directory': encodeURIComponent(directory) }),
        } });
        if (response.ok) {
          const body: unknown = await response.json();
          const agents: unknown = Array.isArray(body) ? body : Object(body).data;
          if (Array.isArray(agents) && agents.some(agent => Object(agent).id === agentName)) return;
        }
      } catch {
        void 0;
      }
      await new Promise(resolve => setTimeout(resolve, intervalMs));
    }
    throw new Error(`Agent "${agentName}" not available after OpenCode restart`);
  }

  async function refreshOpenCodeAfterConfigChange(reason: string, { agentName }: { agentName?: string } = {}) {
    const wasExternal = state.isExternalOpenCode === true;
    console.log(`Refreshing OpenCode after ${reason}`);
    deps.clearResolvedOpenCodeBinary();
    await deps.applyOpencodeBinaryFromSettings();
    const replaced = await restartOpenCode(reason || 'config-change');
    const external = state.isExternalOpenCode === true;
    const settle = (ready: boolean) => {
      state.isOpenCodeReady = ready;
      state.openCodeNotReadySince = ready ? 0 : Date.now();
    };
    try {
      await waitForOpenCodeReady();
      settle(true);
      if (agentName && !external) await waitForAgentPresence(agentName);
      settle(true);
    } catch (error) {
      settle(false);
      console.error(`Failed to refresh OpenCode after ${reason}:`, messageOf(error));
      throw error;
    }
    const manual = external && wasExternal && !replaced;
    return { reloaded: !manual, external: manual };
  }

  function stopRecheck() {
    externalProbe?.abort();
    externalProbe = null;
    if (externalTimer) clearInterval(externalTimer);
    externalTimer = null;
  }

  async function recheckExternal() {
    if (!awaitsExternal(state)) return stopRecheck();
    const port = state.openCodePort ?? env.ENV_EFFECTIVE_PORT;
    if (externalProbe || !port) return;
    const base = state.openCodeBaseUrl ?? externalOrigin();
    const before = { origin: state.openCodeBaseUrl, port: state.openCodePort };
    const probe = new AbortController();
    externalProbe = probe;
    const healthy = await probeExternal(port, base, probe.signal).finally(() => {
      if (externalProbe === probe) externalProbe = null;
    });
    if (!healthy || probe.signal.aborted) return;
    if (awaitsExternal(state, before)) move(host, 'connected', base, port);
    stopRecheck();
  }

  function scheduleRecheck() {
    if (externalTimer || state.isShuttingDown) return;
    externalTimer = setInterval(() => void recheckExternal().catch(() => {}), 5000);
    externalTimer.unref?.();
  }

  async function connectOrStart(sharedPreferred: boolean) {
    const origin = externalOrigin();
    const label = origin ?? `http://localhost:${env.ENV_EFFECTIVE_PORT}`;
    if (env.ENV_EFFECTIVE_PORT) {
      const found = env.ENV_SKIP_OPENCODE_START ? `Using external OpenCode server at ${label} (skip-start mode)`
        : await probeExternal(env.ENV_EFFECTIVE_PORT, externalOrigin()) && `Auto-detected existing OpenCode server at ${label}`;
      if (found) {
        console.log(found);
        move(host, 'connected', origin, env.ENV_EFFECTIVE_PORT);
        return;
      }
      const version = await unsupportedExternal(env.ENV_EFFECTIVE_PORT);
      if (version) {
        console.warn(`OpenCode ${version} at ${label} is not supported by this OpenChamber`);
        move(host, 'unsupported', origin, env.ENV_EFFECTIVE_PORT);
        throw new UnsupportedOpenCodeVersionError(version);
      }
    }
    if (sharedPreferred && await attachSupportedSharedService(sharedService, sharedTarget())) {
      viaShared = true;
      return;
    }
    resetPort(env.ENV_EFFECTIVE_PORT);
    state.openCodeProcess = await startOpenCode();
    syncToHmrState();
  }

  async function waitForPort() {
    const deadline = Date.now() + 15000;
    while (state.openCodePort === null) {
      if (Date.now() >= deadline) throw new Error('Timed out waiting for OpenCode port');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }

  async function runBootstrap(beginOrphanSweeps?: () => AbortSignal) {
    while (state.currentRestartPromise) await state.currentRestartPromise.catch(() => {});
    const started = performance.now();
    let failure: Failure | null = null;
    recordStartupPerformance('opencode.bootstrap.start');
    try {
      deps.syncFromHmrState();
      if (noTarget) throw new Error(missingTarget);
      const { healthy } = await isHealthy();
      const sharedPreferred = !healthy && !env.ENV_EFFECTIVE_PORT && Boolean(await sharedService?.isEnabled());
      const recovering = performance.now();
      const signal = beginOrphanSweeps?.();
      const adopted = !healthy && await recoverSurvivor(!env.ENV_SKIP_OPENCODE_START && !env.ENV_CONFIGURED_OPENCODE_HOST && !sharedPreferred, signal);
      recordStartupPerformance('opencode.orphan-reap.ready', { durationMs: since(recovering), totalDurationMs: since(started) });
      if (adopted) recordStartupPerformance('opencode.health.ready', { outcome: 'ready' });
      else {
        if (healthy) console.log(`[HMR] Reusing existing OpenCode process on port ${state.openCodePort}`);
        else await connectOrStart(sharedPreferred);
        await waitForPort();
        try {
          await waitForOpenCodeReady();
        } catch (error) {
          failure = { cause: error };
          if (state.isExternalOpenCode) journal.record('external unavailable');
          state.isOpenCodeReady = false;
          console.error(`OpenCode readiness check failed: ${messageOf(error)}`);
          if (state.isExternalOpenCode) scheduleRecheck();
        }
      }
    } catch (error) {
      beginOrphanSweeps?.();
      failure = { cause: error };
      const message = messageOf(error);
      console.error(`Failed to start OpenCode: ${message}`);
      console.log('Continuing without OpenCode integration...');
      state.lastOpenCodeError = message;
    }
    bootstrapFailure = failure;
    const outcome = failure ? 'error' : 'ready';
    journal.record(failure ? 'bootstrap failed' : 'bootstrap ready');
    recordStartupPerformance(`opencode.bootstrap.${outcome}`, { totalDurationMs: since(started), outcome });
    if (failure) return;
    retry.reset();
    void warmDirectories();
  }

  const bootstrapOpenCodeAtStartup = (beginOrphanSweeps?: () => AbortSignal) =>
    bootstrapping ??= runBootstrap(beginOrphanSweeps).finally(() => { bootstrapping = null; });

  async function runBootstrapRetry(bootstrap: () => Promise<void>, onAlreadyRunning: () => void) {
    while (state.currentRestartPromise) await state.currentRestartPromise.catch(() => {});
    retry.bootstrapRetryStarted();
    if (state.isShuttingDown) return;
    if (state.openCodeProcess) {
      bootstrapFailure = null;
      onAlreadyRunning();
      return;
    }
    retrying = bootstrap()
      .catch(error => console.error(`OpenCode startup retry failed: ${logged(error)}`))
      .finally(() => { retrying = null; });
  }

  const scheduleBootstrapRetry = (bootstrap: () => Promise<void>, onAlreadyRunning: () => void) => {
    if (!bootstrapFailure?.cause || noTarget || rejectsBinary(bootstrapFailure.cause) || !idle(state)) return false;
    return retry.bootstrapFailed(() => void runBootstrapRetry(bootstrap, onAlreadyRunning));
  };

  async function warmDirectories() {
    const [directory] = await defaultDirectory.warm();
    if (!directory || !state.isOpenCodeReady) return;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      await fetch(buildOpenCodeUrl('/api/location', ''), { method: 'GET', signal: controller.signal, headers: {
        Accept: 'application/json', 'x-opencode-directory': encodeURIComponent(directory), ...getOpenCodeAuthHeaders(),
      } });
    } catch {
      void 0;
    } finally {
      clearTimeout(timer);
    }
  }

  function probeHealth() {
    if (probed && now() - probed.at < healthCache) return Promise.resolve(probed);
    return probing ??= isHealthy().then(result => probed = { at: now(), ...result }).finally(() => { probing = null; });
  }

  async function checkHealth(source: string) {
    const reason = judge(host, watch, await probeHealth(), source);
    if (!reason) return;
    probed = null;
    await restartOpenCode(reason);
  }

  const runHealthCheck = async (source: string) => {
    if (!state.openCodeProcess || state.isShuttingDown || state.isRestartingOpenCode) return;
    await (checking ??= checkHealth(source).finally(() => { checking = null; }));
  };

  return {
    isConnectedViaSharedService: () => viaShared,
    sharesLocalFilesystem: () => sharesLocalFilesystem(state, viaShared, env.ENV_SKIP_OPENCODE_START),
    getManagedOpenCodeProcessEnv: () => state.isExternalOpenCode ? null : childEnv,
    getManagedOpenCodeLaunch: () => readManagedLaunch(state),
    getDefaultOpenCodeDirectory: defaultDirectory.get,
    noteCurrentDirectory: defaultDirectory.note,
    getManagedOpenCodePreflight: () => readManagedPreflight(state, () => preflight),
    startOpenCode, restartOpenCode, waitForOpenCodeReady, waitForAgentPresence, refreshOpenCodeAfterConfigChange,
    bootstrapOpenCodeAtStartup, scheduleBootstrapRetry,
    startHealthMonitoring(interval) {
      if (state.healthCheckInterval) clearInterval(state.healthCheckInterval);
      watch.interval = healthInterval || interval;
      state.healthCheckInterval = setInterval(() => void runHealthCheck('periodic').catch(error =>
        console.error(`Health check error: ${messageOf(error)}`)), watch.interval);
    },
    triggerHealthCheck: () => runHealthCheck('immediate').catch(error =>
      console.error(`[lifecycle] immediate health check error: ${messageOf(error)}`)),
    waitForPortRelease,
  };
};
