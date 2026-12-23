import { isEnterpriseMode, publicEnterprisePolicy } from '../enterprise-mode.js';
import { isDoNotTrackSet } from '../usage-reporting.js';
import { withUserEnv } from '../injected-env.js';
import { isOpenCodeOlderThan } from '../opencode/compatibility.js';
import { webPackagePaths } from '../web-package-paths.js';
import type { Application, QueryValue, Request, Response } from '../shared/http-contracts.js';
import type { JsonValue } from '../shared/json-values.js';
import type { UpdateCheckOptions, UpdateCheckResult } from '../package-manager.js';
import type { DesktopUpdater } from '../../index.js';
import type { createNotificationTemplateRuntime } from '../notifications/template-runtime.js';
import { isString } from '../shared/object-guards.js';
import { shellUpdateError, type UpdateShellState } from './shells.js';
import { openRetainedRelease } from './retained-release.js';
import { createSystemdUpdate } from './systemd-install.js';

export interface OpenChamberRouteDependencies {
  fs: typeof import('node:fs');
  os?: Pick<typeof import('node:os'), 'homedir'>;
  path: typeof import('node:path');
  process: Pick<NodeJS.Process, 'env' | 'platform' | 'execPath' | 'exit' | 'pid'> & Partial<Pick<NodeJS.Process, 'getuid'>>;
  openchamberVersion: string;
  readUpdateShells: () => Promise<UpdateShellState>;
  server: Pick<import('node:http').Server, 'address' | 'close'>;
  cliEntry?: string;
  openchamberDataDir: string;
  modelsDevApiUrl: string;
  modelsMetadataCacheTtl: number;
  readSettingsFromDiskMigrated: ReturnType<typeof import('../settings/settings-runtime.js').createSettingsRuntime>['readSettingsFromDiskMigrated'];
  fetchFreeZenModels: ReturnType<typeof createNotificationTemplateRuntime>['fetchFreeZenModels'];
  getCachedZenModels: ReturnType<typeof createNotificationTemplateRuntime>['getCachedZenModels'];
  desktopUpdater?: DesktopUpdater | null | undefined;
  getOpenCodeCompatibility: () => Promise<{ version: string | null }>;
  gracefulShutdown: (options: { exitProcess: boolean }) => Promise<void>;
  isHubCaller: (req: Request) => Promise<boolean>;
}

type RouteUpdateInfo = Omit<UpdateCheckResult, 'currentVersion' | 'body'> & {
  currentVersion?: UpdateCheckResult['currentVersion'];
  body?: string | null | undefined;
  updateOwner?: string;
  installBlocked?: string;
  requiredOpenCodeVersion?: string;
  openCodeVersion?: string;
};

type LaunchOptions = {
  port?: JsonValue;
  daemon?: JsonValue;
  launchMode?: JsonValue;
  host?: JsonValue;
  apiOnly?: JsonValue;
  uiPassword?: JsonValue;
};

const hasLaunchProperties = (value: JsonValue): value is LaunchOptions => value !== null;
const hasErrorName = (value: unknown): value is { name?: unknown } => value !== null && value !== undefined;

const SYSTEMD_SERVICE_UNIT_PATTERN = /^[A-Za-z0-9:_.@-]+\.service$/;

const hasSupervisorEnvironment = (environment: NodeJS.ProcessEnv) => environment.SUPERVISOR_ENABLED?.trim() === '1';

function resolveSystemdServiceUnit(environment: NodeJS.ProcessEnv) {
  if (!environment.INVOCATION_ID || hasSupervisorEnvironment(environment)) {
    return null;
  }

  const configuredUnit = isString(environment.OPENCHAMBER_SYSTEMD_UNIT)
    ? environment.OPENCHAMBER_SYSTEMD_UNIT.trim()
    : '';
  const unit = configuredUnit || 'openchamber.service';
  return SYSTEMD_SERVICE_UNIT_PATTERN.test(unit) ? unit : null;
}

function resolveSupervisorControl(environment: NodeJS.ProcessEnv) {
  const name = environment.SUPERVISOR_PROCESS_NAME;
  if (!hasSupervisorEnvironment(environment) || !name) return null;
  const program = `${environment.SUPERVISOR_GROUP_NAME || name}:${name}`;
  if (/[\s*]/.test(program)) return null;
  return {
    program,
    serverArgs: environment.SUPERVISOR_SERVER_URL ? ['-s', environment.SUPERVISOR_SERVER_URL] : [],
  };
}

function quotePosixShell(value: string | null) {
  return `'${String(value).replace(/'/g, "'\\''")}'`;
}

const LAUNCHD_SERVICE_ID = 'dev.openchamber.web';
const INSTALL_TARGET_ENV = ['HOME', 'NPM_CONFIG_PREFIX', 'npm_config_prefix', 'BUN_INSTALL', 'PNPM_HOME'] as const;

const resolveLaunchdPlistPath = (pathModule: typeof import('node:path'), osModule: Pick<typeof import('node:os'), 'homedir'>) =>
  pathModule.join(osModule.homedir(), 'Library', 'LaunchAgents', `${LAUNCHD_SERVICE_ID}.plist`);

const escapeBatchEchoLine = (line: string) => {
  if (!line) return 'echo.';
  return `echo ${line.replace(/%/g, '%%').replace(/[&|<>()^]/g, '^$&')}`;
};

const UPDATE_FAILED_MARK = 'update-install.failed';
const REMOTE_UPDATE_ENTERPRISE_ERROR = 'Updates of this machine are managed by your organization. Update OpenChamber on the machine itself.';
const UPDATE_SHUTDOWN_LIMIT_MS = 15_000;
const MANAGER_QUERY_LIMIT_MS = 5_000;
const CONTAINER_UPDATE_ERROR = 'OpenChamber can\'t confirm that this container\'s server would start again after an update, so nothing was installed. Update it from the computer that runs the container: pull or build an image with the new version and recreate the container. If OpenChamber was installed inside the container with a package manager, install the new version with that package manager through docker exec, then run docker restart.';

const quoteBatchPath = (value: string) => `"${value.replace(/%/g, '%%')}"`;

const buildWindowsUpdateScript = ({ logPreamble, updateCmd, restartCmd, failedMarkPath }: { logPreamble: string; updateCmd: string; restartCmd: string; failedMarkPath: string }) => [
  '@echo off',
  ...logPreamble.split('\n').map(escapeBatchEchoLine),
  'ping -n 3 127.0.0.1 >nul',
  `call ${updateCmd.replace(/%/g, '%%')}`,
  'if %ERRORLEVEL% EQU 0 (',
  '  echo Update successful, restarting OpenChamber...',
  ') else (',
  '  echo Update failed, starting the installed version again...',
  `  type nul > ${quoteBatchPath(failedMarkPath)}`,
  ')',
  restartCmd ? restartCmd.replace(/%/g, '%%') : 'echo Service manager will restart OpenChamber.',
  'del "%~f0"',
  '',
].join('\r\n');

export const registerOpenChamberRoutes = (app: Application, dependencies: OpenChamberRouteDependencies) => {
  const {
    fs,
    os,
    path,
    process,
    server,
    cliEntry = webPackagePaths.cliEntry,
    openchamberVersion,
    openchamberDataDir,
    modelsDevApiUrl,
    modelsMetadataCacheTtl,
    readSettingsFromDiskMigrated: _readSettingsFromDiskMigrated,
    fetchFreeZenModels,
    getCachedZenModels,
    desktopUpdater,
    getOpenCodeCompatibility,
    gracefulShutdown,
    isHubCaller,
    readUpdateShells,
  } = dependencies;

  const refuseHubInEnterprise = async (req: Request, res: Response) => {
    if (!await isHubCaller(req).catch(() => false)) return { hub: false, refused: false };
    if (!isEnterpriseMode()) return { hub: true, refused: false };
    res.status(403).json({ code: 'enterprise_mode', error: REMOTE_UPDATE_ENTERPRISE_ERROR });
    return { hub: true, refused: true };
  };

  const failedMarkPath = path.join(openchamberDataDir, UPDATE_FAILED_MARK);
  let desktopRestartError: string | null = null;
  let supervisorUpdate: { version: UpdateCheckResult['version']; packageManager: string } | null = null;

  const isContainerEnvironment = () =>
    fs.existsSync('/.dockerenv') ||
    Boolean(process.env.CONTAINER) ||
    process.env.container === 'docker';
  const systemdUpdate = createSystemdUpdate(readUpdateShells, () => fs.writeFileSync(failedMarkPath, ''));

  const readOpenCodeShortfall = async (version: UpdateCheckResult['version']) => {
    const { fetchRequiredOpenCodeVersion } = await import('../package-manager.js');
    const requiredOpenCodeVersion = await fetchRequiredOpenCodeVersion(version);
    if (!requiredOpenCodeVersion) return null;
    const openCodeVersion = (await getOpenCodeCompatibility().catch(() => null))?.version ?? null;
    return openCodeVersion && isOpenCodeOlderThan(openCodeVersion, requiredOpenCodeVersion)
      ? { requiredOpenCodeVersion, openCodeVersion }
      : null;
  };

  const managerReportsThisProcess = async (command: string, args: string[]) => {
    const { execFile } = await import('child_process');
    const managedPid = await new Promise<string>((resolve) => {
      execFile(command, args, {
        encoding: 'utf8',
        env: process.env,
        timeout: MANAGER_QUERY_LIMIT_MS,
      }, (error, stdout) => resolve(error ? '' : stdout.trim()));
    });
    return Boolean(process.pid) && managedPid === String(process.pid);
  };

  const canQueueSystemdUpdate = () => Boolean(process.env.MANAGERPID) || process.getuid?.() === 0;

  const confirmContainerSystemdUnit = async (unit: string | null) => {
    if (!unit || !canQueueSystemdUpdate()) return null;
    const userManagerFlags = process.env.MANAGERPID ? ['--user'] : [];
    return await managerReportsThisProcess('systemctl', [...userManagerFlags, 'show', '--property=MainPID', '--value', '--', unit]) ? unit : null;
  };

  const confirmSupervisorRestart = async () => {
    const control = process.platform === 'win32' ? null : resolveSupervisorControl(process.env);
    if (!control) return null;
    return await managerReportsThisProcess('supervisorctl', [...control.serverArgs, 'pid', control.program])
      ? ['supervisorctl', ...control.serverArgs, 'restart', control.program].map(quotePosixShell).join(' ')
      : null;
  };

  const readLaunchState = async () => {
    const address = server.address();
    const currentPort = (address && !isString(address) ? address.port : undefined) || 3000;
    const instanceFilePath = path.join(openchamberDataDir, 'run', `openchamber-${currentPort}.json`);
    let storedOptions: JsonValue = { port: currentPort, daemon: true };
    let hasInstanceFile = false;
    try {
      const content = await fs.promises.readFile(instanceFilePath, 'utf8');
      storedOptions = JSON.parse(content);
      hasInstanceFile = true;
    } catch {
      void 0;
    }
    if (!hasLaunchProperties(storedOptions)) throw new TypeError("Cannot read properties of null (reading 'launchMode')");
    const launchMode = storedOptions.launchMode === 'foreground' || (!hasInstanceFile && hasSupervisorEnvironment(process.env))
      ? 'foreground'
      : 'daemon';
    const isForegroundService = launchMode === 'foreground';
    const isDarwin = process.platform === 'darwin';
    const supervisorRestartCommand = isForegroundService ? await confirmSupervisorRestart() : null;
    const configuredSystemdUnit = isForegroundService && !isDarwin ? resolveSystemdServiceUnit(process.env) : null;
    const systemdServiceUnit = isContainerEnvironment() ? await confirmContainerSystemdUnit(configuredSystemdUnit) : configuredSystemdUnit;
    const osModule = os || (await import('os'));
    const launchdPlistPath = isDarwin ? resolveLaunchdPlistPath(path, osModule) : null;
    const isLaunchdService = Boolean(
      isDarwin
      && isForegroundService
      && process.env?.XPC_SERVICE_NAME === LAUNCHD_SERVICE_ID
      && launchdPlistPath
      && fs.existsSync(launchdPlistPath),
    );
    return { storedOptions, launchMode, isForegroundService, systemdServiceUnit, supervisorRestartCommand, isLaunchdService, launchdPlistPath };
  };

  const resolveInstallBlock = (launch: Awaited<ReturnType<typeof readLaunchState>> | null) => {
    if (isContainerEnvironment()) {
      const canRestart = launch && (launch.supervisorRestartCommand || launch.isLaunchdService || launch.systemdServiceUnit);
      return canRestart ? null : 'container';
    }
    if (!launch) return 'manual-install';
    const { isForegroundService, systemdServiceUnit, supervisorRestartCommand, isLaunchdService } = launch;
    return isForegroundService && !systemdServiceUnit && !supervisorRestartCommand && !isLaunchdService ? 'service-manager' : null;
  };

  app.get('/api/openchamber/enterprise-policy', (_req, res) => {
    const skip = process.env.OPENCHAMBER_SKIP_ONBOARDING;
    const development = process.env.OPENCHAMBER_ALLOW_DEV_ORIGINS === '1' || process.env.OPENCHAMBER_ELECTRON_DEV === '1';
    res.json({
      ...publicEnterprisePolicy(),
      doNotTrack: isDoNotTrackSet(),
      skipOnboarding: skip === '1' || (development && skip !== '0'),
    });
  });

  app.get('/api/openchamber/update-shells', async (req, res) => {
    if ((await refuseHubInEnterprise(req, res)).refused) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ pid: process.pid, unit: resolveSystemdServiceUnit(process.env), state: await readUpdateShells() });
  });

  app.get('/api/openchamber/update-check', async (req, res) => {
    try {
      const caller = await refuseHubInEnterprise(req, res);
      if (caller.refused) return;
      const parseString = (value: QueryValue | undefined) => (isString(value) && value.trim().length > 0 ? value.trim() : undefined);
      const parseReportUsage = (value: string | undefined) => {
        if (value === undefined) return true;
        const normalized = value.trim().toLowerCase();
        if (normalized === 'false' || normalized === '0' || normalized === 'no') return false;
        return true;
      };
      const inferDeviceClass = (ua: string) => {
        const value = (ua || '').toLowerCase();
        if (!value) return 'unknown';
        if (value.includes('ipad') || value.includes('tablet')) return 'tablet';
        if (value.includes('mobi') || value.includes('android') || value.includes('iphone')) return 'mobile';
        return 'desktop';
      };
      const userAgent = isString(req.headers['user-agent']) ? req.headers['user-agent'] : '';
      const appType = parseString(req.query.appType);
      const clientCurrentVersion = parseString(req.query.currentVersion);
      const updateRequest = {
        appType,
        deviceClass: parseString(req.query.deviceClass) || inferDeviceClass(userAgent),
        platform: parseString(req.query.platform),
        arch: parseString(req.query.arch),
        instanceMode: parseString(req.query.instanceMode),
        currentVersion: clientCurrentVersion ?? ((appType === undefined || appType === 'web') ? openchamberVersion : undefined),
        installId: parseString(req.query.installId),
        reportUsage: !caller.hub && parseReportUsage(parseString(req.query.reportUsage)),
      };
      let updateInfo: RouteUpdateInfo;
      if (process.env.OPENCHAMBER_RUNTIME === 'desktop' && updateRequest.appType === 'web') {
        if (desktopRestartError && req.query.updateStatus === 'true') {
          return res.status(503).json({
            code: 'DESKTOP_UPDATE_RESTART_FAILED',
            error: desktopRestartError,
          });
        }
        if (!desktopUpdater) {
          return res.status(503).json({
            available: false,
            code: 'DESKTOP_UPDATER_UNAVAILABLE',
            error: 'The desktop updater is not available.',
          });
        }
        updateInfo = {
          ...await desktopUpdater.check(),
          packageManager: 'electron',
          updateOwner: 'electron-updater',
        };
      } else {
        const systemdRestartError = systemdUpdate.getRestartError();
        if (req.query.updateStatus === 'true' && systemdRestartError) {
          return res.status(503).json({ code: 'UPDATE_RESTART_FAILED', error: systemdRestartError });
        }
        if (req.query.updateStatus === 'true' && systemdUpdate.isPending()) {
          return res.json({ available: true, currentVersion: openchamberVersion });
        }
        if (req.query.updateStatus === 'true' && fs.existsSync(failedMarkPath)) {
          return res.status(503).json({
            code: 'UPDATE_INSTALL_FAILED',
            error: 'Update failed',
            currentVersion: openchamberVersion,
          });
        }
        const { checkForUpdates, isUnmanagedInstall } = await import('../package-manager.js');
        if (systemdRestartError || systemdUpdate.isPending()) updateRequest.currentVersion = openchamberVersion;
        updateInfo = await checkForUpdates(updateRequest);
        if (updateInfo?.available && updateRequest.appType === 'web') {
          const openCodeShortfall = await readOpenCodeShortfall(updateInfo.version);
          const restartBlock = resolveInstallBlock(isUnmanagedInstall() ? null : await readLaunchState());
          const installBlocked = openCodeShortfall && restartBlock !== 'container' ? 'opencode-version' : restartBlock;
          if (installBlocked) updateInfo = { ...updateInfo, installBlocked, ...openCodeShortfall };
        }
      }
      res.json(updateInfo);
    } catch (error) {
      console.error('Failed to check for updates:', error);
      res.status(500).json({
        available: false,
        error: error instanceof Error ? error.message : 'Failed to check for updates',
      });
    }
  });

  app.get('/api/openchamber/release-notes', async (req, res) => {
    const { fetchReleaseNotes, VERSION_PATTERN, CANARY_VERSION_PATTERN } = await import('../changelog/update-notes.js');
    const isVersion = (value: string) => VERSION_PATTERN.test(value) || CANARY_VERSION_PATTERN.test(value);
    const version = String(req.query.version ?? '');
    const since = req.query.since === undefined ? undefined : String(req.query.since);
    if (!isVersion(version) || (since !== undefined && !isVersion(since))) {
      return res.status(400).json({ error: 'version and since must be OpenChamber versions' });
    }
    const { compareVersions } = await import('../version-order.js');
    const releases = await fetchReleaseNotes(version, since, compareVersions);
    if (!releases) {
      return res.status(502).json({ error: 'Release notes are unavailable' });
    }
    res.json({ releases });
  });

  app.post('/api/openchamber/update-install', async (req, res) => {
    try {
      const caller = await refuseHubInEnterprise(req, res);
      if (caller.refused) return;
      if (process.env.OPENCHAMBER_RUNTIME === 'desktop') {
        if (!desktopUpdater) {
          return res.status(503).json({
            code: 'DESKTOP_UPDATER_UNAVAILABLE',
            error: 'The desktop updater is not available.',
          });
        }

        desktopRestartError = null;
        const updateInfo = await desktopUpdater.install();
        if (!updateInfo?.available) {
          return res.status(400).json({ error: 'No update available' });
        }
        if (updateInfo.installBlocked === 'desktop-host') {
          return res.status(409).json({
            code: 'DESKTOP_UPDATE_LOCAL_ONLY',
            error: 'Update OpenChamber on the computer it runs on.',
          });
        }

        res.json({
          success: true,
          message: 'Desktop update downloaded, host will restart shortly',
          version: updateInfo.version,
          packageManager: 'electron',
          updateOwner: 'electron-updater',
          autoRestart: true,
          restartManager: 'electron-updater',
        });

        setImmediate(() => {
          Promise.resolve()
            .then(() => desktopUpdater.restart())
            .catch((error) => {
              desktopRestartError = error instanceof Error ? error.message : 'Failed to restart after desktop update';
              console.error('Failed to restart after desktop update:', error);
            });
        });
        return;
      }

      const answerSupervisorUpdate = (update: NonNullable<typeof supervisorUpdate>) => res.json({
        success: true,
        message: 'Update starting, server will restart shortly',
        ...update,
        autoRestart: true,
        restartManager: 'supervisor',
      });
      if (supervisorUpdate) return answerSupervisorUpdate(supervisorUpdate);

      const { spawn: spawnChild } = await import('child_process');
      const {
        checkForUpdates,
        getUpdateCommand,
        detectPackageManagerDetails,
        getNpmUpdatePermissionError,
        isUnmanagedInstall,
      } = await import('../package-manager.js');

      const checkOptions: UpdateCheckOptions = {};
      if (caller.hub) checkOptions.reportUsage = false;
      checkOptions.currentVersion = openchamberVersion;
      const updateInfo = await checkForUpdates(checkOptions);
      if (!updateInfo.available) {
        return res.status(400).json({ error: 'No update available' });
      }

      const launch = isUnmanagedInstall() ? null : await readLaunchState();
      if (resolveInstallBlock(launch) === 'container') {
        return res.status(409).json({ code: 'CONTAINER_UPDATE_MANUAL', error: CONTAINER_UPDATE_ERROR });
      }

      const openCodeShortfall = await readOpenCodeShortfall(updateInfo.version);
      if (openCodeShortfall) {
        return res.status(409).json({
          code: 'OPENCODE_TOO_OLD',
          error: `OpenChamber ${updateInfo.version} needs OpenCode ${openCodeShortfall.requiredOpenCodeVersion}. This server has ${openCodeShortfall.openCodeVersion}. Update OpenCode first.`,
          ...openCodeShortfall,
        });
      }

      if (!launch) {
        return res.status(409).json({
          error: 'This copy can\'t update itself. Install the new version the way you installed it.',
        });
      }

      const pmDetails = detectPackageManagerDetails();
      const pm = pmDetails.packageManager;
      const permissionError = getNpmUpdatePermissionError(pm);
      if (permissionError) {
        return res.status(409).json({
          code: 'UPDATE_NPM_PERMISSION_DENIED',
          directory: permissionError.directory,
          error: permissionError.message,
        });
      }

      const updateCmd = getUpdateCommand(pm, { targetVersion: updateInfo.version });
      const { storedOptions, launchMode, isForegroundService, systemdServiceUnit, supervisorRestartCommand, isLaunchdService, launchdPlistPath } = launch;
      const updateLogPath = path.join(openchamberDataDir, 'update-install.log');
      const buildLogPreamble = (mode: string, restartCommandLabel: string) => [
        '',
        `=== OpenChamber update ${new Date().toISOString()} ===`,
        `currentVersion=${updateInfo.currentVersion || 'unknown'}`,
        `targetVersion=${updateInfo.version || 'unknown'}`,
        `packageManager=${pm}`,
        `packageManagerReason=${pmDetails.reason || 'unknown'}`,
        `packageManagerCommand=${pmDetails.packageManagerCommand || 'unknown'}`,
        `packagePath=${pmDetails.packagePath || 'unknown'}`,
        `globalNodeModulesRoot=${pmDetails.globalNodeModulesRoot || 'unknown'}`,
        `mode=${mode}`,
        `launchMode=${launchMode}`,
        `updateCommand=${updateCmd}`,
        `restartCommand=${restartCommandLabel}`,
        `logPath=${updateLogPath}`,
      ].join('\n');

      if (isForegroundService) {
        if (!systemdServiceUnit && !isLaunchdService && !supervisorRestartCommand) {
          return res.status(409).json({
            error: 'Foreground servers must be updated by their service manager. Set OPENCHAMBER_SYSTEMD_UNIT when running under systemd, or run openchamber update and restart the service.',
          });
        }

        if (systemdServiceUnit) {
          const startedByUserManager = Boolean(process.env.MANAGERPID);
          if (!canQueueSystemdUpdate()) {
            return res.status(409).json({
              code: 'SYSTEM_UNIT_UPDATE_MANUAL',
              error: `OpenChamber runs as a system service (${systemdServiceUnit}) under a non-root user, so it can't update itself. Update the copy this service runs with the package manager and account that installed it, then run systemctl restart ${systemdServiceUnit}.`,
            });
          }
          const blocked = shellUpdateError(await readUpdateShells());
          if (blocked) return res.status(409).json(blocked);
          if (systemdUpdate.isPending()) return res.status(409).json({ error: 'An update is already running.' });
          const userManagerFlags = startedByUserManager ? ['--user'] : [];
          fs.rmSync(failedMarkPath, { force: true });
          let updateJobName: string;
          try {
            updateJobName = await systemdUpdate.start({
              managerFlags: userManagerFlags,
              serviceUnit: systemdServiceUnit,
              serverPid: process.pid,
              release: openRetainedRelease(pmDetails.packagePath ?? webPackagePaths.root, pm),
              version: String(updateInfo.version),
              command: updateCmd,
              environment: [
                `--setenv=PATH=${process.env.PATH || ''}`,
                ...INSTALL_TARGET_ENV.filter((name) => process.env[name]).map((name) => `--setenv=${name}=${process.env[name]}`),
              ],
            });
          } catch (error) {
            return res.status(409).json({ error: error instanceof Error ? error.message : 'Could not queue the update.' });
          }

          return res.json({
            success: true,
            message: 'Update queued; OpenChamber will restart after installation completes',
            version: updateInfo.version,
            packageManager: pm,
            autoRestart: true,
            restartManager: 'systemd',
            jobId: updateJobName,
            logPath: startedByUserManager
              ? `journalctl --user-unit ${updateJobName}.service`
              : `journalctl -u ${updateJobName}.service`,
          });
        }

        if (supervisorRestartCommand) {
          if (supervisorUpdate) return answerSupervisorUpdate(supervisorUpdate);
          fs.rmSync(failedMarkPath, { force: true });
          let logFd: number | null = null;
          try {
            fs.mkdirSync(path.dirname(updateLogPath), { recursive: true });
            fs.writeFileSync(updateLogPath, `${buildLogPreamble('supervisor', 'supervisor')}\n`, { encoding: 'utf8', flag: 'a' });
            logFd = fs.openSync(updateLogPath, 'a');
          } catch (logError) {
            console.warn('Failed to open update log file, continuing without log capture:', logError);
          }

          const startedUpdate = { version: updateInfo.version, packageManager: pm };
          supervisorUpdate = startedUpdate;
          const finishSupervisorUpdate = (failure: string | null) => {
            supervisorUpdate = null;
            if (!failure) return;
            console.error(`Update failed, this server keeps running: ${failure}`);
            try {
              fs.writeFileSync(failedMarkPath, '', 'utf8');
            } catch (markError) {
              console.warn('Failed to record update failure mark:', markError);
            }
          };
          console.log(`\nInstalling update using ${pm} (supervisor mode)...`);
          try {
            const child = spawnChild('sh', ['-c', `(${updateCmd}) && ${supervisorRestartCommand}`], {
              detached: true,
              stdio: logFd !== null ? ['ignore', logFd, logFd] : 'ignore',
              env: process.env,
            });
            child.on('error', (spawnError) => finishSupervisorUpdate(spawnError.message));
            child.on('close', (code) => finishSupervisorUpdate(code === 0 ? null : `exit code ${code}`));
            child.unref();
          } catch (spawnError) {
            supervisorUpdate = null;
            throw spawnError;
          } finally {
            if (logFd !== null) fs.closeSync(logFd);
          }
          return answerSupervisorUpdate(startedUpdate);
        }
      }

      const isWindows = process.platform === 'win32';
      const quotePosix = (value: string) => `'${String(value).replace(/'/g, "'\\''")}'`;
      const quoteCmd = (value: string) => {
        const stringValue = String(value);
        return `"${stringValue.replace(/"/g, '""')}"`;
      };

      let restartCmd = '';
      if (isLaunchdService) {
        const quotedPlistPath = quotePosixShell(launchdPlistPath);
        restartCmd = `launchctl kickstart -k gui/$(id -u)/${LAUNCHD_SERVICE_ID} || launchctl bootstrap gui/$(id -u) ${quotedPlistPath}`;
      } else {
        const cliPath = cliEntry;
        const restartParts = [
          isWindows ? quoteCmd(process.execPath) : quotePosix(process.execPath),
          isWindows ? quoteCmd(cliPath) : quotePosix(cliPath),
          'serve',
          '--port',
          String(storedOptions.port),
        ];
        let restartCmdPrimary = restartParts.join(' ');
        let restartCmdFallback = `openchamber serve --port ${storedOptions.port}`;
        if (storedOptions.host) {
          if (!isString(storedOptions.host)) throw new TypeError('storedOptions.host.replace is not a function');
          if (isWindows) {
            const escapedHost = storedOptions.host.replace(/"/g, '""');
            restartCmdPrimary += ` --host "${escapedHost}"`;
            restartCmdFallback += ` --host "${escapedHost}"`;
          } else {
            const escapedHost = storedOptions.host.replace(/'/g, "'\\''");
            restartCmdPrimary += ` --host '${escapedHost}'`;
            restartCmdFallback += ` --host '${escapedHost}'`;
          }
        }
        if (storedOptions.apiOnly === true) {
          restartCmdPrimary += ' --api-only';
          restartCmdFallback += ' --api-only';
        }
        restartCmd = `(${restartCmdPrimary}) || (${restartCmdFallback})`;
      }
      const logPreamble = buildLogPreamble('restart', restartCmd || 'service-manager');

      const shell = isWindows ? (process.env.ComSpec || 'cmd.exe') : 'sh';
      const shellFlag = isWindows ? '/c' : '-c';
      const windowsScriptPath = path.join(openchamberDataDir, 'update-install.cmd');
      if (isWindows) {
        try {
          fs.mkdirSync(path.dirname(windowsScriptPath), { recursive: true });
          fs.writeFileSync(windowsScriptPath, buildWindowsUpdateScript({ logPreamble, updateCmd, restartCmd, failedMarkPath }), 'utf8');
        } catch (scriptError) {
          console.error('Failed to write the update script, update not started:', scriptError);
          return res.status(500).json({
            error: `Could not write the update script at ${windowsScriptPath}: ${scriptError instanceof Error ? scriptError.message : String(scriptError)}`,
          });
        }
      }

      fs.rmSync(failedMarkPath, { force: true });

      res.json({
        success: true,
        message: 'Update starting, server will restart shortly',
        version: updateInfo.version,
        packageManager: pm,
        autoRestart: true,
        restartManager: isForegroundService ? 'service' : 'cli',
      });

      setTimeout(async () => {
        console.log(`\nInstalling update using ${pm}...`);
        console.log(`Running: ${updateCmd}`);
        console.log(logPreamble);

        const script = isWindows
          ? windowsScriptPath
          : `
            printf '%s\n' ${quotePosix(logPreamble)}
            sleep 2
            ${updateCmd}
            if [ $? -eq 0 ]; then
              echo "Update successful, restarting OpenChamber..."
            else
              echo "Update failed, starting the installed version again..."
              : > ${quotePosix(failedMarkPath)}
            fi
            ${restartCmd || 'echo "Service manager will restart OpenChamber."'}
          `;

        let shutdownLimit: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([
          gracefulShutdown({ exitProcess: false }).catch((shutdownError) => {
            console.warn('Failed to close the server before the update script:', shutdownError);
          }),
          new Promise<void>((resolve) => { shutdownLimit = setTimeout(resolve, UPDATE_SHUTDOWN_LIMIT_MS); }),
        ]);
        clearTimeout(shutdownLimit);
        if (isWindows) {
          try {
            server.close();
          } catch (closeError) {
            console.warn('Failed to close the listener before the update script:', closeError);
          }
        }

        let exitCode = 0;
        try {
          let logFd: number | null = null;
          try {
            fs.mkdirSync(path.dirname(updateLogPath), { recursive: true });
            logFd = fs.openSync(updateLogPath, 'a');
          } catch (logError) {
            console.warn('Failed to open update log file, continuing without log capture:', logError);
          }

          const child = spawnChild(shell, [shellFlag, script], {
            detached: true,
            stdio: logFd !== null ? ['ignore', logFd, logFd] : 'ignore',
            env: storedOptions.uiPassword
              ? withUserEnv(process.env, { OPENCHAMBER_UI_PASSWORD: storedOptions.uiPassword })
              : process.env,
            windowsHide: true,
          });
          child.unref();

          if (logFd !== null) {
            try {
              fs.closeSync(logFd);
            } catch {
              void 0;
            }
          }
          console.log('Update process spawned, exiting...');
        } catch (spawnError) {
          exitCode = 1;
          console.error('Failed to start the update script:', spawnError);
        }

        setTimeout(() => {
          process.exit(exitCode);
        }, 500);
      }, 500);
    } catch (error) {
      console.error('Failed to install update:', error);
      res.status(500).json({
        error: error instanceof Error ? error.message : 'Failed to install update',
      });
    }
  });

  app.get('/api/openchamber/models-metadata', async (_req, res) => {
    try {
      const { getModelsMetadataJson } = await import('../opencode/models-metadata.js');
      const { json, fromCache, stale } = await getModelsMetadataJson({
        url: modelsDevApiUrl,
        ttlMs: modelsMetadataCacheTtl,
      });
      res.setHeader('Cache-Control', fromCache && !stale ? 'public, max-age=60' : 'public, max-age=300');
      res.type('json').send(json);
    } catch (error) {
      console.warn('Failed to fetch models.dev metadata via server:', error);
      const statusCode = hasErrorName(error) && (error.name === 'TimeoutError' || error.name === 'AbortError') ? 504 : 502;
      res.status(statusCode).json({ error: 'Failed to retrieve model metadata' });
    }
  });

  app.get('/api/zen/models', async (_req, res) => {
    try {
      const models = await fetchFreeZenModels();
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.json({ models });
    } catch (error) {
      console.warn('Failed to fetch zen models:', error);
      const cachedZenModels = getCachedZenModels();
      if (cachedZenModels) {
        res.setHeader('Cache-Control', 'public, max-age=60');
        res.json(cachedZenModels);
      } else {
        const statusCode = hasErrorName(error) && error.name === 'AbortError' ? 504 : 502;
        res.status(statusCode).json({ error: 'Failed to retrieve zen models' });
      }
    }
  });
};
