import { requestServerShutdown } from './cli-http.js';
import { discoverRunningInstances } from './cli-lifecycle.js';
import { buildLocalUrl } from './cli-network.js';
import {
  readInstanceOptions,
  removePidFile,
  stopInstanceProcess,
  SERVER_SHUTDOWN_GRACE_MS,
  hasInstanceFields,
} from './cli-process.js';
import type { InstanceFileFields } from './cli-process.js';
import { findStartupServiceInstance, restartStartupService } from './cli-startup.js';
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
  };
  waitForVersion?: typeof waitForServerVersion;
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
  },
  waitForVersion = waitForServerVersion,
}: UpdateDependencies) {
  return async function updateCommand(options: Partial<CliOptions> = {}) {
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

    let serviceInstance;
    try {
      serviceInstance = startupService.findInstance(runningInstances);
    } catch (error) {
      updateSpin?.error('Update stopped');
      if (showOutput) {
        clackOutro('update failed');
      }
      throw error;
    }
    const cliInstances = runningInstances.filter((instance) => instance !== serviceInstance);

    if (cliInstances.length > 0) {
      updateSpin?.message(`Stopping ${cliInstances.length} running instance(s)...`);
      for (const instance of cliInstances) {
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

    const result = executeUpdate(pm, {
      targetVersion: updateInfo.version,
      silent: isJsonMode(options) || isQuietMode(options),
    });
    if (!result.success) {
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
    for (const instance of cliInstances) {
      await startStoppedInstance(instance);
    }
    if (serviceInstance) {
      try {
        await startupService.restart(serviceInstance);
      } catch (error) {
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
}

export { createUpdateCommand };
