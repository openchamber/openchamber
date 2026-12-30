import fs from 'fs';
import path from 'path';
import { fetchSystemInfoFromPort, requestJson, requestServerShutdown } from './cli-http.js';
import { shellUpdateError, type UpdateShellState } from '../../server/lib/self-update/shells.js';
import { openRetainedRelease, type RetainedRelease } from '../../server/lib/self-update/retained-release.js';
import { webPackagePaths } from '../../server/lib/web-package-paths.js';
import { isString } from '../../server/lib/shared/object-guards.js';
import { discoverRunningInstances } from './cli-lifecycle.js';
import { buildLocalUrl } from './cli-network.js';
import {
  isProcessRunning,
  readInstanceOptions,
  removePidFile,
  stopInstanceProcess,
  SERVER_SHUTDOWN_GRACE_MS,
  hasInstanceFields,
} from './cli-process.js';
import type { InstanceFileFields } from './cli-process.js';
import { findStartupServiceInstance, getStartupServicePid, restartStartupService } from './cli-startup.js';
import {
  intro as clackIntro,
  outro as clackOutro,
  isJsonMode,
  isQuietMode,
  shouldRenderHumanOutput,
  createSpinner,
  printJson,
  logStatus,
} from '../cli-output.js';
import type { CliOptions } from './cli-args.js';
import type { ServeOptions } from './commands-serve.js';
import { readLaunchEnv, withLaunchEnv } from './cli-launch-env.js';
import type { JsonValue } from '../../server/lib/shared/json-values.js';
import { withOutboundProxyFromEnv } from '../../server/lib/outbound-proxy.js';
import { applySystemCertificates } from '../../server/lib/system-ca.js';

export type RunningInstance = Awaited<ReturnType<typeof discoverRunningInstances>>[number];

export interface UpdateDependencies {
  importFromFilePath: (filePath: string) => Promise<Pick<typeof import('../../server/lib/package-manager.js'), 'checkForUpdates' | 'executeUpdate' | 'detectPackageManager' | 'getCurrentVersion' | 'getNpmUpdatePermissionError'>>;
  packageManagerPath: string;
  serveCommand: (options: ServeOptions) => Promise<number>;
  discoverInstances?: () => Promise<RunningInstance[]>;
  startupService?: {
    findInstance: (instances: RunningInstance[]) => RunningInstance | null | undefined;
    restart: typeof restartStartupService;
    isUnanswered?: () => boolean;
  };
  waitForVersion?: typeof waitForServerVersion;
  readServiceShells?: typeof readServiceShells;
  openRelease?: (packageManager: string) => RetainedRelease | null;
}

type SignInOptions = Pick<Partial<CliOptions>, 'explicitUiPassword' | 'uiPassword'>;

async function readServiceShells(
  { port, host, pid }: RunningInstance,
  serviceIdentified: boolean,
  { explicitUiPassword, uiPassword }: SignInOptions,
): Promise<{ state: UpdateShellState; unit: string | null }> {
  if (process.platform !== 'linux') return { state: 'idle', unit: null };
  const unknown = { state: 'unknown', unit: null } as const;
  const info = await fetchSystemInfoFromPort(port, undefined, host);
  if (!pid || info?.pid !== pid) return unknown;
  const signIn: SignInOptions = {};
  if (explicitUiPassword !== undefined) signIn.explicitUiPassword = explicitUiPassword;
  if (uiPassword !== undefined) signIn.uiPassword = uiPassword;
  const result = await requestJson(port, '/api/openchamber/update-shells', { host, ...signIn }).catch(() => null);
  if (!result) return unknown;
  const { response, body } = result;
  if (response.status === 401) {
    throw new Error(`Could not sign in to the server on port ${port} to check for running shell commands. Retry the update with --ui-password <password>.`);
  }
  if (response.status === 404) {
    const restart = serviceIdentified ? 'run `systemctl --user restart openchamber.service`' : 'restart it';
    throw new Error(`The server on port ${port} runs an older version that can't report running shell commands. Once its commands finish, ${restart}, then retry the update.`);
  }
  if (!response.ok || body?.pid !== pid) return unknown;
  const state: unknown = body.state;
  const unit: unknown = body.unit;
  const service = isString(unit) ? unit : null;
  if (!serviceIdentified && service && state === 'idle') {
    throw new Error(`Could not identify the systemd service ${service}. Check access to the user service manager and retry the update.`);
  }
  return state === 'idle' || state === 'busy' ? { state, unit: service } : { state: 'unknown', unit: service };
}

function runsFromInstall(pid: number, installRoot: string, procDir = '/proc') {
  try {
    const processDir = path.join(procDir, String(pid));
    const root = fs.realpathSync(installRoot) + path.sep;
    const cwd = fs.readlinkSync(path.join(processDir, 'cwd'));
    return fs.readFileSync(path.join(processDir, 'cmdline'), 'utf8').split('\0').filter(Boolean).some((argument) => {
      const file = path.resolve(cwd, argument);
      return fs.existsSync(file) && fs.realpathSync(file).startsWith(root);
    });
  } catch {
    return false;
  }
}

function isLinuxServiceUnanswered() {
  if (process.platform !== 'linux') return false;
  const pid = getStartupServicePid();
  return pid !== null && runsFromInstall(pid, webPackagePaths.root);
}

async function waitForServerVersion({ port, host }: Pick<RunningInstance, 'port' | 'host'>, version: JsonValue | undefined, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(buildLocalUrl(port, '/health', host), { signal: AbortSignal.timeout(1000) });
      const body = response.ok ? await response.json() : null;
      if (body && (!version || body.openchamberVersion === version)) {
        return true;
      }
    } catch {
      void 0;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

function createUpdateCommand({
  importFromFilePath,
  packageManagerPath,
  serveCommand,
  discoverInstances = discoverRunningInstances,
  startupService = {
    findInstance: findStartupServiceInstance,
    restart: restartStartupService,
    isUnanswered: isLinuxServiceUnanswered,
  },
  waitForVersion = waitForServerVersion,
  readServiceShells: readShells = readServiceShells,
  openRelease = (packageManager) => process.platform === 'linux' ? openRetainedRelease(webPackagePaths.root, packageManager) : null,
}: UpdateDependencies) {
  const runUpdate = async (options: Partial<CliOptions>, holdRelease: (release: RetainedRelease) => void) => {
    const showOutput = shouldRenderHumanOutput(options);
    const updateSpin = createSpinner(options);

    const {
      checkForUpdates,
      executeUpdate,
      detectPackageManager,
      getCurrentVersion,
      getNpmUpdatePermissionError,
    } = await importFromFilePath(packageManagerPath);

    const runningInstances = await discoverInstances();
    const currentVersion = getCurrentVersion();

    if (showOutput) {
      clackIntro('OpenChamber Update');
    }

    if (showOutput && !updateSpin) {
      logStatus('info', `current version: ${currentVersion}`);
    }

    updateSpin?.start('Checking for updates...');

    applySystemCertificates();
    const updateInfo = await withOutboundProxyFromEnv(checkForUpdates);
    if (updateInfo.error) {
      updateSpin?.error('Update check failed');
      if (showOutput) {
        clackOutro('update failed');
      }
      throw new Error(updateInfo.error);
    }
    if (!updateInfo.available) {
      if (isJsonMode(options)) {
        printJson({
          currentVersion,
          latestVersion: updateInfo.version || currentVersion,
          updated: false,
        });
        return;
      }
      if (showOutput && !updateSpin) {
        logStatus('success', 'you are running the latest version');
      }
      updateSpin?.stop('Already up to date');
      if (showOutput) {
        clackOutro('no update needed');
      } else if (isQuietMode(options)) {
        process.stdout.write(`up-to-date ${currentVersion}\n`);
      }
      return;
    }

    const pm = detectPackageManager();
    const permissionError = getNpmUpdatePermissionError(pm);
    if (permissionError) {
      updateSpin?.error('Update stopped');
      if (showOutput) {
        clackOutro('update failed');
      }
      throw new Error(permissionError.message);
    }

    if (showOutput && !updateSpin) {
      logStatus('info', `updating ${updateInfo.currentVersion || currentVersion} -> ${updateInfo.version || 'latest'}`);
    }
    updateSpin?.message(`Updating to ${updateInfo.version || 'latest'}...`);

    const targetVersion = String(updateInfo.version);
    let serviceInstance: RunningInstance | null | undefined;
    let release: RetainedRelease | null = null;
    let releaseReady = false;
    try {
      serviceInstance = startupService.findInstance(runningInstances);
      if (!serviceInstance && startupService.isUnanswered?.()) {
        throw new Error('The OpenChamber service is running from this installation, but its shell commands could not be checked. Retry the update in a moment. If the service uses another OPENCHAMBER_DATA_DIR, run the update with the same value.');
      }
      for (const instance of runningInstances) {
        if (instance !== serviceInstance && instance.launchMode !== 'foreground') continue;
        const blocked = shellUpdateError((await readShells(instance, instance === serviceInstance, options)).state);
        if (blocked) throw new Error(blocked.error);
      }
      const installed = openRelease(pm);
      if (installed) {
        if (!installed.lock.acquire()) throw new Error('An update is already running.');
        holdRelease(installed);
      }
      release = serviceInstance ? installed : null;
      if (release) {
        release.discardStalePrevious();
        releaseReady = release.isReady(targetVersion);
      }
      if (release && !releaseReady && !release.retain()) {
        throw new Error('Could not keep a copy of the running version. Check the free disk space and retry the update.');
      }
    } catch (error) {
      updateSpin?.error('Update stopped');
      if (showOutput) {
        clackOutro('update failed');
      }
      throw error;
    }
    const cliInstances = runningInstances.filter((instance) => instance !== serviceInstance);

    const stopInstances = async (instances: RunningInstance[]) => {
      for (const instance of instances) {
        try {
          const requested = await requestServerShutdown(instance.port, instance.host);
          await stopInstanceProcess(instance.pid, {
            shutdownWaitMs: requested ? SERVER_SHUTDOWN_GRACE_MS : 0,
            gracefulTimeoutMs: 2500,
            forceTimeoutMs: 3000,
          });
          removePidFile(instance.pidFilePath);
        } catch {
          void 0;
        }
      }
    };
    if (cliInstances.length > 0) {
      updateSpin?.message(`Stopping ${cliInstances.length} running instance(s)...`);
      await stopInstances(cliInstances);
    }

    const startStoppedInstance = async (instance: RunningInstance) => {
      const storedInput = readInstanceOptions(instance.instanceFilePath) || { port: instance.port };
      const storedOptions: InstanceFileFields = hasInstanceFields(storedInput) ? storedInput : { port: instance.port };
      await withLaunchEnv(readLaunchEnv(storedOptions.launchEnv), () => serveCommand({
        port: storedOptions.port || instance.port,
        host: storedOptions.host,
        explicitPort: true,
        uiPassword: storedOptions.uiPassword,
        apiOnly: storedOptions.apiOnly === true,
        suppressStartupSummary: true,
        suppressUiPasswordWarning: true,
        quiet: true,
      }));
    };

    const startAgainOnCurrentVersion = async () => {
      const notStarted: number[] = [];
      if (cliInstances.length > 0) {
        updateSpin?.message(`Update failed, starting ${cliInstances.length} instance(s) again on ${currentVersion}...`);
        for (const instance of cliInstances) {
          try {
            await startStoppedInstance(instance);
          } catch {
            notStarted.push(instance.port);
          }
        }
      }
      return notStarted;
    };

    const install = (): Pick<ReturnType<typeof executeUpdate>, 'success' | 'exitCode' | 'error'> => {
      if (releaseReady) return { success: true, exitCode: 0 };
      const installed = executeUpdate(pm, {
        targetVersion: updateInfo.version,
        silent: isJsonMode(options) || isQuietMode(options),
      });
      if (!installed.success) release?.restore();
      else if (release && !release.stash(targetVersion)) {
        return { success: false, exitCode: installed.exitCode, error: 'Could not set the new version aside for the restart' };
      }
      return installed;
    };

    const result = install();
    if (!result.success) {
      const notStarted = await startAgainOnCurrentVersion();
      updateSpin?.error('Update failed');
      if (showOutput) {
        clackOutro('update failed');
      }
      const reason = result.error || `Update failed with exit code ${result.exitCode}`;
      if (notStarted.length > 0) {
        throw new Error(`${reason}. OpenChamber ${currentVersion} is still installed, but did not start again on port ${notStarted.join(', ')}. Run openchamber serve to start it.`);
      }
      throw new Error(runningInstances.length > 0
        ? `${reason}. OpenChamber ${currentVersion} is still running.`
        : `${reason}. OpenChamber ${currentVersion} is still installed.`);
    }

    if (runningInstances.length > 0) {
      updateSpin?.message(`Restarting ${runningInstances.length} instance(s)...`);
    }
    const startCliInstances = async () => {
      for (const instance of cliInstances) {
        await startStoppedInstance(instance);
      }
    };
    if (!serviceInstance) {
      await startCliInstances();
    } else {
      const service = serviceInstance;
      const requireIdleService = async () => {
        const { state, unit } = await readShells(service, true, options);
        if (state === 'idle') return;
        const name = unit ?? 'openchamber.service';
        throw new Error(state === 'busy'
          ? `Update installed. A shell command is running in ${name}. Once it finishes, run \`openchamber update\` again to restart the service.`
          : `Update installed. Could not check ${name} for running shell commands. Run \`openchamber update\` again to restart the service.`);
      };
      let activated = false;
      try {
        await requireIdleService();
        release?.activate(targetVersion);
        activated = true;
        await startCliInstances();
        if (cliInstances.length > 0) await requireIdleService();
        await startupService.restart(service);
      } catch (error) {
        if (release && (!activated || isProcessRunning(service.pid))) {
          if (activated) {
            const ports = new Set(cliInstances.map((instance) => instance.port));
            await stopInstances(ports.size > 0 ? (await discoverInstances()).filter((instance) => ports.has(instance.port)) : []);
            release.deactivate(targetVersion);
          }
          await startAgainOnCurrentVersion();
        }
        updateSpin?.error('Startup service did not restart');
        if (showOutput) {
          clackOutro('update failed');
        }
        throw error;
      }
      if (!await waitForVersion(serviceInstance, updateInfo.version)) {
        updateSpin?.error('Startup service did not restart');
        if (showOutput) {
          clackOutro('update failed');
        }
        throw new Error(`The startup service is not running ${updateInfo.version || 'the new version'}. Run \`openchamber startup enable\` to point it at the new install.`);
      }
      release?.discardPrevious();
    }

    if (showOutput && !updateSpin) {
      logStatus('success', `updated to ${updateInfo.version || 'latest'}`);
    }
    updateSpin?.stop(`Updated to ${updateInfo.version || 'latest'}`);
    if (isJsonMode(options)) {
      printJson({
        currentVersion,
        latestVersion: updateInfo.version || 'latest',
        updated: true,
        restartedCount: runningInstances.length,
      });
      return;
    }
    if (showOutput) {
      clackOutro('update complete');
    } else if (isQuietMode(options)) {
      process.stdout.write(`updated ${updateInfo.version || 'latest'}\n`);
    }
  };

  return async function updateCommand(options: Partial<CliOptions> = {}) {
    let held: RetainedRelease | null = null;
    try {
      await runUpdate(options, (release) => { held = release; });
    } finally {
      releaseLock(held);
    }
  };
}

function releaseLock(release: RetainedRelease | null) {
  release?.lock.release();
}

export { createUpdateCommand, runsFromInstall };
