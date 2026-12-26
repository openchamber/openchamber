import { installOpenCodeV2, supportsOpenCodeV2Install } from '../../web/server/lib/opencode/v2-install.js';
import { describeOpenCodeCompatibility, readOpenCodeCliVersion, isSupportedOpenCodeVersion, type OpenCodeCompatibility } from '../../web/server/lib/opencode/compatibility.js';
import * as vscode from 'vscode';
import * as os from 'os';
import * as path from 'path';
import * as fs from 'fs';
import { execFile, spawnSync } from 'child_process';
import { createHash, randomBytes } from 'crypto';
import { normalizeWindowsDriveLetter } from './pathUtils';
import { resolveWorkingDirectoryChange } from './workingDirectoryChange';
import { createManagedProcessRegistry, type ManagedProcessRegistry } from './opencodeProcessRegistry';
import { checkOpenCodeFileWatching } from '../../web/server/lib/opencode/launch-notices.js';
import { prepareManagedOpenCodeEnv, withManagedOpenCodeProxy } from '../../web/server/lib/opencode/managed-opencode-env.js';
import { assignInjectedEnv } from './injected-env';
import { checkOpenCodeVersionOutput } from './opencodeVersion';
import { isSameOpenCodeServer } from './opencodeServiceUrl';
import { runOpenCodeCliUpgrade } from '../../web/server/lib/opencode/cli-upgrade.js';
import { allocateManagedOpenCodePort, spawnManagedOpenCodeProcess } from './managed-opencode-process';
import { isExecutable, isMacOpenCodeAppBundlePath } from './opencodeCliDiscovery';
import { readMachineSetting } from './machine-settings';
import { applyPluginSwitchPolicies } from './plugin-switches';
import { probeExternalOpenCode, waitForManagedOpenCodeReadiness } from './opencode-ready';
import { promisify } from 'node:util';
import { createOpenCodeEnvRuntime } from '../../web/server/lib/opencode/env-runtime.js';
import { resolveServiceCliBinary } from '../../web/server/lib/opencode/shared-service.js';
import { connectSharedOpenCodeService, type SharedOpenCodeConnection } from './sharedOpenCodeService';
import { readOpenChamberSettings, readPinnedOpencodeBinary, resolveOpencodeCliPath, stripWrappingQuotes, validateConfiguredOpencodeBinaryForManagedStart } from './opencodeCliSettings';

const t = vscode.l10n.t;

const READY_CHECK_TIMEOUT_MS = 30000;
const WINDOWS_OPENCODE_STDIN_SHUTDOWN_GRACE_MS = 3000;
const execute = promisify(execFile);

let managerOutputChannel: vscode.OutputChannel | null = null;

function getManagerOutputChannel(): vscode.OutputChannel {
  if (!managerOutputChannel) {
    managerOutputChannel = vscode.window.createOutputChannel('OpenChamberManager');
  }
  return managerOutputChannel;
}
export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'error';

type OpenCodeDebugInfo = {
  mode: 'managed' | 'external' | 'shared';
  status: ConnectionStatus;
  lastError?: string;
  workingDirectory: string;
  cliAvailable: boolean;
  cliPath: string | null;
  configuredApiUrl: string | null;
  configuredPort: number | null;
  detectedPort: number | null;
  apiPrefix: string;
  apiPrefixDetected: boolean;
  startCount: number;
  restartCount: number;
  lastStartAt: number | null;
  lastConnectedAt: number | null;
  lastExitCode: number | null;
  serverUrl: string | null;
  lastReadyElapsedMs: number | null;
  lastReadyAttempts: number | null;
  lastStartAttempts: number | null;
  version: string | null;
  secureConnection: boolean;
  authSource: 'user-env' | 'generated' | 'rotated' | 'shared-service' | null;
};

type SetWorkingDirectoryResult =
  | { success: true; path: string }
  | { success: false; error: string };

export interface OpenCodeManager {
  start(workdir?: string): Promise<void>;
  stop(): Promise<void>;
  restart(): Promise<boolean>;
  probeHealth(): Promise<boolean>;
  refreshPluginSwitches(): Promise<{ updated: boolean; requiresManualRestart: boolean }>;
  upgradeCli(): Promise<void>;
  installV2(): Promise<void>;
  getCompatibility(): Promise<OpenCodeCompatibility>;
  setWorkingDirectory(path: string): Promise<SetWorkingDirectoryResult>;
  getStatus(): ConnectionStatus;
  getApiUrl(): string | null;
  getOpenCodeAuthHeaders(apiUrl?: string): Record<string, string>;
  getManagedLaunchEnvironment(): NodeJS.ProcessEnv | null;
  getWorkingDirectory(): string;
  isCliAvailable(): boolean;
  getDebugInfo(): OpenCodeDebugInfo;
  onStatusChange(callback: (status: ConnectionStatus, error?: string) => void): vscode.Disposable;
}

function generateSecureOpenCodePassword(): string {
  return randomBytes(32)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function buildOpenCodeAuthHeader(password: string): string {
  return `Basic ${Buffer.from(`opencode:${password}`, 'utf8').toString('base64')}`;
}

function readEnvOpenCodePassword(): string {
  return (process.env.OPENCODE_PASSWORD || '').trim() || (process.env.OPENCODE_SERVER_PASSWORD || '').trim();
}

function isValidOpenCodePassword(password: string): boolean {
  return typeof password === 'string' && password.trim().length > 0;
}

function resolvePortFromUrl(url: string): number | null {
  try {
    const parsed = new URL(url);
    return parsed.port ? parseInt(parsed.port, 10) : null;
  } catch {
    return null;
  }
}

function resolveWindowsLaunchSpec(binary: string, args: string[]): { binary: string; args: string[] } {
  if (process.platform !== 'win32') {
    return { binary, args };
  }
  const trimmed = (binary || '').trim();
  const ext = path.extname(trimmed).toLowerCase();
  const isBatchShim = ext === '.cmd' || ext === '.bat';
  const isBareName = !ext && !trimmed.includes('\\') && !trimmed.includes('/');
  if (!isBatchShim && !isBareName) {
    return { binary: trimmed, args };
  }
  return {
    binary: process.env.ComSpec || 'cmd.exe',
    args: ['/d', '/s', '/c', 'call', trimmed, ...args],
  };
}

function appendToPath(dir: string) {
  const trimmed = (dir || '').trim();
  if (!trimmed) return;
  const current = process.env.PATH || '';
  const parts = current.split(path.delimiter).filter(Boolean);
  if (parts.includes(trimmed)) return;
  process.env.PATH = [trimmed, ...parts].join(path.delimiter);
}

function assertSupportedOpenCodeBinary(binary: string): void {
  const launch = resolveWindowsLaunchSpec(binary, ['--version']);
  const result = spawnSync(launch.binary, launch.args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 15000,
    windowsHide: true,
  });
  if (result.error) {
    throw result.error;
  }
  const output = `${result.stdout || ''}\n${result.stderr || ''}`;
  const check = checkOpenCodeVersionOutput(output);
  if (!check.supported) {
    throw new Error(check.reason);
  }
  getManagerOutputChannel().appendLine(`OpenCode CLI version check passed: ${check.version} (${binary})`);
}

async function runOpenCodeServiceCommand(binary: string, args: string[], signal: AbortSignal): Promise<string | null> {
  const launch = resolveWindowsLaunchSpec(binary, ['service', ...args]);
  try {
    const { stdout } = await execute(launch.binary, launch.args, { signal, timeout: 10000, encoding: 'utf8', windowsHide: true });
    return stdout.trim() || null;
  } catch {
    return null;
  }
}

async function readOpenCodeServicePassword(apiUrl: string, signal: AbortSignal): Promise<string | null> {
  const binary = resolveOpencodeCliPath();
  if (!binary) return null;
  const serviceUrl = await runOpenCodeServiceCommand(binary, ['status'], signal);
  if (!serviceUrl || !isSameOpenCodeServer(serviceUrl, apiUrl)) return null;
  const password = await runOpenCodeServiceCommand(binary, ['get', 'password'], signal);
  return password && isValidOpenCodePassword(password) ? password : null;
}

function spawnManagedOpenCodeServer(
  registry: ManagedProcessRegistry,
  workingDirectory: string,
  port: number,
  timeoutMs: number,
  signal: AbortSignal,
  env: NodeJS.ProcessEnv,
) {
  const binary = stripWrappingQuotes(process.env.OPENCODE_BINARY || 'opencode') || 'opencode';
  assertSupportedOpenCodeBinary(binary);
  const stdinLease = process.platform === 'win32';
  const launch = resolveWindowsLaunchSpec(binary, ['serve', ...(stdinLease ? ['--stdio'] : []), '--hostname', '127.0.0.1', '--port', String(port)]);
  return spawnManagedOpenCodeProcess(launch.binary, launch.args, {
    registry,
    cwd: workingDirectory,
    env,
    port, timeoutMs, signal, sourceBinary: binary,
    stdinLeaseGraceMs: stdinLease ? WINDOWS_OPENCODE_STDIN_SHUTDOWN_GRACE_MS : undefined,
    appBundleHint: isMacOpenCodeAppBundlePath(binary)
      ? ' The configured binary points at the macOS desktop app bundle; OpenChamber needs the standalone opencode CLI.'
      : '',
  });
}

export function createOpenCodeManager(
  context: Pick<vscode.ExtensionContext, 'globalStorageUri' | 'extensionMode' | 'extensionPath'>,
): OpenCodeManager {
  let server: Awaited<ReturnType<typeof spawnManagedOpenCodeServer>> | null = null;
  let serverEnv: NodeJS.ProcessEnv | null = null;
  let startupAbort: AbortController | null = null;
  let lifecycleRevision = 0;
  let reapedOrphansOnce = false;
  let managedApiUrlOverride: string | null = null;
  let managedPassword: string | null = null;
  let managedPasswordSource: 'user-env' | 'generated' | 'rotated' | null = null;
  let userOwnsOpenCodeConfig = false;
  let servicePassword: string | null = null;
  let sharedConnection: SharedOpenCodeConnection | null = null;
  const userProvidedEnvPassword = (() => {
    const normalized = readEnvOpenCodePassword();
    return isValidOpenCodePassword(normalized) ? normalized : null;
  })();
  let status: ConnectionStatus = 'disconnected';
  let lastError: string | undefined;
  const listeners = new Set<(status: ConnectionStatus, error?: string) => void>();
  const workspaceDirectory = (): string =>
    normalizeWindowsDriveLetter(vscode.workspace.workspaceFolders?.[0]?.uri.fsPath || os.homedir());
  const serverWorkingDirectory = (): string => normalizeWindowsDriveLetter(context.globalStorageUri.fsPath);
  const registryScope = vscode.ExtensionMode && context.extensionMode === vscode.ExtensionMode.Development
    ? `vscode-dev-${createHash('sha256').update(context.extensionPath).digest('hex')}`
    : 'vscode';
  const registry = createManagedProcessRegistry({
    directory: path.join(process.env.OPENCHAMBER_DATA_DIR?.trim() || serverWorkingDirectory(), 'managed-opencode', registryScope),
  });
  let workingDirectory: string = workspaceDirectory();
  let startCount = 0;
  let restartCount = 0;
  let installInFlight: Promise<void> | null = null;
  let lastStartAt: number | null = null;
  let lastConnectedAt: number | null = null;
  let lastExitCode: number | null = null;
  let lastReadyElapsedMs: number | null = null;
  let lastReadyAttempts: number | null = null;
  let lastStartAttempts: number | null = null;
  let version: string | null = null;

  let detectedPort: number | null = null;
  let cliMissing = false;
  let cliPath: string | null = null;

  let pendingOperation: Promise<unknown> | null = null;
  let externalProbe: { controller: AbortController; result: Promise<boolean> } | null = null;

  const configuredApiUrl = readMachineSetting('apiUrl');
  const useConfiguredUrl = configuredApiUrl && configuredApiUrl.trim().length > 0;
  const mode = useConfiguredUrl ? 'external' : readMachineSetting('useSharedOpenCodeService') === true ? 'shared' : 'managed';

  let configuredPort: number | null = null;
  if (useConfiguredUrl) {
    try {
      const parsed = new URL(configuredApiUrl);
      if (parsed.port) {
        configuredPort = parseInt(parsed.port, 10);
      }
    } catch {
      // Invalid URL
    }
  }

  const setStatus = (newStatus: ConnectionStatus, error?: string) => {
    if (status !== newStatus || lastError !== error) {
      status = newStatus;
      lastError = error;
      if (newStatus === 'connected') {
        lastConnectedAt = Date.now();
      }
      listeners.forEach(cb => cb(status, error));
    }
  };

  const getApiUrl = (): string | null => {
    if (useConfiguredUrl && configuredApiUrl) {
      return configuredApiUrl.replace(/\/+$/, '');
    }
    if (mode === 'shared') return sharedConnection?.url ?? null;
    if (server?.exited) return null;
    if (managedApiUrlOverride) {
      return managedApiUrlOverride.replace(/\/+$/, '');
    }
    if (server?.url) {
      return server.url.replace(/\/+$/, '');
    }
    if (detectedPort) {
      return `http://127.0.0.1:${detectedPort}`;
    }
    return null;
  };

  const getOpenCodeAuthHeaders = (apiUrl?: string): Record<string, string> => {
    if (mode === 'shared') {
      return sharedConnection && (apiUrl === undefined || apiUrl === sharedConnection.url) ? sharedConnection.authHeaders : {};
    }
    const password = (managedPassword || userProvidedEnvPassword || readEnvOpenCodePassword() || servicePassword || '').trim();
    if (!password) {
      return {};
    }
    return { Authorization: buildOpenCodeAuthHeader(password) };
  };

  const connectSharedService = async (signal: AbortSignal, startIfMissing = false): Promise<boolean> => {
    const previous = sharedConnection;
    try {
      const next = await connectSharedOpenCodeService(signal, startIfMissing ? () => {
        const binary = resolveServiceCliBinary(validateConfiguredOpencodeBinaryForManagedStart() || resolveOpencodeCliPath(), {});
        if (!binary) return null;
        const launch = createOpenCodeEnvRuntime({
          state: {},
          normalizeDirectoryPath: normalizeWindowsDriveLetter,
          readSettingsFromDiskMigrated: async () => readOpenChamberSettings(),
        }).resolveManagedOpenCodeLaunchSpec(binary, { allowBundled: false });
        if (launch.wrapperType === 'cmd-wrapper') {
          const sibling = path.join(path.dirname(binary), 'opencode.exe');
          if (/\.(cmd|bat)$/i.test(binary) && isExecutable(sibling)
            && /^\s*@?echo off[^\S\r\n]*\r?\n\s*@?"%~dp0opencode\.exe"[^\S\r\n]+%\*\s*$/i.test(fs.readFileSync(binary, 'utf8'))) {
            return { binary: sibling, args: [] };
          }
          throw new Error('Set openchamber.opencodeBinary to a standalone OpenCode executable to start the shared service.');
        }
        cliPath = binary;
        return launch;
      } : undefined);
      signal.throwIfAborted();
      if (!next) {
        sharedConnection = null;
        detectedPort = null;
        version = null;
        setStatus('error', lastError ?? t('OpenChamber: OpenCode is not ready'));
        return false;
      }
      version = next.version;
      if (!isSupportedOpenCodeVersion(version)) {
        sharedConnection = null;
        detectedPort = null;
        setStatus('error', t('Failed to start OpenCode: {0}', `The shared service runs unsupported OpenCode ${version}.`));
        return false;
      }
      if (previous && (previous.url !== next.url || previous.authHeaders.Authorization !== next.authHeaders.Authorization)) {
        sharedConnection = null;
        setStatus('disconnected');
      }
      sharedConnection = next;
      detectedPort = resolvePortFromUrl(next.url);
      setStatus('connected');
      return true;
    } catch (error) {
      if (signal.aborted) return false;
      sharedConnection = null;
      detectedPort = null;
      version = null;
      setStatus('error', t('Failed to start OpenCode: {0}', error instanceof Error ? error.message : String(error)));
      return false;
    }
  };

  function probeHealth(): Promise<boolean> {
    if (status === 'disconnected' || startupAbort || (mode === 'managed' && (!managedApiUrlOverride || server?.exited))) {
      return Promise.resolve(status === 'connected');
    }
    if (externalProbe) return externalProbe.result;
    const controller = new AbortController();
    const refreshServiceAuth = async (signal: AbortSignal) => {
      if (userProvidedEnvPassword || readEnvOpenCodePassword()) return null;
      const password = await readOpenCodeServicePassword(configuredApiUrl, signal);
      if (signal.aborted || !password || password === servicePassword) return null;
      servicePassword = password;
      return getOpenCodeAuthHeaders();
    };
    const running = server;
    const probe = mode === 'shared' ? connectSharedService(controller.signal)
      : probeExternalOpenCode(managedApiUrlOverride ?? configuredApiUrl, getOpenCodeAuthHeaders(), controller.signal, refreshServiceAuth)
      .then((detectedVersion) => {
        if (controller.signal.aborted || server !== running || running?.exited) return false;
        version = detectedVersion;
        if (detectedVersion && isSupportedOpenCodeVersion(detectedVersion)) setStatus('connected');
        else setStatus('error', detectedVersion ? t('OpenChamber: OpenCode is not ready') : undefined);
        return detectedVersion !== null;
      });
    const result = probe.finally(() => {
      if (externalProbe?.controller === controller) externalProbe = null;
    });
    externalProbe = { controller, result };
    return result;
  }

  const setManagedPasswordState = (
    password: string,
    source: 'user-env' | 'generated' | 'rotated'
  ): string => {
    const normalized = password.trim();
    managedPassword = normalized;
    managedPasswordSource = source;
    assignInjectedEnv(process.env, {
      OPENCODE_PASSWORD: normalized,
      OPENCODE_SERVER_PASSWORD: normalized,
    });
    return normalized;
  };

  const ensureManagedOpenCodeServerPassword = async ({ rotateManaged = false }: { rotateManaged?: boolean } = {}): Promise<string> => {
    if (userProvidedEnvPassword) {
      return setManagedPasswordState(userProvidedEnvPassword, 'user-env');
    }

    if (rotateManaged) {
      return setManagedPasswordState(generateSecureOpenCodePassword(), 'rotated');
    }

    if (managedPassword && isValidOpenCodePassword(managedPassword)) {
      return setManagedPasswordState(
        managedPassword,
        managedPasswordSource || 'generated'
      );
    }

    return setManagedPasswordState(generateSecureOpenCodePassword(), 'generated');
  };

  async function startInternal(
    workdir?: string,
    options: { rotateManaged?: boolean } = {}
  ): Promise<void> {
    startCount += 1;
    setStatus('connecting');
    lastStartAt = Date.now();
    lastStartAttempts = startCount;

    if (typeof workdir === 'string' && workdir.trim().length > 0) {
      workingDirectory = normalizeWindowsDriveLetter(workdir.trim());
    } else {
      workingDirectory = workspaceDirectory();
    }

    if (useConfiguredUrl && configuredApiUrl) {
      await probeHealth();
      return;
    }

    if (server && !server.exited) {
      await probeHealth();
      return;
    }

    const startup = new AbortController();
    startupAbort = startup;
    if (server) await stopInternal();

    if (mode === 'shared') {
      try {
        await connectSharedService(startup.signal, true);
      } finally {
        if (startupAbort === startup) startupAbort = null;
      }
      return;
    }

    setStatus('connecting');
    cliMissing = false;
    cliPath = null;

    detectedPort = null;
    lastExitCode = null;
    managedApiUrlOverride = null;

    try {
      if (!reapedOrphansOnce) {
        try {
          const { reaped } = await registry.reapOrphanedProcesses({ log: (msg) => console.log(msg), signal: startup.signal });
          if (reaped > 0) console.log(`[opencode] startup reaped ${reaped} orphaned process(es)`);
        } catch (error) {
          startup.signal.throwIfAborted();
          console.warn('[opencode] orphan reap failed:', error instanceof Error ? error.message : error);
        }
        startup.signal.throwIfAborted();
        reapedOrphansOnce = true;
      }

      const configuredCli = validateConfiguredOpencodeBinaryForManagedStart();
      if (configuredCli) {
        cliPath = configuredCli;
        appendToPath(path.dirname(configuredCli));
        process.env.OPENCODE_BINARY = configuredCli;
      }

      const resolvedCli = configuredCli || resolveOpencodeCliPath();
      if (resolvedCli) {
        cliPath = resolvedCli;
        appendToPath(path.dirname(resolvedCli));
        process.env.OPENCODE_BINARY = resolvedCli;
      }

      await ensureManagedOpenCodeServerPassword({
        rotateManaged: options.rotateManaged === true,
      });

      const serverCwd = serverWorkingDirectory();
      startup.signal.throwIfAborted();
      fs.mkdirSync(serverCwd, { recursive: true });
      const port = await allocateManagedOpenCodePort();
      startup.signal.throwIfAborted();
      userOwnsOpenCodeConfig = (process.env.OPENCODE_CONFIG ?? '').trim().length > 0;
      serverEnv = withManagedOpenCodeProxy(prepareManagedOpenCodeEnv({ ...process.env }));
      Object.assign(serverEnv, await checkOpenCodeFileWatching(serverEnv, null));
      applyPluginSwitchPolicies(serverEnv, serverWorkingDirectory(), { userOwnsConfig: userOwnsOpenCodeConfig });
      server = await spawnManagedOpenCodeServer(registry, serverCwd, port, READY_CHECK_TIMEOUT_MS, startup.signal, serverEnv);
      await server.ready;

      if (server && server.url) {
        const ready = await waitForManagedOpenCodeReadiness(server.url, READY_CHECK_TIMEOUT_MS, getOpenCodeAuthHeaders(), startup.signal);
        startup.signal.throwIfAborted();
        lastReadyElapsedMs = ready.elapsedMs;
        lastReadyAttempts = ready.attempts;
        if (ready.ok) {
          managedApiUrlOverride = ready.baseUrl;
          detectedPort = resolvePortFromUrl(ready.baseUrl);
          version = ready.version;
          setStatus('connected');
          const running = server;
          void running.unexpectedExit.then((exit) => {
            if (!exit || server !== running) return;
            lastExitCode = exit.code;
            setStatus('error');
          });
        } else {
          throw new Error('Server started but health check failed');
        }
      } else {
        throw new Error('Server started but URL is missing');
      }
    } catch (err) {
      await server?.close();
      server = null;
      if (startup.signal.aborted) {
        setStatus('disconnected');
        return;
      }
      const message = err instanceof Error ? err.message : String(err);

      if (message.includes('ENOENT') || message.includes('spawn opencode')) {
        cliMissing = true;
        if (!cliPath) {
          cliPath = resolveOpencodeCliPath();
        }
        const moreInfoLabel = t('More Info');
        setStatus('error', t('OpenCode CLI not found. Install it and ensure it\'s in PATH.'));
        vscode.window.showErrorMessage(
          t('OpenCode CLI not found. Please install it and ensure it\'s in PATH.'),
          moreInfoLabel
        ).then(selection => {
          if (selection === moreInfoLabel) {
            vscode.env.openExternal(vscode.Uri.parse('https://github.com/anomalyco/opencode'));
          }
        });
      } else {
        setStatus('error', t('Failed to start OpenCode: {0}', message));
      }
    } finally {
      if (startupAbort === startup) startupAbort = null;
    }
  }

  async function stopInternal(): Promise<void> {
    externalProbe?.controller.abort();
    externalProbe = null;
    if (server) {
      await server.close();
      server = null;
    }

    managedApiUrlOverride = null;
    sharedConnection = null;
    detectedPort = null;
    version = null;
    setStatus('disconnected');
  }

  async function restartInternal(revision: number): Promise<void> {
    restartCount += 1;
    const restartDirectory = workingDirectory;
    await stopInternal();
    await new Promise(r => setTimeout(r, 250));
    if (revision !== lifecycleRevision) return;
    await startInternal(restartDirectory, { rotateManaged: true });
  }

  async function enqueueOperation<T>(operation: () => Promise<T>): Promise<T> {
    const pending = (pendingOperation ?? Promise.resolve()).catch(() => {}).then(operation);
    pendingOperation = pending;
    try {
      return await pending;
    } finally {
      if (pendingOperation === pending) pendingOperation = null;
    }
  }

  function start(workdir?: string): Promise<void> {
    const revision = lifecycleRevision;
    return enqueueOperation(async () => {
      if (revision !== lifecycleRevision) return;
      lastStartAttempts = 1;
      await startInternal(workdir, { rotateManaged: true });
    });
  }

  function stop(): Promise<void> {
    lifecycleRevision += 1;
    startupAbort?.abort();
    externalProbe?.controller.abort();
    return enqueueOperation(stopInternal);
  }

  function restart(): Promise<boolean> {
    const revision = lifecycleRevision;
    return enqueueOperation(async (): Promise<boolean> => {
      if (revision !== lifecycleRevision) return false;
      lastStartAttempts = 1;
      await restartInternal(revision);
      return revision === lifecycleRevision && status === 'connected';
    });
  }

  async function setWorkingDirectory(newPath: string): Promise<SetWorkingDirectoryResult> {
    const trimmed = newPath.trim();
    if (!trimmed) {
      return { success: false, error: 'path not found' };
    }

    let stat;
    try {
      stat = await fs.promises.stat(trimmed);
    } catch {
      return { success: false, error: 'path not found' };
    }
    if (!stat.isDirectory()) {
      return { success: false, error: 'path not found' };
    }

    const change = resolveWorkingDirectoryChange(workingDirectory, trimmed);
    if (!change.changed) {
      return { success: true, path: change.path };
    }

    workingDirectory = change.path;
    return { success: true, path: change.path };
  }

  return {
    start,
    stop,
    restart,
    probeHealth,
    getCompatibility: async () => {
      if (mode !== 'managed') {
        await probeHealth();
        return describeOpenCodeCompatibility(version, 'external', false);
      }
      const binary = cliPath || resolveOpencodeCliPath();
      const detected = binary ? await readOpenCodeCliVersion(resolveWindowsLaunchSpec(binary, []), { env: process.env }).catch(() => null) : null;
      return describeOpenCodeCompatibility(detected, 'managed', supportsOpenCodeV2Install() && !readPinnedOpencodeBinary(), binary || null);
    },
    installV2: () => {
      if (installInFlight) return installInFlight;
      const revision = lifecycleRevision;
      installInFlight = enqueueOperation(async () => {
        if (revision !== lifecycleRevision) throw new Error('OpenCode installation was cancelled.');
        if (mode !== 'managed' || !supportsOpenCodeV2Install() || readPinnedOpencodeBinary()) throw new Error('Automatic OpenCode v2 installation is unavailable for this runtime.');
        const previousBinary = cliPath || resolveOpencodeCliPath();
        const previousVersion = previousBinary
          ? await readOpenCodeCliVersion(resolveWindowsLaunchSpec(previousBinary, []), { env: process.env })
          : null;
        if (!describeOpenCodeCompatibility(previousVersion, 'managed', true).canInstall) {
          throw new Error('Automatic OpenCode v2 installation is unavailable for this runtime.');
        }
        const binary = await installOpenCodeV2();
        if (revision !== lifecycleRevision) throw new Error('OpenCode installation was cancelled.');
        const config = vscode.workspace.getConfiguration('openchamber');
        const setting = config.inspect<string>('opencodeBinary');
        const target = setting?.workspaceFolderValue !== undefined
          ? vscode.ConfigurationTarget.WorkspaceFolder
          : setting?.workspaceValue !== undefined
            ? vscode.ConfigurationTarget.Workspace
            : vscode.ConfigurationTarget.Global;
        await config.update('opencodeBinary', binary, target);
        await restartInternal(revision);
        if (status !== 'connected' || !version || !isSupportedOpenCodeVersion(version)) {
          throw new Error('OpenCode v2 was installed, but the server did not become ready. Try reconnecting.');
        }
      }).finally(() => { installInFlight = null; });
      return installInFlight;
    },
    upgradeCli: () => enqueueOperation(async () => {
      if (mode !== 'managed') {
        throw new Error('This OpenCode runtime cannot be upgraded by OpenChamber.');
      }
      const binary = cliPath || resolveOpencodeCliPath();
      if (!binary) throw new Error('OpenCode CLI could not be found.');
      const upgrade = () => runOpenCodeCliUpgrade(resolveWindowsLaunchSpec(binary, []), {
        cwd: serverWorkingDirectory(), env: process.env,
      });
      if (process.platform !== 'win32' || !server) {
        await upgrade();
        return;
      }
      const revision = lifecycleRevision;
      const restartDirectory = workingDirectory;
      restartCount += 1;
      await stopInternal();
      try {
        await upgrade();
      } finally {
        if (revision === lifecycleRevision) await startInternal(restartDirectory, { rotateManaged: true });
      }
    }),
    setWorkingDirectory,
    refreshPluginSwitches: async () => {
      if (mode !== 'managed') return { updated: false, requiresManualRestart: false };
      if (!serverEnv) return { updated: true, requiresManualRestart: false };
      return applyPluginSwitchPolicies(serverEnv, serverWorkingDirectory(), { userOwnsConfig: userOwnsOpenCodeConfig });
    },
    getStatus: () => status,
    getApiUrl,
    getOpenCodeAuthHeaders,
    getManagedLaunchEnvironment: () => (server ? serverEnv : null),
    getWorkingDirectory: () => workingDirectory,
    isCliAvailable: () => !cliMissing || Boolean(cliPath || resolveOpencodeCliPath()),
    getDebugInfo: () => {
      const secureConnection = Boolean(getOpenCodeAuthHeaders().Authorization);
      const detectedCliPath = cliPath || resolveOpencodeCliPath();
      return {
        mode,
        status,
        lastError,
        workingDirectory,
        cliAvailable: !cliMissing || Boolean(detectedCliPath),
        cliPath: detectedCliPath,
        configuredApiUrl: useConfiguredUrl && configuredApiUrl ? configuredApiUrl.replace(/\/+$/, '') : null,
        configuredPort,
        detectedPort,
        apiPrefix: '',
        apiPrefixDetected: true,
        startCount,
        restartCount,
        lastStartAt,
        lastConnectedAt,
        lastExitCode,
        serverUrl: getApiUrl(),
        lastReadyElapsedMs,
        lastReadyAttempts,
        lastStartAttempts,
        version,
        secureConnection,
        authSource: mode === 'shared' ? (secureConnection ? 'shared-service' : null)
          : managedPasswordSource || (userProvidedEnvPassword ? 'user-env' : null),
      };
    },
    onStatusChange(callback) {
      listeners.add(callback);
      callback(status, lastError);
      return new vscode.Disposable(() => listeners.delete(callback));
    },
  };
}
