import { withUserEnv } from '../injected-env.js';
import { webPackagePaths } from '../web-package-paths.js';
import { binding } from '../../native.js';
import { isString } from '../shared/object-guards.js';
import type { Response } from '../shared/http-contracts.js';
import type { PackageManagerDetection, UpdateCheckResult } from '../../../contracts/lib/package-manager.js';
import type { OpenChamberRouteDependencies } from '../../../contracts/lib/self-update/openchamber-routes.js';
import type { LaunchState } from './launch.js';
import { openRetainedRelease } from './retained-release.js';
import { shellUpdateError } from './shells.js';
import type { createSystemdUpdate } from './systemd-install.js';

type Version = UpdateCheckResult['version'];
type Plan = {
  command: string; launch: LaunchState; manager: PackageManagerDetection;
  current: UpdateCheckResult['currentVersion']; version: Version;
};
type Facts = Record<'at' | 'packageManager' | 'mode' | 'launchMode' | 'updateCommand' | 'restartCommand' | 'logPath', string>
  & { currentVersion: Plan['current']; targetVersion: Version; packageManagerReason: string }
  & Record<'packageManagerCommand' | 'packagePath' | 'globalNodeModulesRoot', string | null>;
type Relaunch = {
  launchdPlistPath: string | null; windows: boolean; execPath: string; cliEntry: string; nativeCli: boolean;
  port: string; host: string | undefined; apiOnly: boolean;
};
type Script = (preamble: string, update: string, restart: string, mark: string) => string;

const SHUTDOWN_LIMIT_MS = 15_000;
const STARTING = 'Update starting, server will restart shortly';
const preambleOf = binding<(facts: Facts) => string>('selfUpdate.preamble');
const relaunchOf = binding<(launch: Relaunch) => string>('selfUpdate.relaunch');
const environmentOf = binding<(env: NodeJS.ProcessEnv) => string[]>('selfUpdate.environment');
const posixScript = binding<Script>('selfUpdate.posixScript');
const windowsScript = binding<Script>('selfUpdate.windowsScript');

const pause = (ms: number) => new Promise<void>(resolve => { setTimeout(resolve, ms); });

export function createInstaller(
  dependencies: OpenChamberRouteDependencies,
  systemdUpdate: ReturnType<typeof createSystemdUpdate>,
  canQueueSystemdUpdate: () => boolean,
  failedMark: string,
) {
  const { fs, path, process, server, openchamberDataDir, gracefulShutdown, readUpdateShells } = dependencies;
  const cliEntry = dependencies.cliEntry ?? webPackagePaths.cliEntry;
  const logPath = path.join(openchamberDataDir, 'update-install.log');
  let supervised: { version: Version; packageManager: string } | null = null;

  const preamble = ({ command, launch, manager, current, version }: Plan, mode: string, restartCommand: string) => preambleOf({
    at: new Date().toISOString(), currentVersion: current, targetVersion: version,
    packageManager: manager.packageManager, packageManagerReason: manager.reason, packageManagerCommand: manager.packageManagerCommand,
    packagePath: manager.packagePath, globalNodeModulesRoot: manager.globalNodeModulesRoot,
    mode, launchMode: launch.launchMode, updateCommand: command, restartCommand, logPath,
  });

  function openLog(header = '') {
    try {
      fs.mkdirSync(path.dirname(logPath), { recursive: true });
      if (header) fs.writeFileSync(logPath, header, { encoding: 'utf8', flag: 'a' });
      return fs.openSync(logPath, 'a');
    } catch (error) {
      console.warn('Failed to open update log file, continuing without log capture:', error);
      return null;
    }
  }
  const output = (log: number | null): 'ignore' | ['ignore', number, number] => log === null ? 'ignore' : ['ignore', log, log];

  async function throughSystemd(res: Response, { command, manager, version }: Plan, unit: string) {
    if (!canQueueSystemdUpdate()) {
      return res.status(409).json({
        code: 'SYSTEM_UNIT_UPDATE_MANUAL',
        error: `OpenChamber runs as a system service (${unit}) under a non-root user, so it can't update itself. Update the copy this service runs with the package manager and account that installed it, then run systemctl restart ${unit}.`,
      });
    }
    const blocked = shellUpdateError(await readUpdateShells());
    if (blocked) return res.status(409).json(blocked);
    if (systemdUpdate.isPending()) return res.status(409).json({ error: 'An update is already running.' });
    const user = Boolean(process.env.MANAGERPID);
    fs.rmSync(failedMark, { force: true });
    let jobId: string;
    try {
      jobId = await systemdUpdate.start({
        managerFlags: user ? ['--user'] : [], serviceUnit: unit, serverPid: process.pid,
        release: openRetainedRelease(manager.packagePath ?? webPackagePaths.root, manager.packageManager),
        version: String(version), command, environment: environmentOf(process.env),
      });
    } catch (error) {
      return res.status(409).json({ error: error instanceof Error ? error.message : 'Could not queue the update.' });
    }
    return res.json({
      success: true, message: 'Update queued; OpenChamber will restart after installation completes', version,
      packageManager: manager.packageManager, autoRestart: true, restartManager: 'systemd', jobId,
      logPath: `journalctl ${user ? '--user-unit' : '-u'} ${jobId}.service`,
    });
  }

  const answerSupervised = (res: Response, update: NonNullable<typeof supervised>) => res.json({
    success: true, message: STARTING, ...update, autoRestart: true, restartManager: 'supervisor',
  });

  function finishSupervised(failure: string | null) {
    supervised = null;
    if (!failure) return;
    console.error(`Update failed, this server keeps running: ${failure}`);
    try {
      fs.writeFileSync(failedMark, '', 'utf8');
    } catch (error) {
      console.warn('Failed to record update failure mark:', error);
    }
  }

  async function throughSupervisor(res: Response, plan: Plan, restart: string) {
    const { spawn } = await import('child_process');
    if (supervised) return answerSupervised(res, supervised);
    fs.rmSync(failedMark, { force: true });
    const log = openLog(`${preamble(plan, 'supervisor', 'supervisor')}\n`);
    const update = { version: plan.version, packageManager: plan.manager.packageManager };
    supervised = update;
    console.log(`\nInstalling update using ${update.packageManager} (supervisor mode)...`);
    try {
      const child = spawn('sh', ['-c', `(${plan.command}) && ${restart}`], { detached: true, stdio: output(log), env: process.env });
      child.on('error', error => finishSupervised(error.message));
      child.on('close', code => finishSupervised(code === 0 ? null : `exit code ${code}`));
      child.unref();
    } catch (error) {
      supervised = null;
      throw error;
    } finally {
      if (log !== null) fs.closeSync(log);
    }
    return answerSupervised(res, update);
  }

  function relaunch({ isLaunchdService, launchdPlistPath, storedOptions: { port, host, apiOnly } }: LaunchState, windows: boolean) {
    if (!isLaunchdService && host && !isString(host)) throw new TypeError('storedOptions.host.replace is not a function');
    return relaunchOf({
      launchdPlistPath: isLaunchdService ? launchdPlistPath : null, windows, execPath: process.execPath, cliEntry,
      nativeCli: path.extname(cliEntry) === '.exe',
      port: String(port), host: isString(host) ? host : undefined, apiOnly: apiOnly === true,
    });
  }

  async function shutDown(windows: boolean) {
    let limit: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      gracefulShutdown({ exitProcess: false }).catch(error => {
        console.warn('Failed to close the server before the update script:', error);
      }),
      new Promise<void>(resolve => { limit = setTimeout(resolve, SHUTDOWN_LIMIT_MS); }),
    ]);
    clearTimeout(limit);
    if (!windows) return;
    try {
      server.close();
    } catch (error) {
      console.warn('Failed to close the listener before the update script:', error);
    }
  }

  async function replaceServer(start: (log: number | null) => { unref: () => void }, windows: boolean) {
    await shutDown(windows);
    let exitCode = 0;
    try {
      const log = openLog();
      start(log).unref();
      if (log !== null) {
        try { fs.closeSync(log); } catch { void 0; }
      }
      console.log('Update process spawned, exiting...');
    } catch (error) {
      exitCode = 1;
      console.error('Failed to start the update script:', error);
    }
    await pause(500);
    process.exit(exitCode);
  }

  async function throughScript(res: Response, plan: Plan) {
    const { spawn } = await import('child_process');
    const { command, launch, manager, version } = plan;
    const windows = process.platform === 'win32';
    const restart = relaunch(launch, windows);
    const header = preamble(plan, 'restart', restart);
    const batch = path.join(openchamberDataDir, 'update-install.cmd');
    if (windows) {
      try {
        fs.mkdirSync(path.dirname(batch), { recursive: true });
        fs.writeFileSync(batch, windowsScript(header, command, restart, failedMark), 'utf8');
      } catch (error) {
        console.error('Failed to write the update script, update not started:', error);
        return res.status(500).json({
          error: `Could not write the update script at ${batch}: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
    }
    fs.rmSync(failedMark, { force: true });
    res.json({
      success: true, message: STARTING, version, packageManager: manager.packageManager, autoRestart: true,
      restartManager: launch.launchMode === 'foreground' ? 'service' : 'cli',
    });
    setTimeout(() => {
      console.log(`\nInstalling update using ${manager.packageManager}...`);
      console.log(`Running: ${command}`);
      console.log(header);
      const [shell, args] = windows
        ? [process.env.ComSpec || 'cmd.exe', ['/c', batch]] as const
        : ['sh', ['-c', posixScript(header, command, restart, failedMark)]] as const;
      const password = launch.storedOptions.uiPassword;
      void replaceServer(log => spawn(shell, args, {
        detached: true, stdio: output(log), windowsHide: true,
        env: password ? withUserEnv(process.env, { OPENCHAMBER_UI_PASSWORD: password }) : process.env,
      }), windows);
    }, 500);
  }

  return {
    answerRunning: (res: Response) => supervised && answerSupervised(res, supervised),
    async install(res: Response, plan: Plan) {
      const { launchMode, systemdServiceUnit, supervisorRestartCommand, isLaunchdService } = plan.launch;
      if (launchMode === 'foreground') {
        if (systemdServiceUnit) return throughSystemd(res, plan, systemdServiceUnit);
        if (supervisorRestartCommand) return throughSupervisor(res, plan, supervisorRestartCommand);
        if (!isLaunchdService) {
          return res.status(409).json({
            error: 'Foreground servers must be updated by their service manager. Set OPENCHAMBER_SYSTEMD_UNIT when running under systemd, or run openchamber update and restart the service.',
          });
        }
      }
      return throughScript(res, plan);
    },
  };
}
