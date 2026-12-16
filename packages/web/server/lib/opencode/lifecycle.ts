import { readOpenCodeInfo, readExternalOpenCodeVersion, isSupportedOpenCodeVersion, requireOpenCodeV2, UnsupportedOpenCodeVersionError } from './compatibility.js';
import { spawn, spawnSync } from 'node:child_process';
import { createDefaultDirectory } from './default-directory.js';
import { readManagedLaunch, readManagedPreflight, sharesLocalFilesystem } from './lifecycle-filesystem.js';
import { createStartRetrySchedule } from './start-retry.js';
import { stripAppImageArgv0Leak, stripAppImageLauncherEnv } from '../inherited-env.js';
import { assignInjectedEnv } from '../injected-env.js';
import { orphanSweepSignal, type ManagedProcessRegistry } from './managed-process-registry.js';
import { canUseDarwinProcessLease, spawnDarwinLeasedProcess } from './darwin-process-lease.js';
import { managedLaunchFingerprint, managedLaunchEnvironmentKeys, managedUserEnvironmentKeyList, recoverManagedOpenCode, type ManagedOpenCodeAdoptionOptions } from './managed-process-adoption.js';
import { resolveManagedOpenCodePort, waitForManagedPortRelease } from './network-runtime.js';
import { hasChildProcessExited, isManagedOpenCodeProcessAlive, stopOpenCodeByClosingStdin, waitForChildProcessClose } from './managed-process-stop.js';
import { prepareManagedOpenCodeEnv } from './managed-opencode-env.js';
import { overlayEnvironment } from '../environment/variables.js';
import { recordStartupPerformance } from '../diagnostics/startup-performance.js';
import { topUpV1Migration } from './v1-migration-topup.js';
import { attachSupportedSharedService, restoreSharedServiceState, type SharedOpenCodeServiceConnector } from './shared-service.js';
import { serverDiagnosticJournal } from '../diagnostics/server-journal.js';
import type { OpenCodeHealthFailure, OpenCodeHealthResult, OpenCodeHealthProbeResult } from './health-contract.js';
import type { ChildProcess } from 'node:child_process';
import type { Application } from '../shared/http-contracts.js';
import type { DiagnosticJournal } from '../diagnostics/contracts.js';
import type { EnvironmentVariables, ProcessEnvironment } from '../environment/variables.js';
import { describeOpenCodeLaunch, type ManagedOpenCodeLaunch, type ManagedOpenCodeLaunchSpec, type OpenCodeLaunchDiagnostics } from './launch-contract.js';
import { dropOverriddenProxyVariables, managedOpenCodeSpawnEnv, setActiveOpenCodeProxy } from './managed-proxy-env.js';

export type { OpenCodeHealthFailure, OpenCodeHealthResult, OpenCodeHealthProbeResult } from './health-contract.js';
export type { ManagedOpenCodeLaunchSpec, OpenCodeLaunchDiagnostics } from './launch-contract.js';

export interface ManagedOpenCodeProcess {
  readLaunch?: () => ManagedOpenCodeLaunch;
  url: string | null | undefined;
  pid: number | null;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  stderrTail: string;
  close: () => Promise<void>;
  verifyAlive?: () => Promise<boolean>;
}

export interface ManagedOpenCodeProcessSnapshot {
  pid: number | null;
  exitCode: number | null;
  signalCode: NodeJS.Signals | null;
  stderrTail: string;
}

export interface OpenCodeHealthFailureSnapshot extends OpenCodeHealthFailure {
  at: string;
  source: string;
}

export interface OpenCodeRestartDiagnostics {
  reason: string;
  healthFailure: OpenCodeHealthFailureSnapshot | null;
  process: (ManagedOpenCodeProcessSnapshot & { alive: boolean }) | null;
  busySessionCount: number;
  at: string;
}

export interface OpenCodeLifecycleState {
  openCodeProcess: ManagedOpenCodeProcess | null;
  openCodePort: number | null;
  openCodeBaseUrl: string | null;
  openCodeWorkingDirectory: string;
  currentRestartPromise: Promise<boolean> | null;
  isRestartingOpenCode: boolean;
  openCodeApiPrefix: string;
  openCodeApiPrefixDetected: boolean;
  openCodeApiDetectionTimer: ReturnType<typeof setTimeout> | null;
  lastOpenCodeError: unknown;
  lastOpenCodeLaunchDiagnostics: OpenCodeLaunchDiagnostics | null;
  lastOpenCodeHealthFailure: OpenCodeHealthFailureSnapshot | null;
  lastManagedOpenCodeProcess: ManagedOpenCodeProcessSnapshot | null;
  lastOpenCodeRestartDiagnostics: OpenCodeRestartDiagnostics | null;
  isOpenCodeReady: boolean;
  openCodeNotReadySince: number;
  isExternalOpenCode: boolean;
  isShuttingDown: boolean;
  healthCheckInterval: ReturnType<typeof setInterval> | null;
  expressApp: Application | null;
  useWslForOpencode: boolean;
}

export interface OpenCodeLifecycleDependencies {
  state: OpenCodeLifecycleState;
  env: {
    ENV_CONFIGURED_OPENCODE_PORT: number | null;
    ENV_CONFIGURED_OPENCODE_HOST?: { origin: string; port: number } | null;
    ENV_EFFECTIVE_PORT?: number | null;
    ENV_CONFIGURED_OPENCODE_HOSTNAME: string;
    ENV_SKIP_OPENCODE_START?: boolean;
  };
  syncToHmrState: () => void;
  syncFromHmrState: () => void;
  getOpenCodeAuthHeaders: () => Record<string, string>;
  buildOpenCodeUrl: (route: string, prefixOverride?: string) => string;
  waitForReady: (url: string, timeoutMs: number) => Promise<boolean>;
  normalizeApiPrefix: (prefix: string) => string;
  applyOpencodeBinaryFromSettings: (options?: { strict: boolean }) => Promise<string | null | void>;
  ensureOpencodeCliEnv: () => string | null | undefined;
  ensureLocalOpenCodeServerPassword: (options: { rotateManaged: boolean }) => Promise<string | null>;
  resolveManagedOpenCodeLaunchSpec: (binary: string | null | undefined) => ManagedOpenCodeLaunchSpec;
  setOpenCodePort: (port: number) => void;
  setDetectedOpenCodeApiPrefix: (prefix: string) => void;
  setupProxy: (app: Application) => void;
  ensureOpenCodeApiPrefix: () => void;
  clearResolvedOpenCodeBinary: () => void;
  buildAugmentedPath?: () => string;
  buildManagedOpenCodePath?: () => string;
  getManagedOpenCodeShellEnvSnapshot?: () => ProcessEnvironment | null;
  getManagedOpenCodeEnv?: () => Promise<ProcessEnvironment>;
  getUserEnvironment?: () => EnvironmentVariables;
  getActiveSessionCount?: () => number;
  managedProcessRegistry?: ManagedProcessRegistry;
  reapManagedOrphanedProcesses?: ManagedProcessRegistry['reapOrphanedProcesses'];
  managedAdoption?: ManagedOpenCodeAdoptionOptions;
  getWarmupDirectories?: () => Promise<Array<string | null>>;
  noProjectDirectory?: string | null;
  onOpenCodeRestarted?: (() => void) | null;
  managedStartupTimeoutMs?: number;
  now?: () => number;
  topUpV1SessionMigration?: typeof topUpV1Migration;
  checkOpenCodeBinary?: (launch: ManagedOpenCodeLaunchSpec) => Promise<string>;
  diagnosticJournal?: DiagnosticJournal;
  sharedService?: SharedOpenCodeServiceConnector | null;
}

interface ManagedOpenCodeServerOptions {
  resolvedBinary: string | null | undefined;
  hostname: string;
  port: number;
  timeout: number;
  cwd: string;
  env: ProcessEnvironment;
  shellEnvKeysCount?: number;
  attempt: number;
}

interface LifecycleFailure {
  cause: unknown;
}

interface AgentPresenceHeaders extends Record<string, string> {
  Accept: string;
  'x-opencode-directory'?: string;
}

const isString = (value: unknown): value is string => typeof value === 'string';
const hasErrorFields = (cause: unknown): cause is { name?: unknown; code?: unknown; message?: unknown } => cause != null;
const errorFields = <Cause>(cause: Cause) => {
  if (hasErrorFields(cause)) return cause;
  throw new TypeError(`Cannot read properties of ${cause} (reading 'message')`);
};
const optionalErrorFields = <Cause>(cause: Cause) => hasErrorFields(cause) ? cause : undefined;
const hasVersion = (value: unknown): value is { version: unknown } => value != null && 'version' in Object(value);
const hasAgentData = (value: unknown): value is { data: unknown } => value != null && 'data' in Object(value);
const hasAgentId = (value: unknown): value is { id: unknown } => value != null && 'id' in Object(value);

const parsePositiveInt = (value: string | undefined, fallback: number) => {
  const parsed = Number.parseInt(String(value ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const HEALTH_CHECK_TIMEOUT_MS = parsePositiveInt(process.env.OPENCHAMBER_OPENCODE_HEALTH_TIMEOUT_MS, 5000);
const HEALTH_CHECK_MAX_CONSECUTIVE_FAILURES = parsePositiveInt(
  process.env.OPENCHAMBER_OPENCODE_HEALTH_CONSECUTIVE_FAILURES,
  20
);
const HEALTH_CHECK_INTERVAL_OVERRIDE_MS = parsePositiveInt(process.env.OPENCHAMBER_OPENCODE_HEALTH_INTERVAL_MS, 0);
const HEALTH_CHECK_RESULT_CACHE_MS = parsePositiveInt(process.env.OPENCHAMBER_OPENCODE_HEALTH_CACHE_MS, 750);
const EXTERNAL_READINESS_RECHECK_MS = 5_000;
const OPENCODE_HEALTH_PATH = '/api/info';
const OPENCODE_REQUIRED_MAJOR_VERSION = 2;

const OPENCODE_VERSION_REQUIREMENT_DETAIL =
  `OpenChamber requires OpenCode ${OPENCODE_REQUIRED_MAJOR_VERSION}.x`;

const classifyOpenCodeVersion = (version: string | undefined): { ok: true } | { ok: false; detail: string } => {
  if (version === undefined) return { ok: true };
  const match = version.match(/v?(\d+)\./);
  if (!match) return { ok: true };
  if (Number(match[1]) >= OPENCODE_REQUIRED_MAJOR_VERSION) return { ok: true };
  return {
    ok: false,
    detail: `${OPENCODE_VERSION_REQUIREMENT_DETAIL}, found ${version.trim()}. Update OpenCode and start OpenChamber again.`,
  };
};
const WARMUP_DIRECTORY_LIMIT = 1;
const WARMUP_REQUEST_TIMEOUT_MS = 30000;
const MANAGED_STDERR_TAIL_MAX_BYTES = 32 * 1024;
const HEALTH_FAILURE_DETAIL_MAX_LENGTH = 256;

const getBoundedTextTail = (value: string | null | undefined, maxBytes: number) => {
  const buffer = Buffer.from(String(value ?? ''));
  if (buffer.byteLength <= maxBytes) return buffer.toString();
  return buffer.subarray(buffer.byteLength - maxBytes).toString();
};

const sanitizeDiagnosticText = (value: string | null | undefined) => String(value ?? '')
  .replace(/(https?:\/\/)[^/\s:@]+:[^/\s@]+@/gi, '$1[redacted]@')
  .replace(/\b(Bearer)\s+[^\s,;]+/gi, '$1 [redacted]')
  .replace(
    /(^|[\s,{[])((?:"|')?[a-z0-9_.-]{0,80}authorization[a-z0-9_.-]{0,80}(?:"|')?\s*[:=]\s*(?:"|')?(?:basic|bearer|token)\s+)[^\s,;"']+/gim,
    '$1$2[redacted]',
  )
  .replace(/([?&][^=&#\s]*(?:token|api[_-]?key|password|secret|authorization|credential|private[_-]?key)[^=&#\s]*=)[^&#\s]+/gi, '$1[redacted]')
  .replace(
    /(^|[\s,{[])((?:"|')?[a-z0-9_.-]{0,80}(?:token|api[_-]?key|password|secret|authorization|credential|private[_-]?key)[a-z0-9_.-]{0,80}(?:"|')?\s*[:=]\s*)("[^"]*"|'[^']*'|[^\s,;]+)/gim,
    '$1$2[redacted]',
  );

const getHealthFailureDetail = (cause: unknown) => {
  const name = String(optionalErrorFields(cause)?.name || 'Error');
  const message = String(optionalErrorFields(cause)?.message || cause || 'Unknown error');
  return sanitizeDiagnosticText(`${name}: ${message}`).slice(0, HEALTH_FAILURE_DETAIL_MAX_LENGTH);
};

const classifyHealthProbeError = (cause: unknown) => {
  const name = String(optionalErrorFields(cause)?.name || '');
  const code = String(optionalErrorFields(cause)?.code || '').toUpperCase();
  const message = String(optionalErrorFields(cause)?.message || cause || '');
  const normalizedMessage = message.toLowerCase();

  if (
    name === 'AbortError'
    || name === 'TimeoutError'
    || normalizedMessage.includes('the operation was aborted')
    || normalizedMessage.includes('abortsignal.timeout')
  ) {
    return { class: 'timeout', detail: getHealthFailureDetail(cause) };
  }
  if (code === 'ECONNREFUSED' || normalizedMessage.includes('econnrefused')) {
    return { class: 'connection_refused', detail: getHealthFailureDetail(cause) };
  }
  if (
    code === 'ECONNRESET'
    || normalizedMessage.includes('econnreset')
    || normalizedMessage.includes('socket hang up')
  ) {
    return { class: 'connection_reset', detail: getHealthFailureDetail(cause) };
  }
  return { class: 'error', detail: getHealthFailureDetail(cause) };
};

export const createOpenCodeLifecycleRuntime = (deps: OpenCodeLifecycleDependencies) => {
  const {
    state,
    env,
    syncToHmrState,
    syncFromHmrState,
    getOpenCodeAuthHeaders,
    buildOpenCodeUrl,
    waitForReady,
    normalizeApiPrefix,
    applyOpencodeBinaryFromSettings,
    ensureOpencodeCliEnv,
    ensureLocalOpenCodeServerPassword,
    resolveManagedOpenCodeLaunchSpec,
    setOpenCodePort,
    setDetectedOpenCodeApiPrefix,
    setupProxy,
    ensureOpenCodeApiPrefix,
    clearResolvedOpenCodeBinary,
    buildAugmentedPath,
    buildManagedOpenCodePath,
    getManagedOpenCodeShellEnvSnapshot,
    getManagedOpenCodeEnv = async () => ({}),
    getUserEnvironment = () => ({}),
    getActiveSessionCount = () => 0,
    managedProcessRegistry,
    reapManagedOrphanedProcesses = managedProcessRegistry?.reapOrphanedProcesses,
    managedAdoption,
    getWarmupDirectories = async () => [],
    noProjectDirectory = null,
    onOpenCodeRestarted = null,
    managedStartupTimeoutMs = 30_000,
    now = Date.now,
    topUpV1SessionMigration = topUpV1Migration,
    checkOpenCodeBinary = requireOpenCodeV2,
    diagnosticJournal = serverDiagnosticJournal,
    sharedService = null,
  } = deps;

  let managedPreflight: Promise<boolean> | null = null;
  let managedProcessEnv: ProcessEnvironment | null = null;
  let connectedViaSharedService = false;

  const snapshotManagedOpenCodeProcess = (child = state.openCodeProcess) => {
    if (!child) return null;
    const snapshot = {
      pid: child.pid || null,
      exitCode: child.exitCode ?? null,
      signalCode: child.signalCode ?? null,
      stderrTail: getBoundedTextTail(
        sanitizeDiagnosticText(child.stderrTail ?? ''),
        MANAGED_STDERR_TAIL_MAX_BYTES,
      ),
    };
    state.lastManagedOpenCodeProcess = snapshot;
    return snapshot;
  };

  const captureRestartDiagnostics = (reason: string) => {
    const processSnapshot = snapshotManagedOpenCodeProcess();
    const diagnostics = {
      reason: sanitizeDiagnosticText(String(reason || 'managed-restart')).slice(0, HEALTH_FAILURE_DETAIL_MAX_LENGTH),
      healthFailure: state.lastOpenCodeHealthFailure ? { ...state.lastOpenCodeHealthFailure } : null,
      process: processSnapshot
        ? { ...processSnapshot, alive: isManagedOpenCodeProcessAlive(state.openCodeProcess) }
        : null,
      busySessionCount: getActiveSessionCount(),
      at: new Date(now()).toISOString(),
    };
    state.lastOpenCodeRestartDiagnostics = diagnostics;
    console.warn('[lifecycle] managed OpenCode restart diagnostics', diagnostics);
  };

  const waitForPortRelease = (port: number | null, timeoutMs: number, hostname = env.ENV_CONFIGURED_OPENCODE_HOSTNAME) => waitForManagedPortRelease(port, timeoutMs, hostname);

  const terminateChildProcess = async (child: ChildProcess | null, darwinLease: boolean, darwinDirect: boolean) => {
    if (!child) {
      return;
    }

    if (darwinLease) {
      child.stdin?.end();
      await waitForChildProcessClose(child, 3500);
      if (!hasChildProcessExited(child)) throw new Error('Managed OpenCode lease did not close');
      return;
    }

    const pid = child.pid;
    if (!pid || (process.platform === 'win32' && hasChildProcessExited(child))) {
      await waitForChildProcessClose(child, 250);
      return;
    }

    const signalProcessTree = (signal: NodeJS.Signals) => {
      if (process.platform !== 'win32' && !darwinDirect) {
        try {
          process.kill(-pid, signal);
        } catch {
          void 0;
        }
      }

      try {
        if (!hasChildProcessExited(child)) child.kill(signal);
      } catch {
        void 0;
      }
    };

    if (process.platform === 'win32') {
      await stopOpenCodeByClosingStdin(child, {
        forceKillTree: (treePid: number | undefined) => {
          try {
            spawnSync('taskkill', ['/pid', String(treePid), '/f', '/t'], {
              stdio: 'ignore',
              timeout: 5000,
              windowsHide: true,
            });
          } catch {
            void 0;
          }
        },
      });
      return;
    }

    signalProcessTree('SIGTERM');
    await waitForChildProcessClose(child, 2500);
    signalProcessTree('SIGKILL');

    await waitForChildProcessClose(child, 1000);
  };

  const closeManagedOpenCodeChild = async (child: ChildProcess, darwinLease: boolean, darwinDirect: boolean) => {
    const pid = child?.pid;
    setActiveOpenCodeProxy(null);
    try {
      await terminateChildProcess(child, darwinLease, darwinDirect);
    } finally {
      if (!darwinLease && !darwinDirect && Number.isInteger(pid) && hasChildProcessExited(child)) {
        await managedProcessRegistry?.unregisterManagedProcess(pid, child).catch(() => {
          console.warn(`[lifecycle] could not clear the stopped OpenCode registry record for pid ${pid}`);
        });
      }
    }
  };

  const formatCapturedOutput = ({ stdout, stderr }: { stdout: string; stderr: string }) => {
    const parts = [];
    if (stdout.trim()) {
      parts.push(`stdout:\n${stdout.trim()}`);
    }
    if (stderr.trim()) {
      parts.push(`stderr:\n${stderr.trim()}`);
    }
    return parts.length > 0 ? parts.join('\n\n') : 'No stdout/stderr captured';
  };

  const managedServeArgs = (hostname: string, port: number) => ['serve', ...(process.platform === 'win32' ? ['--stdio'] : []), '--hostname', hostname, '--port', String(port)];

  const createManagedOpenCodeServerProcess = async ({ resolvedBinary, hostname, port, timeout, cwd, env: processEnv, shellEnvKeysCount = 0, attempt }: ManagedOpenCodeServerOptions) => {
    const sourceBinary = (resolvedBinary || process.env.OPENCODE_BINARY || 'opencode').trim() || 'opencode';
    const stdinLease = process.platform === 'win32';
    const darwinStandalone = process.platform === 'darwin' && process.env.OPENCHAMBER_RUNTIME !== 'desktop'
      && !managedProcessRegistry?.supportsRecovery;

    if (process.platform === 'win32' && state.useWslForOpencode) {
      throw new Error('Launching OpenCode through WSL is no longer supported. Install OpenCode natively on Windows and configure opencode.cmd or opencode.exe.');
    }

    const launchSpec = resolveManagedOpenCodeLaunchSpec(sourceBinary);
    const spawnEnv = managedOpenCodeSpawnEnv(processEnv, launchSpec);
    managedProcessEnv = spawnEnv.env;
    setActiveOpenCodeProxy(spawnEnv.proxy);
    const binary = launchSpec?.binary || sourceBinary;
    const launchWrapperType = launchSpec?.binary && launchSpec.wrapperType || null;
    const prefixArgs = launchSpec?.binary && Array.isArray(launchSpec.args) ? launchSpec.args : [];
    const args = [...prefixArgs, ...managedServeArgs(hostname, port)];
    if (launchWrapperType) console.log(`Launching OpenCode via ${launchWrapperType}: ${binary}`);

    state.lastOpenCodeLaunchDiagnostics = describeOpenCodeLaunch({
      sourceBinary, binary, args, cwd, hostname, port, wrapperType: launchWrapperType, shellEnvKeysCount, proxy: spawnEnv.proxy,
    }, processEnv);
    console.log('[OpenCode] Launching managed server', state.lastOpenCodeLaunchDiagnostics);

    const launchFingerprint = managedProcessRegistry?.supportsRecovery ? await managedLaunchFingerprint(binary, args).catch(() => null) : null;
    const darwinLease = darwinStandalone && await canUseDarwinProcessLease({ cwd, env: spawnEnv.env });
    const darwinDirect = darwinStandalone && !darwinLease;
    if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
    const child = darwinLease ? spawnDarwinLeasedProcess(binary, args, { cwd, env: spawnEnv.env }) : spawn(binary, args, {
      cwd,
      env: spawnEnv.env,
      detached: process.platform !== 'win32',
      windowsHide: true,
      stdio: [stdinLease ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    });
    child.stdin?.on('error', () => {});
    let runtimeStderrTail = '';
    let runtimeStderrAttached = false;
    let observedExitCode: number | null = null;
    let observedSignalCode: NodeJS.Signals | null = null;
    let recordedExit = false;
    diagnosticJournal.record('managed launch', { attempt });

    const getManagedProcessSnapshot = () => ({
      pid: child.pid || null,
      exitCode: observedExitCode ?? child.exitCode ?? null,
      signalCode: observedSignalCode ?? child.signalCode ?? null,
      stderrTail: getBoundedTextTail(sanitizeDiagnosticText(runtimeStderrTail), MANAGED_STDERR_TAIL_MAX_BYTES),
    });
    const recordManagedProcessExit = (code: number | null, signal: NodeJS.Signals | null) => {
      if (code !== null && code !== undefined) observedExitCode = code;
      if (signal !== null && signal !== undefined) observedSignalCode = signal;
      state.lastManagedOpenCodeProcess = getManagedProcessSnapshot();
      if (!recordedExit) {
        recordedExit = true;
        diagnosticJournal.record('managed process exited');
      }
    };
    const attachRuntimeStderrCapture = () => {
      if (runtimeStderrAttached) return;
      runtimeStderrAttached = true;
      child.stderr?.on('data', (chunk: Buffer) => {
        runtimeStderrTail = getBoundedTextTail(
          `${runtimeStderrTail}${chunk.toString()}`,
          MANAGED_STDERR_TAIL_MAX_BYTES,
        );
      });
    };
    child.on('exit', recordManagedProcessExit);
    child.on('close', recordManagedProcessExit);

    const registration = managedProcessRegistry?.registerManagedProcess({
      child,
      ownerPid: process.pid,
      port,
      binary,
      runtime: process.env.OPENCHAMBER_RUNTIME || 'web',
      launchFingerprint,
      appVersion: managedAdoption?.appVersion,
      instanceId: managedAdoption?.instanceId,
      callbackUrl: processEnv.OPENCHAMBER_AGENT_TOOL_URL,
      darwinLease,
      darwinDirect,
    }).catch(() => {
      console.warn('[lifecycle] Could not register the managed OpenCode process');
    });

    let closePromise: Promise<void> | null = null;
    const launch = { binary, args: prefixArgs, cwd, env: spawnEnv.env };
    const serverProcess: ManagedOpenCodeProcess = {
      readLaunch: () => launch,
      url: null,
      pid: child.pid || null,
      get exitCode() { return observedExitCode ?? child.exitCode; },
      get signalCode() { return observedSignalCode ?? child.signalCode; },
      get stderrTail() { return getManagedProcessSnapshot().stderrTail; },
      close() {
        if (!closePromise) closePromise = Promise.resolve(registration).then(() => closeManagedOpenCodeChild(child, darwinLease, darwinDirect));
        return closePromise;
      },
    };

    const readiness = new Promise<string | undefined>((resolve, reject) => {
      let stdout = '';
      let stderr = '';
      let done = false;
      const finish = <Value,>(handler: (value: Value) => void, value: Value) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        child.stdout?.off('data', onStdout);
        child.stderr?.off('data', onStderr);
        child.off('exit', onExit);
        child.off('error', onError);
        handler(value);
      };

      const onStdout = (chunk: Buffer) => {
        stdout += chunk.toString();
        const lines = stdout.split('\n');
        for (const line of lines) {
          const match = line.match(/server listening on\s+(https?:\/\/\S+)/)
            ?? line.match(/^\s*\{"url":"(https?:\/\/[^"\s]+)"\}\s*$/);
          if (!match) continue;
          attachRuntimeStderrCapture();
          finish(resolve, match[1]);
          return;
        }
      };

      const onStderr = (chunk: Buffer) => {
        stderr += chunk.toString();
      };

      const onExit = (code: number | null, signal: NodeJS.Signals | null) => {
        const reason = signal ? `signal ${signal}` : `code ${code}`;
        const appBundleHint = process.platform === 'darwin' && /\/OpenCode\.app\/Contents\/MacOS\/(?:OpenCode|opencode-cli)$/i.test(binary)
          ? ' The configured binary appears to point at the macOS desktop app bundle; OpenChamber needs the standalone opencode CLI.'
          : '';
        finish(reject, new Error(`OpenCode process exited before serving with ${reason}. Binary used: ${binary}.${appBundleHint} ${formatCapturedOutput({ stdout, stderr })}`));
      };

      const onError = (error: Error) => {
        finish(reject, error);
      };

      const timer = setTimeout(() => {
        finish(reject, new Error(`Timeout waiting for OpenCode to start after ${timeout}ms`));
      }, timeout);

      child.stdout?.on('data', onStdout);
      child.stderr?.on('data', onStderr);
      child.on('exit', onExit);
      child.on('error', onError);
    }).catch(async (error) => {
      await serverProcess.close();
      if (state.openCodeProcess === serverProcess) {
        state.openCodeProcess = null;
        syncToHmrState();
      }
      throw error;
    });

    state.openCodeProcess = serverProcess;
    syncToHmrState();
    serverProcess.url = await readiness;
    await registration;
    return serverProcess;
  };

  const probeOpenCodeHealthDetailed = async (): Promise<OpenCodeHealthResult> => {
    if (hasChildProcessExited(state.openCodeProcess) || !state.openCodePort || await state.openCodeProcess?.verifyAlive?.() === false) {
      return {
        healthy: false,
        failure: {
          class: 'error',
          detail: 'Managed OpenCode process or port is unavailable',
        },
      };
    }

    try {
      const response = await fetch(buildOpenCodeUrl(OPENCODE_HEALTH_PATH, ''), {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...getOpenCodeAuthHeaders(),
        },
        signal: AbortSignal.timeout(HEALTH_CHECK_TIMEOUT_MS),
      });
      if (!response.ok) {
        return {
          healthy: false,
          failure: {
            class: 'invalid_response',
            detail: response.status === 404
              ? `${OPENCODE_VERSION_REQUIREMENT_DETAIL}: this server has no /api/info, which every 2.x server serves.`
              : `Info endpoint returned HTTP ${response.status ?? 'unknown'}`,
          },
        };
      }
      let body: unknown;
      try {
        body = await response.json();
      } catch {
        return {
          healthy: false,
          failure: {
            class: 'invalid_response',
            detail: 'Info endpoint returned invalid JSON',
          },
        };
      }
      const version = classifyOpenCodeVersion(hasVersion(body) && isString(body.version) ? body.version : undefined);
      if (!version.ok) {
        return {
          healthy: false,
          failure: { class: 'invalid_response', detail: version.detail },
        };
      }
      return { healthy: true, failure: null };
    } catch (error) {
      return {
        healthy: false,
        failure: classifyHealthProbeError(error),
      };
    }
  };

  const isOpenCodeProcessHealthy = async () => (await probeOpenCodeHealthDetailed()).healthy;

  const probeExternalOpenCode = async (port: number, origin: string | null | undefined, { signal }: { signal?: AbortSignal } = {}) => {
    if (!port || port <= 0) {
      return false;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 3000);
    const abortFromCaller = () => controller.abort();
    signal?.addEventListener('abort', abortFromCaller, { once: true });
    if (signal?.aborted) controller.abort();
    const aborted = new Promise<null>((resolve) => {
      controller.signal.addEventListener('abort', () => resolve(null), { once: true });
    });
    try {
      const base = origin ?? `http://127.0.0.1:${port}`;
      const response = await fetch(`${base}${OPENCODE_HEALTH_PATH}`, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          ...getOpenCodeAuthHeaders(),
        },
        signal: controller.signal,
      });
      const info = await Promise.race([readOpenCodeInfo(response), aborted]);
      return !controller.signal.aborted && info !== null && isSupportedOpenCodeVersion(info.version);
    } catch {
      return false;
    } finally {
      clearTimeout(timeout);
      signal?.removeEventListener('abort', abortFromCaller);
    }
  };

  const readUnsupportedExternalOpenCodeVersion = async (port: number, origin: string | null | undefined) => {
    if (!port || port <= 0) return null;
    const version = await readExternalOpenCodeVersion(origin ?? `http://127.0.0.1:${port}`, getOpenCodeAuthHeaders())
      .catch(() => null);
    return version && !isSupportedOpenCodeVersion(version) ? version : null;
  };

  const waitForOpenCodePort = async (timeoutMs = 15000) => {
    if (state.openCodePort !== null) {
      return state.openCodePort;
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 50));
      if (state.openCodePort !== null) {
        return state.openCodePort;
      }
    }

    throw new Error('Timed out waiting for OpenCode port');
  };

  const START_OPEN_CODE_MAX_ATTEMPTS = 2;

  const lastBootstrapError: LifecycleFailure = { cause: null };
  const startRetry = createStartRetrySchedule({ canRestart: (cause) => !isBinaryRejected(cause) && !bootstrapRetryRun && !state.openCodeProcess && !state.isExternalOpenCode && !state.isShuttingDown, restart: () => void restartOpenCode('start-retry').catch(() => {}) });
  let bootstrapRetryRun: Promise<void> | null = null;
  let bootstrapRun: Promise<void> | null = null;
  let externalReadinessTimer: ReturnType<typeof setInterval> | null = null;
  let externalReadinessProbe: AbortController | null = null;

  const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const isBinaryRejected = (cause: unknown) => cause instanceof UnsupportedOpenCodeVersionError || optionalErrorFields(cause)?.code === 'OPENCODE_BINARY_INVALID';

  const prepareManagedLaunch = async () => {
    await applyOpencodeBinaryFromSettings({ strict: true });
    const resolvedBinary = ensureOpencodeCliEnv();
    const launch = resolveManagedOpenCodeLaunchSpec(resolvedBinary);
    const preflight = checkOpenCodeBinary(launch);
    managedPreflight = preflight.then(() => true, () => false);
    return { resolvedBinary, launch, version: await preflight };
  };

  const prepareManagedEnvironment = async (password?: string | null) => {
    let envPath = process.env.PATH;
    if (buildManagedOpenCodePath) {
      envPath = buildManagedOpenCodePath();
    } else if (buildAugmentedPath) {
      envPath = buildAugmentedPath();
    }
    const shellEnv = getManagedOpenCodeShellEnvSnapshot?.() ?? {};
    const managedOpenCodeEnv = await getManagedOpenCodeEnv();
    const userEnvironment = getUserEnvironment();
    const inheritedEnv = overlayEnvironment(dropOverriddenProxyVariables({ ...shellEnv, ...process.env, PATH: envPath }, userEnvironment), userEnvironment);
    delete inheritedEnv.OPENCHAMBER_PLUGIN_KEY_FILE;
    delete inheritedEnv.OPENCHAMBER_PLUGIN_SECRETS_DIR;
    const processEnv = stripAppImageLauncherEnv(stripAppImageArgv0Leak(prepareManagedOpenCodeEnv(assignInjectedEnv(
      { ...inheritedEnv },
      {
        ...managedOpenCodeEnv,
        PATH: inheritedEnv.PATH,
        OPENCODE_PASSWORD: password ?? undefined,
        OPENCODE_SERVER_PASSWORD: password ?? undefined,
      },
    ))));
    if (managedProcessRegistry?.supportsRecovery) assignInjectedEnv(processEnv, { [managedUserEnvironmentKeyList]: managedLaunchEnvironmentKeys(processEnv, userEnvironment) });
    return { processEnv, inheritedEnv, shellEnvKeysCount: Object.keys(shellEnv).length };
  };

  const startOpenCodeOnce = async (attempt: number) => {
    const attemptStartedAt = performance.now();
    let phaseStartedAt = attemptStartedAt;
    recordStartupPerformance('opencode.attempt.start', { attempt });
    const desiredPort = env.ENV_CONFIGURED_OPENCODE_PORT ?? 0;
    const spawnPort = await resolveManagedOpenCodePort(desiredPort, env.ENV_CONFIGURED_OPENCODE_HOSTNAME);
    console.log(desiredPort > 0 ? `Starting OpenCode on requested port ${desiredPort}...` : `Starting OpenCode on allocated port ${spawnPort}...`);
    const { resolvedBinary } = await prepareManagedLaunch();
    recordStartupPerformance('opencode.binary.ready', {
      attempt,
      durationMs: performance.now() - phaseStartedAt,
      totalDurationMs: performance.now() - attemptStartedAt,
    });
    phaseStartedAt = performance.now();
    const password = await ensureLocalOpenCodeServerPassword({ rotateManaged: true });
    const { processEnv, inheritedEnv, shellEnvKeysCount } = await prepareManagedEnvironment(password);
    recordStartupPerformance('opencode.environment.ready', {
      attempt,
      durationMs: performance.now() - phaseStartedAt,
      totalDurationMs: performance.now() - attemptStartedAt,
    });
    phaseStartedAt = performance.now();

    try {
      const topUp = await topUpV1SessionMigration({ env: inheritedEnv, launch: resolveManagedOpenCodeLaunchSpec(resolvedBinary) });
      if (topUp && topUp.status !== 'skipped') {
        console.log('[OpenCode] V1 session migration top-up:', topUp);
      }
    } catch (error) {
      console.warn('[OpenCode] V1 session migration top-up failed:', error instanceof Error ? error.message : error);
    }

    managedProcessEnv = processEnv;

    let serverInstance;
    try {
      if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
      serverInstance = await createManagedOpenCodeServerProcess({
        resolvedBinary,
        attempt,
        hostname: env.ENV_CONFIGURED_OPENCODE_HOSTNAME,
        port: spawnPort,
        timeout: managedStartupTimeoutMs,
        cwd: state.openCodeWorkingDirectory,
        shellEnvKeysCount,
        env: processEnv,
      });

      if (!serverInstance || !serverInstance.url) {
        throw new Error('OpenCode server started but URL is missing');
      }
      recordStartupPerformance('opencode.process.ready', {
        attempt,
        durationMs: performance.now() - phaseStartedAt,
        totalDurationMs: performance.now() - attemptStartedAt,
      });
      phaseStartedAt = performance.now();

      const url = new URL(serverInstance.url);
      const port = parseInt(url.port, 10);
      const prefix = normalizeApiPrefix(url.pathname);

      const ready = await waitForReady(serverInstance.url, 10000);
      if (state.isShuttingDown) throw new Error('OpenCode startup cancelled during shutdown');
      if (ready) {
        state.openCodeBaseUrl = null;
        setOpenCodePort(port);
        setDetectedOpenCodeApiPrefix(prefix);

        state.isOpenCodeReady = true;
        diagnosticJournal.record('managed ready', { attempt });
        state.lastOpenCodeError = null;
        state.openCodeNotReadySince = 0;

        recordStartupPerformance('opencode.health.ready', {
          attempt,
          durationMs: performance.now() - phaseStartedAt,
          totalDurationMs: performance.now() - attemptStartedAt,
          outcome: 'ready',
        });

        return serverInstance;
      }

      throw new Error('Server started but health check failed (timeout)');
    } catch (error) {
      diagnosticJournal.record('managed startup failed', { attempt });
      await serverInstance?.close();
      if (serverInstance && state.openCodeProcess === serverInstance) state.openCodeProcess = null;
      const message = error instanceof Error ? error.message : String(error);
      state.lastOpenCodeError = message;
      state.openCodePort = null;
      syncToHmrState();
      recordStartupPerformance('opencode.attempt.error', {
        attempt,
        totalDurationMs: performance.now() - attemptStartedAt,
        outcome: 'error',
      });
      console.error(`Failed to start OpenCode: ${message}`);
      throw error;
    }
  };

  let adoptedProxy: ReturnType<typeof managedOpenCodeSpawnEnv>['proxy'] | null = null;
  const recoverOpenCodeAtStartup = async (allowAdoption: boolean, signal = orphanSweepSignal()) => {
    if (managedProcessRegistry?.supportsRecovery) return recoverManagedOpenCode({
      registry: managedProcessRegistry, adoption: managedAdoption, env, state, allowAdoption, diagnosticJournal, signal,
      serveArgs: managedServeArgs, setOpenCodePort, setDetectedOpenCodeApiPrefix, syncToHmrState,
      publishEnvironment: (childEnv) => { managedProcessEnv = childEnv; setActiveOpenCodeProxy(adoptedProxy); },
      prepareTarget: async () => {
        const { launch, version } = await prepareManagedLaunch();
        const { processEnv } = await prepareManagedEnvironment();
        const spawnEnv = managedOpenCodeSpawnEnv(processEnv, launch);
        adoptedProxy = spawnEnv.proxy;
        return { launch, version, env: spawnEnv.env };
      },
    });
    try {
      await reapManagedOrphanedProcesses?.({ log: console.log, signal });
    } catch (error) {
      console.warn('[lifecycle] orphan reap failed:', optionalErrorFields(error)?.message ?? error);
    }
    return false;
  };

  const startOpenCode = async () => {
    managedPreflight = null;
    const lastError: LifecycleFailure = { cause: null };
    for (let attempt = 1; attempt <= START_OPEN_CODE_MAX_ATTEMPTS; attempt += 1) {
      try {
        return await startOpenCodeOnce(attempt);
      } catch (error) {
        lastError.cause = error;
        if (state.isShuttingDown || isBinaryRejected(error)) {
          break;
        }
        if (attempt >= START_OPEN_CODE_MAX_ATTEMPTS) {
          break;
        }

        const message = error instanceof Error ? error.message : String(error);
        console.warn(`[OpenCode] Managed server startup failed on attempt ${attempt}/${START_OPEN_CODE_MAX_ATTEMPTS}; retrying: ${message}`);
        state.openCodePort = null;
        state.isOpenCodeReady = false;
        state.openCodeNotReadySince = Date.now();
        syncToHmrState();
        await delay(750 * attempt);
      }
    }

    throw lastError.cause;
  };

  const sharedServiceTarget = () => ({ state, setOpenCodePort, recordDiagnostic: (event: string) => diagnosticJournal.record(event), syncToHmrState, waitForPortRelease, setupProxy: () => state.expressApp && setupProxy(state.expressApp), ensureOpenCodeApiPrefix, onOpenCodeRestarted });

  const skipStartWithoutTarget = env.ENV_SKIP_OPENCODE_START && !env.ENV_EFFECTIVE_PORT;
  const missingSkipStartTarget = 'Skip-start mode requires OPENCODE_HOST or OPENCODE_PORT to identify the external OpenCode server.';

  const restartOpenCode = async (reason = 'managed-restart', { whileStopped }: { whileStopped?: () => Promise<void> } = {}): Promise<boolean> => {
    if (state.isShuttingDown) return false;
    if (skipStartWithoutTarget) throw new Error(missingSkipStartTarget);
    while (state.currentRestartPromise || bootstrapRetryRun || bootstrapRun) {
      if (state.currentRestartPromise && !whileStopped) return state.currentRestartPromise;
      await (state.currentRestartPromise ?? bootstrapRetryRun ?? bootstrapRun)?.catch(() => {});
    }
    if (state.isShuttingDown) return false;
    if (whileStopped && state.isExternalOpenCode) throw new Error('An external OpenCode server cannot be stopped by OpenChamber.');

    const { openCodeProcess: previousProcess, isOpenCodeReady: wasReady, openCodeNotReadySince: previousNotReadySince } = state;
    const whileStoppedError: LifecycleFailure = { cause: null };
    const runWhileStopped = async () => {
      try { await whileStopped?.(); } catch (error) { whileStoppedError.cause = error; }
    };
    state.currentRestartPromise = (async () => {
      managedPreflight = null;
      state.isRestartingOpenCode = true;
      if (!state.isExternalOpenCode) diagnosticJournal.record('managed restart started');
      state.isOpenCodeReady = false;
      state.openCodeNotReadySince = Date.now();
      console.log('Restarting OpenCode process...');

      if (managedProcessRegistry?.supportsRecovery && !state.openCodeProcess && !state.isExternalOpenCode) {
        await recoverOpenCodeAtStartup(false);
      }

      const wantSharedService = !env.ENV_SKIP_OPENCODE_START && !env.ENV_CONFIGURED_OPENCODE_HOST && !env.ENV_EFFECTIVE_PORT && Boolean(await sharedService?.isEnabled());
      const shared = wantSharedService && await attachSupportedSharedService(sharedService, sharedServiceTarget(), { stopManaged: !state.isExternalOpenCode });
      if (shared) { connectedViaSharedService = true; await runWhileStopped(); return shared.replaced; }

      const leavingShared = connectedViaSharedService;
      if (state.isExternalOpenCode && !leavingShared) {
        console.log('Re-probing external OpenCode server...');
        const probePort = state.openCodePort ?? env.ENV_EFFECTIVE_PORT ?? 4096;
        const probeOrigin = state.openCodeBaseUrl ?? env.ENV_CONFIGURED_OPENCODE_HOST?.origin;
        const healthy = await probeExternalOpenCode(probePort, probeOrigin);
        if (!healthy) {
          diagnosticJournal.record('external unavailable');
          state.lastOpenCodeError = `External OpenCode server on port ${probePort} is not responding`;
          console.error(state.lastOpenCodeError);
          throw new Error(state.lastOpenCodeError);
        }
        console.log(`External OpenCode server on port ${probePort} is healthy`);
        state.openCodeBaseUrl = probeOrigin ?? null; setOpenCodePort(probePort); state.isOpenCodeReady = true;
        diagnosticJournal.record('external connected'); state.lastOpenCodeError = null; state.openCodeNotReadySince = 0; syncToHmrState();
        if (state.expressApp) { setupProxy(state.expressApp); ensureOpenCodeApiPrefix(); }
        return false;
      }
      const prevShared = leavingShared ? { origin: state.openCodeBaseUrl, port: state.openCodePort } : null;
      if (leavingShared) {
        connectedViaSharedService = false; state.isExternalOpenCode = false; state.openCodeBaseUrl = null;
        await ensureLocalOpenCodeServerPassword({ rotateManaged: true });
      }

      captureRestartDiagnostics(reason);
      const portToRelease = state.openCodePort;
      if (!leavingShared) {
        if (state.openCodeProcess) {
          console.log('Stopping existing OpenCode process...');
          await state.openCodeProcess.close();
          state.openCodeProcess = null; syncToHmrState();
        }
        if (!(await waitForPortRelease(portToRelease, 5000))) console.warn(`Timed out waiting for OpenCode port ${portToRelease} to be released`);
      }

      await runWhileStopped();

      if (env.ENV_CONFIGURED_OPENCODE_PORT) {
        console.log(`Using OpenCode port from environment: ${env.ENV_CONFIGURED_OPENCODE_PORT}`);
        setOpenCodePort(env.ENV_CONFIGURED_OPENCODE_PORT);
      } else {
        state.openCodePort = null;
        syncToHmrState();
      }

      state.openCodeApiPrefixDetected = true;
      state.openCodeApiPrefix = '';
      if (state.openCodeApiDetectionTimer) {
        clearTimeout(state.openCodeApiDetectionTimer);
        state.openCodeApiDetectionTimer = null;
      }

      state.lastOpenCodeError = null;
      try { state.openCodeProcess = await startOpenCode(); } catch (error) {
        if (prevShared) { await restoreSharedServiceState(sharedService, prevShared, { state, setOpenCodePort, syncToHmrState }); connectedViaSharedService = true; }
        throw error;
      }
      diagnosticJournal.record('managed restart ready');
      syncToHmrState();

      if (state.expressApp) {
        setupProxy(state.expressApp);
        ensureOpenCodeApiPrefix();
      }

      try {
        onOpenCodeRestarted?.();
      } catch (error) {
        console.warn('Failed to rebind event stream after OpenCode restart:', optionalErrorFields(error)?.message ?? error);
      }
      return false;
    })();

    let result: boolean;
    try {
      result = await state.currentRestartPromise;
    } catch (error) {
      if (!state.isExternalOpenCode) diagnosticJournal.record('managed restart failed');
      console.error(`Failed to restart OpenCode: ${errorFields(error).message}`);
      state.lastOpenCodeError = errorFields(error).message;
      if (previousProcess && state.openCodeProcess === previousProcess) {
        state.isOpenCodeReady = wasReady;
        state.openCodeNotReadySince = previousNotReadySince;
      } else if (!env.ENV_EFFECTIVE_PORT) {
        state.openCodePort = null;
      }
      syncToHmrState();
      state.openCodeApiPrefixDetected = true;
      state.openCodeApiPrefix = '';
      startRetry.restartFailed(error);
      throw error;
    } finally {
      state.currentRestartPromise = null;
      state.isRestartingOpenCode = false;
    }
    startRetry.reset();
    if (whileStoppedError.cause) throw whileStoppedError.cause;
    return result;
  };

  const waitForOpenCodeReady = async (timeoutMs = 20000, intervalMs = 400) => {
    if (!state.openCodePort) {
      throw new Error('OpenCode port is not available');
    }

    const deadline = Date.now() + timeoutMs;
    const lastError: LifecycleFailure = { cause: null };

    while (Date.now() < deadline) {
      let timeout: ReturnType<typeof setTimeout> | null = null;
      try {
        const controller = new AbortController();
        timeout = setTimeout(() => controller.abort(), HEALTH_CHECK_TIMEOUT_MS);
        const response = await fetch(buildOpenCodeUrl(OPENCODE_HEALTH_PATH, ''), {
          method: 'GET',
          headers: { Accept: 'application/json', ...getOpenCodeAuthHeaders() },
          signal: controller.signal,
        });
        clearTimeout(timeout);
        timeout = null;

        if (!response.ok) {
          lastError.cause = new Error(`OpenCode info endpoint responded with status ${response.status}`);
          await new Promise((resolve) => setTimeout(resolve, intervalMs));
          continue;
        }

        const info = await readOpenCodeInfo(response);
        if (!info) throw new Error('The server did not identify itself as OpenCode 2.x. OpenChamber requires OpenCode 2.x; if the server runs an older OpenCode, upgrade it.');
        if (!isSupportedOpenCodeVersion(info.version)) throw new UnsupportedOpenCodeVersionError(info.version);
        state.isOpenCodeReady = true;
        state.lastOpenCodeError = null;
        return;
      } catch (error) {
        lastError.cause = error;
      } finally {
        if (timeout) {
          clearTimeout(timeout);
        }
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    if (lastError.cause) {
      state.lastOpenCodeError = errorFields(lastError.cause).message || String(lastError.cause);
      throw lastError.cause;
    }

    const timeoutError = new Error('Timed out waiting for OpenCode to become ready');
    state.lastOpenCodeError = timeoutError.message;
    throw timeoutError;
  };

  const waitForAgentPresence = async (agentName: string, timeoutMs = 15000, intervalMs = 300) => {
    if (!state.openCodePort) {
      throw new Error('OpenCode port is not available');
    }

    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const headers: AgentPresenceHeaders = { Accept: 'application/json', ...getOpenCodeAuthHeaders() };
        const scopedDirectory = await defaultDirectory.get();
        if (scopedDirectory) headers['x-opencode-directory'] = encodeURIComponent(scopedDirectory);
        const response = await fetch(buildOpenCodeUrl('/api/agent'), { method: 'GET', headers });

        if (response.ok) {
          const body: unknown = await response.json();
          const agents: unknown = Array.isArray(body) ? body : hasAgentData(body) ? body.data : undefined;
          if (Array.isArray(agents) && agents.some((agent) => hasAgentId(agent) && agent.id === agentName)) {
            return;
          }
        }
      } catch {
        void 0;
      }

      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }

    throw new Error(`Agent "${agentName}" not available after OpenCode restart`);
  };

  const refreshOpenCodeAfterConfigChange = async (reason: string, options: { agentName?: string } = {}) => {
    const { agentName } = options;
    const wasExternal = state.isExternalOpenCode === true;

    console.log(`Refreshing OpenCode after ${reason}`);
    clearResolvedOpenCodeBinary();
    await applyOpencodeBinaryFromSettings();

    const replaced = await restartOpenCode(reason || 'config-change');
    const external = state.isExternalOpenCode === true;

    try {
      await waitForOpenCodeReady();
      state.isOpenCodeReady = true;
      state.openCodeNotReadySince = 0;

      if (agentName && !external) {
        await waitForAgentPresence(agentName);
      }

      state.isOpenCodeReady = true;
      state.openCodeNotReadySince = 0;
    } catch (error) {
      state.isOpenCodeReady = false;
      state.openCodeNotReadySince = Date.now();
      console.error(`Failed to refresh OpenCode after ${reason}:`, errorFields(error).message);
      throw error;
    }

    const manualRestart = external && wasExternal && !replaced;
    return { reloaded: !manualRestart, external: manualRestart };
  };

  const stopExternalReadinessRecheck = () => {
    externalReadinessProbe?.abort();
    externalReadinessProbe = null;
    if (!externalReadinessTimer) return;
    clearInterval(externalReadinessTimer);
    externalReadinessTimer = null;
  };

  const recheckExternalReadiness = async () => {
    if (state.isShuttingDown || !state.isExternalOpenCode) {
      stopExternalReadinessRecheck();
      return;
    }
    if (state.isOpenCodeReady) {
      stopExternalReadinessRecheck();
      return;
    }
    if (externalReadinessProbe) return;
    const probePort = state.openCodePort ?? env.ENV_EFFECTIVE_PORT;
    if (!probePort) return;
    const probeOrigin = state.openCodeBaseUrl ?? env.ENV_CONFIGURED_OPENCODE_HOST?.origin;
    const endpointBefore = { baseUrl: state.openCodeBaseUrl, port: state.openCodePort };
    const probe = new AbortController();
    externalReadinessProbe = probe;
    let healthy;
    try {
      healthy = await probeExternalOpenCode(probePort, probeOrigin, { signal: probe.signal });
    } finally {
      if (externalReadinessProbe === probe) externalReadinessProbe = null;
    }
    if (!healthy || probe.signal.aborted) return;
    if (
      state.isShuttingDown
      || !state.isExternalOpenCode
      || state.isOpenCodeReady
      || state.openCodeBaseUrl !== endpointBefore.baseUrl
      || state.openCodePort !== endpointBefore.port
    ) {
      stopExternalReadinessRecheck();
      return;
    }
    state.openCodeBaseUrl = probeOrigin ?? null;
    setOpenCodePort(probePort);
    state.isOpenCodeReady = true;
    state.lastOpenCodeError = null;
    state.openCodeNotReadySince = 0;
    diagnosticJournal.record('external connected');
    syncToHmrState();
    stopExternalReadinessRecheck();
  };

  const scheduleExternalReadinessRecheck = () => {
    if (externalReadinessTimer || state.isShuttingDown) return;
    externalReadinessTimer = setInterval(() => {
      void recheckExternalReadiness().catch(() => {});
    }, EXTERNAL_READINESS_RECHECK_MS);
    externalReadinessTimer.unref?.();
  };

  const runBootstrap = async (beginOrphanSweeps?: () => AbortSignal) => {
    while (state.currentRestartPromise) await state.currentRestartPromise.catch(() => {});
    const bootstrapStartedAt = performance.now();
    const bootstrapError: LifecycleFailure = { cause: null };
    let unsupportedExternalVersion = null;
    recordStartupPerformance('opencode.bootstrap.start');
    try {
      syncFromHmrState();
      if (skipStartWithoutTarget) throw new Error(missingSkipStartTarget);

      const alreadyHealthy = await isOpenCodeProcessHealthy();
      const preferSharedService = !alreadyHealthy && !env.ENV_EFFECTIVE_PORT && Boolean(await sharedService?.isEnabled());
      const recoveryStartedAt = performance.now();
      const orphanSignal = beginOrphanSweeps?.();
      const adopted = !alreadyHealthy && await recoverOpenCodeAtStartup(
        !env.ENV_SKIP_OPENCODE_START && !env.ENV_CONFIGURED_OPENCODE_HOST && !preferSharedService,
        orphanSignal,
      );
      recordStartupPerformance('opencode.orphan-reap.ready', {
        durationMs: performance.now() - recoveryStartedAt,
        totalDurationMs: performance.now() - bootstrapStartedAt,
      });
      const markExternalConnected = (message: string) => {
        console.log(message);
        state.openCodeBaseUrl = env.ENV_CONFIGURED_OPENCODE_HOST?.origin ?? null;
        if (env.ENV_EFFECTIVE_PORT) setOpenCodePort(env.ENV_EFFECTIVE_PORT);
        state.isOpenCodeReady = true; state.isExternalOpenCode = true;
        diagnosticJournal.record('external connected');
        state.lastOpenCodeError = null; state.openCodeNotReadySince = 0; syncToHmrState();
      };
      if (adopted) {
        recordStartupPerformance('opencode.health.ready', { outcome: 'ready' });
      } else if (alreadyHealthy) {
        console.log(`[HMR] Reusing existing OpenCode process on port ${state.openCodePort}`);
      } else if (env.ENV_SKIP_OPENCODE_START && env.ENV_EFFECTIVE_PORT) {
        markExternalConnected(`Using external OpenCode server at ${env.ENV_CONFIGURED_OPENCODE_HOST?.origin ?? `http://localhost:${env.ENV_EFFECTIVE_PORT}`} (skip-start mode)`);
      } else if (env.ENV_EFFECTIVE_PORT && await probeExternalOpenCode(env.ENV_EFFECTIVE_PORT, env.ENV_CONFIGURED_OPENCODE_HOST?.origin)) {
        markExternalConnected(`Auto-detected existing OpenCode server at ${env.ENV_CONFIGURED_OPENCODE_HOST?.origin ?? `http://localhost:${env.ENV_EFFECTIVE_PORT}`}`);
      } else if (env.ENV_EFFECTIVE_PORT && (unsupportedExternalVersion = await readUnsupportedExternalOpenCodeVersion(
        env.ENV_EFFECTIVE_PORT,
        env.ENV_CONFIGURED_OPENCODE_HOST?.origin,
      ))) {
        const label = env.ENV_CONFIGURED_OPENCODE_HOST ? env.ENV_CONFIGURED_OPENCODE_HOST.origin : `http://localhost:${env.ENV_EFFECTIVE_PORT}`;
        console.warn(`OpenCode ${unsupportedExternalVersion} at ${label} is not supported by this OpenChamber`);
        state.openCodeBaseUrl = env.ENV_CONFIGURED_OPENCODE_HOST?.origin ?? null;
        setOpenCodePort(env.ENV_EFFECTIVE_PORT);
        state.isExternalOpenCode = true;
        diagnosticJournal.record('external unavailable');
        syncToHmrState();
        throw new UnsupportedOpenCodeVersionError(unsupportedExternalVersion);
      } else if (preferSharedService && await attachSupportedSharedService(sharedService, sharedServiceTarget())) {
        connectedViaSharedService = true;
      } else {
        if (env.ENV_EFFECTIVE_PORT) {
          console.log(`Using OpenCode port from environment: ${env.ENV_EFFECTIVE_PORT}`);
          setOpenCodePort(env.ENV_EFFECTIVE_PORT);
        } else {
          state.openCodePort = null;
          syncToHmrState();
        }

        state.openCodeProcess = await startOpenCode();
        syncToHmrState();
      }
      if (!adopted) {
        await waitForOpenCodePort();
        try {
          await waitForOpenCodeReady();
        } catch (error) {
          bootstrapError.cause = error;
          if (state.isExternalOpenCode) diagnosticJournal.record('external unavailable');
          state.isOpenCodeReady = false;
          console.error(`OpenCode readiness check failed: ${errorFields(error).message}`);
          if (state.isExternalOpenCode) scheduleExternalReadinessRecheck();
        }
      }
    } catch (error) {
      beginOrphanSweeps?.();
      bootstrapError.cause = error;
      console.error(`Failed to start OpenCode: ${errorFields(error).message}`);
      console.log('Continuing without OpenCode integration...');
      state.lastOpenCodeError = errorFields(error).message;
    }
    lastBootstrapError.cause = bootstrapError.cause;
    diagnosticJournal.record(bootstrapError.cause ? 'bootstrap failed' : 'bootstrap ready');
    recordStartupPerformance(
      bootstrapError.cause ? 'opencode.bootstrap.error' : 'opencode.bootstrap.ready',
      {
        totalDurationMs: performance.now() - bootstrapStartedAt,
        outcome: bootstrapError.cause ? 'error' : 'ready',
      },
    );
    if (!bootstrapError.cause) {
      startRetry.reset();
      void warmOpenCodeDirectories();
    }
  };

  const bootstrapOpenCodeAtStartup = (beginOrphanSweeps?: () => AbortSignal) => {
    bootstrapRun ??= runBootstrap(beginOrphanSweeps).finally(() => { bootstrapRun = null; });
    return bootstrapRun;
  };

  const runBootstrapRetry = async (bootstrap: () => Promise<void>, onAlreadyRunning: () => void) => {
    while (state.currentRestartPromise) await state.currentRestartPromise.catch(() => {});
    startRetry.bootstrapRetryStarted();
    if (state.isShuttingDown) return;
    if (state.openCodeProcess) {
      lastBootstrapError.cause = null;
      onAlreadyRunning();
      return;
    }
    bootstrapRetryRun = bootstrap()
      .catch((error) => console.error(`OpenCode startup retry failed: ${optionalErrorFields(error)?.message ?? error}`))
      .finally(() => {
        bootstrapRetryRun = null;
      });
  };

  const scheduleBootstrapRetry = (bootstrap: () => Promise<void>, onAlreadyRunning: () => void) => {
    if (
      !lastBootstrapError.cause
      || skipStartWithoutTarget
      || isBinaryRejected(lastBootstrapError.cause)
      || state.openCodeProcess
      || state.isExternalOpenCode
      || state.isShuttingDown
    ) {
      return false;
    }
    return startRetry.bootstrapFailed(() => void runBootstrapRetry(bootstrap, onAlreadyRunning));
  };

  const defaultDirectory = createDefaultDirectory({ getWarmupDirectories: () => getWarmupDirectories(), noProjectDirectory, now });

  const warmOpenCodeDirectories = async () => {
    const directories = await defaultDirectory.warm();

    const warmedPort = state.openCodePort;
    for (const directory of directories.slice(0, WARMUP_DIRECTORY_LIMIT)) {
      if (!directory) continue;
      if (!state.isOpenCodeReady || state.openCodePort !== warmedPort) return;
      let timeout: ReturnType<typeof setTimeout> | null = null;
      try {
        const controller = new AbortController();
        timeout = setTimeout(() => controller.abort(), WARMUP_REQUEST_TIMEOUT_MS);
        const url = buildOpenCodeUrl('/api/location', '');
        await fetch(url, {
          method: 'GET',
          headers: {
            Accept: 'application/json',
            'x-opencode-directory': encodeURIComponent(directory),
            ...getOpenCodeAuthHeaders(),
          },
          signal: controller.signal,
        });
      } catch {
        void 0;
      } finally {
        if (timeout) clearTimeout(timeout);
      }
    }
  };

  const STALE_BUSY_GRACE_MS = 2 * 60 * 1000;
  let lastUnhealthyWithBusySessionsAt = 0;
  let consecutiveHealthFailures = 0;
  let lastCountedHealthFailureAt = 0;
  let healthProbePromise: Promise<OpenCodeHealthProbeResult> | null = null;
  let healthCheckCyclePromise: Promise<void> | null = null;
  let lastHealthProbeResult: OpenCodeHealthProbeResult | null = null;
  let healthFailureCountIntervalMs = 15_000;

  const resetHealthFailureState = () => {
    consecutiveHealthFailures = 0;
    lastUnhealthyWithBusySessionsAt = 0;
    lastCountedHealthFailureAt = 0;
  };

  const probeOpenCodeHealth = async () => {
    const checkedAt = now();
    if (lastHealthProbeResult && checkedAt - lastHealthProbeResult.at < HEALTH_CHECK_RESULT_CACHE_MS) {
      return lastHealthProbeResult;
    }

    if (healthProbePromise) {
      return healthProbePromise;
    }

    healthProbePromise = probeOpenCodeHealthDetailed()
      .then((result) => {
        lastHealthProbeResult = { at: now(), ...result };
        return lastHealthProbeResult;
      })
      .finally(() => {
        healthProbePromise = null;
      });

    return healthProbePromise;
  };

  const shouldSkipRestartForBusySessions = () => {
    const activeCount = getActiveSessionCount();
    if (activeCount === 0) {
      lastUnhealthyWithBusySessionsAt = 0;
      return { skip: false, staleBusy: false };
    }

    const checkedAt = now();
    if (!lastUnhealthyWithBusySessionsAt) {
      lastUnhealthyWithBusySessionsAt = checkedAt;
      return { skip: true, staleBusy: false };
    }

    if (checkedAt - lastUnhealthyWithBusySessionsAt >= STALE_BUSY_GRACE_MS) {
      console.warn(
        `[lifecycle] OpenCode unhealthy with ${activeCount} busy session(s) for > 2 min — forcing restart`
      );
      lastUnhealthyWithBusySessionsAt = 0;
      return { skip: false, staleBusy: true };
    }

    return { skip: true, staleBusy: false };
  };

  const runHealthCheckCycle = async (source: string) => {
    if (!state.openCodeProcess || state.isShuttingDown || state.isRestartingOpenCode) return;
    if (healthCheckCyclePromise) return healthCheckCyclePromise;

    healthCheckCyclePromise = (async () => {
      const healthResult = await probeOpenCodeHealth();
      if (!healthResult.healthy) {
        if (!isManagedOpenCodeProcessAlive(state.openCodeProcess)) {
          console.log(`[lifecycle] ${source} health check: OpenCode process exited, restarting...`);
          consecutiveHealthFailures = 0;
          lastHealthProbeResult = null;
          await restartOpenCode(`${source}-process-exited`);
          return;
        }
        const checkedAt = now();
        if (lastCountedHealthFailureAt && checkedAt - lastCountedHealthFailureAt < healthFailureCountIntervalMs) {
          return;
        }
        lastCountedHealthFailureAt = checkedAt;
        consecutiveHealthFailures += 1;
        const healthFailure = healthResult.failure || {
          class: 'error',
          detail: 'Health check failed without diagnostic detail',
        };
        state.lastOpenCodeHealthFailure = {
          class: healthFailure.class,
          detail: healthFailure.detail,
          at: new Date(checkedAt).toISOString(),
          source,
        };
        diagnosticJournal.record('health failed', { failureClass: healthFailure.class });
        console.warn(
          `[lifecycle] ${source} health check failed (${consecutiveHealthFailures}/${HEALTH_CHECK_MAX_CONSECUTIVE_FAILURES}) class=${healthFailure.class}`
        );
        if (consecutiveHealthFailures < HEALTH_CHECK_MAX_CONSECUTIVE_FAILURES) return;
        const busyDecision = shouldSkipRestartForBusySessions();
        if (busyDecision.skip) return;
        console.log(`[lifecycle] ${source} health check failure threshold reached, restarting OpenCode...`);
        consecutiveHealthFailures = 0;
        lastHealthProbeResult = null;
        await restartOpenCode(
          busyDecision.staleBusy
            ? `${source}-stale-busy-health-failure`
            : `${source}-health-failure`,
        );
      } else {
        if (consecutiveHealthFailures) diagnosticJournal.record('health recovered');
        resetHealthFailureState();
      }
    })().finally(() => {
      healthCheckCyclePromise = null;
    });

    return healthCheckCyclePromise;
  };

  const triggerHealthCheck = async () => {
    try {
      await runHealthCheckCycle('immediate');
    } catch (error) {
      console.error(`[lifecycle] immediate health check error: ${errorFields(error).message}`);
    }
  };

  const startHealthMonitoring = (healthCheckIntervalMs: number) => {
    if (state.healthCheckInterval) {
      clearInterval(state.healthCheckInterval);
    }

    const effectiveIntervalMs = HEALTH_CHECK_INTERVAL_OVERRIDE_MS || healthCheckIntervalMs;
    healthFailureCountIntervalMs = effectiveIntervalMs;

    state.healthCheckInterval = setInterval(async () => {
      try {
        await runHealthCheckCycle('periodic');
      } catch (error) {
        console.error(`Health check error: ${errorFields(error).message}`);
      }
    }, effectiveIntervalMs);
  };

  return {
    isConnectedViaSharedService: () => connectedViaSharedService,
    sharesLocalFilesystem: () => sharesLocalFilesystem(state, connectedViaSharedService, env.ENV_SKIP_OPENCODE_START),
    getManagedOpenCodeProcessEnv: () => (state.isExternalOpenCode ? null : managedProcessEnv),
    getManagedOpenCodeLaunch: () => readManagedLaunch(state),
    getDefaultOpenCodeDirectory: defaultDirectory.get,
    noteCurrentDirectory: defaultDirectory.note,
    getManagedOpenCodePreflight: () => readManagedPreflight(state, () => managedPreflight),
    startOpenCode,
    restartOpenCode,
    waitForOpenCodeReady,
    waitForAgentPresence,
    refreshOpenCodeAfterConfigChange,
    bootstrapOpenCodeAtStartup,
    scheduleBootstrapRetry,
    startHealthMonitoring,
    triggerHealthCheck,
    waitForPortRelease,
  };
};
