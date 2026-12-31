import { isEnterpriseMode, publicEnterprisePolicy } from '../enterprise-mode.js';
import { isOpenCodeOlderThan } from '../opencode/compatibility.js';
import { isRecord } from '../shared/object-guards.js';
import { isDoNotTrackSet } from '../usage-reporting.js';
import { binding } from '../../native.js';
import type { Query, Request, Response } from '../shared/http-contracts.js';
import type { UpdateCheckOptions, UpdateCheckResult } from '../../../contracts/lib/package-manager.js';
import type * as API from '../../../contracts/lib/self-update/openchamber-routes.js';
import { createInstaller } from './install.js';
import { createLaunchReader, systemdUnit } from './launch.js';
import { createSystemdUpdate } from './systemd-install.js';
export type * from '../../../contracts/lib/self-update/openchamber-routes.js';

type Dependencies = API.OpenChamberRouteDependencies;
type UpdateInfo = Omit<UpdateCheckResult, 'currentVersion' | 'body'> & {
  currentVersion?: UpdateCheckResult['currentVersion']; body?: string | null | undefined;
  installBlocked?: string; updateOwner?: string;
};
const skipsOnboarding = binding<(env: NodeJS.ProcessEnv) => boolean>('selfUpdate.onboarding');
const requestOf = binding<(query: Query, agent: string | undefined, hub: boolean, version: string) => UpdateCheckOptions>('selfUpdate.request');

const ENTERPRISE_ERROR = 'Updates of this machine are managed by your organization. Update OpenChamber on the machine itself.';
const CONTAINER_ERROR = 'OpenChamber can\'t confirm that this container\'s server would start again after an update, so nothing was installed. Update it from the computer that runs the container: pull or build an image with the new version and recreate the container. If OpenChamber was installed inside the container with a package manager, install the new version with that package manager through docker exec, then run docker restart.';
const NO_DESKTOP_UPDATER = { code: 'DESKTOP_UPDATER_UNAVAILABLE', error: 'The desktop updater is not available.' };

function createDesktopUpdate(updater: Dependencies['desktopUpdater']) {
  let restartError: string | null = null;
  return {
    async check(res: Response, wantsStatus: boolean) {
      if (restartError && wantsStatus) return res.status(503).json({ code: 'DESKTOP_UPDATE_RESTART_FAILED', error: restartError });
      if (!updater) return res.status(503).json({ available: false, ...NO_DESKTOP_UPDATER });
      const info: UpdateInfo = { ...await updater.check(), packageManager: 'electron', updateOwner: 'electron-updater' };
      return res.json(info);
    },
    async install(res: Response) {
      if (!updater) return res.status(503).json(NO_DESKTOP_UPDATER);
      restartError = null;
      const info = await updater.install();
      if (!info?.available) return res.status(400).json({ error: 'No update available' });
      if (info.installBlocked === 'desktop-host') {
        return res.status(409).json({ code: 'DESKTOP_UPDATE_LOCAL_ONLY', error: 'Update OpenChamber on the computer it runs on.' });
      }
      res.json({
        success: true, message: 'Desktop update downloaded, host will restart shortly', version: info.version, packageManager: 'electron',
        updateOwner: 'electron-updater', autoRestart: true, restartManager: 'electron-updater',
      });
      setImmediate(async () => {
        try {
          await updater.restart();
        } catch (error) {
          restartError = error instanceof Error ? error.message : 'Failed to restart after desktop update';
          console.error('Failed to restart after desktop update:', error);
        }
      });
    },
  };
}

function registerCatalogRoutes(app: Parameters<typeof API.registerOpenChamberRoutes>[0], dependencies: Dependencies) {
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
    if (!releases) return res.status(502).json({ error: 'Release notes are unavailable' });
    res.json({ releases });
  });

  app.get('/api/openchamber/models-metadata', async (req, res) => {
    try {
      const { getModelsMetadataJson, selectModelsMetadataJson } = await import('../opencode/models-metadata.js');
      const { json, fromCache, stale } = await getModelsMetadataJson({
        url: dependencies.modelsDevApiUrl, ttlMs: dependencies.modelsMetadataCacheTtl,
      });
      res.setHeader('Cache-Control', `public, max-age=${fromCache && !stale ? 60 : 300}`);
      const query = new URL(req.originalUrl || req.url, 'http://localhost').searchParams;
      const selection = { providers: query.getAll('provider'), models: query.getAll('model') };
      const selected = selection.providers.length > 0 || selection.models.length > 0;
      res.type('json').send(selected ? selectModelsMetadataJson(json, selection) : json);
    } catch (error) {
      console.warn('Failed to fetch models.dev metadata via server:', error);
      const timedOut = isRecord(error) && (error.name === 'TimeoutError' || error.name === 'AbortError');
      res.status(timedOut ? 504 : 502).json({ error: 'Failed to retrieve model metadata' });
    }
  });

  app.get('/api/zen/models', async (_req, res) => {
    const models = await dependencies.fetchFreeZenModels();
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.json({ models });
  });
}

export const registerOpenChamberRoutes: typeof API.registerOpenChamberRoutes = (app, dependencies) => {
  const { fs, path, process, openchamberVersion, openchamberDataDir, getOpenCodeCompatibility, isHubCaller, readUpdateShells } = dependencies;
  const failedMark = path.join(openchamberDataDir, 'update-install.failed');
  const isDesktop = () => process.env.OPENCHAMBER_RUNTIME === 'desktop';
  const launcher = createLaunchReader(dependencies);
  const desktop = createDesktopUpdate(dependencies.desktopUpdater);
  const systemdUpdate = createSystemdUpdate(readUpdateShells, () => fs.writeFileSync(failedMark, ''));
  const installer = createInstaller(dependencies, systemdUpdate, launcher.canQueueSystemdUpdate, failedMark);

  async function admit(req: Request, res: Response) {
    const hub = await isHubCaller(req).catch(() => false);
    const refused = hub && isEnterpriseMode();
    if (refused) res.status(403).json({ code: 'enterprise_mode', error: ENTERPRISE_ERROR });
    return { hub, refused };
  }

  async function openCodeShortfall(version: UpdateCheckResult['version']) {
    const { fetchRequiredOpenCodeVersion } = await import('../package-manager.js');
    const requiredOpenCodeVersion = await fetchRequiredOpenCodeVersion(version);
    if (!requiredOpenCodeVersion) return null;
    const openCodeVersion = (await getOpenCodeCompatibility().catch(() => null))?.version ?? null;
    return openCodeVersion && isOpenCodeOlderThan(openCodeVersion, requiredOpenCodeVersion)
      ? { requiredOpenCodeVersion, openCodeVersion } : null;
  }

  function answerStatus(res: Response) {
    const error = systemdUpdate.getRestartError();
    if (error) return res.status(503).json({ code: 'UPDATE_RESTART_FAILED', error });
    if (systemdUpdate.isPending()) return res.json({ available: true, currentVersion: openchamberVersion });
    if (!fs.existsSync(failedMark)) return null;
    return res.status(503).json({ code: 'UPDATE_INSTALL_FAILED', error: 'Update failed', currentVersion: openchamberVersion });
  }

  async function withBlock(info: UpdateInfo): Promise<UpdateInfo> {
    const { isUnmanagedInstall } = await import('../package-manager.js');
    const shortfall = await openCodeShortfall(info.version);
    const block = launcher.installBlock(isUnmanagedInstall() ? null : await launcher.read());
    const installBlocked = shortfall && block !== 'container' ? 'opencode-version' : block;
    return installBlocked ? { ...info, installBlocked, ...shortfall } : info;
  }

  app.get('/api/openchamber/enterprise-policy', (_req, res) => {
    res.json({ ...publicEnterprisePolicy(), doNotTrack: isDoNotTrackSet(), skipOnboarding: skipsOnboarding(process.env) });
  });

  app.get('/api/openchamber/update-shells', async (req, res) => {
    if ((await admit(req, res)).refused) return;
    res.setHeader('Cache-Control', 'no-store');
    res.json({ pid: process.pid, unit: systemdUnit(process.env), state: await readUpdateShells() });
  });

  app.get('/api/openchamber/update-check', async (req, res) => {
    try {
      const { hub, refused } = await admit(req, res);
      if (refused) return;
      const options = requestOf(req.query, req.headers['user-agent'], hub, openchamberVersion);
      const wantsStatus = req.query.updateStatus === 'true';
      if (isDesktop() && options.appType === 'web') return await desktop.check(res, wantsStatus);
      if (wantsStatus && answerStatus(res)) return;
      const { checkForUpdates } = await import('../package-manager.js');
      if (systemdUpdate.getRestartError() || systemdUpdate.isPending()) options.currentVersion = openchamberVersion;
      const info = await checkForUpdates(options);
      res.json(info?.available && options.appType === 'web' ? await withBlock(info) : info);
    } catch (error) {
      console.error('Failed to check for updates:', error);
      res.status(500).json({ available: false, error: error instanceof Error ? error.message : 'Failed to check for updates' });
    }
  });

  app.post('/api/openchamber/update-install', async (req, res) => {
    try {
      const { hub, refused } = await admit(req, res);
      if (refused) return;
      if (isDesktop()) return await desktop.install(res);
      if (installer.answerRunning(res)) return;
      const packages = await import('../package-manager.js');
      const options: UpdateCheckOptions = hub ? { reportUsage: false } : {};
      options.currentVersion = openchamberVersion;
      const info = await packages.checkForUpdates(options);
      if (!info.available) return res.status(400).json({ error: 'No update available' });

      const launch = packages.isUnmanagedInstall() ? null : await launcher.read();
      if (launcher.installBlock(launch) === 'container') {
        return res.status(409).json({ code: 'CONTAINER_UPDATE_MANUAL', error: CONTAINER_ERROR });
      }
      const shortfall = await openCodeShortfall(info.version);
      if (shortfall) {
        const { requiredOpenCodeVersion, openCodeVersion } = shortfall;
        return res.status(409).json({
          code: 'OPENCODE_TOO_OLD',
          error: `OpenChamber ${info.version} needs OpenCode ${requiredOpenCodeVersion}. This server has ${openCodeVersion}. Update OpenCode first.`,
          ...shortfall,
        });
      }
      if (!launch) {
        return res.status(409).json({ error: 'This copy can\'t update itself. Install the new version the way you installed it.' });
      }
      const manager = packages.detectPackageManagerDetails();
      const denied = packages.getNpmUpdatePermissionError(manager.packageManager);
      if (denied) {
        return res.status(409).json({ code: 'UPDATE_NPM_PERMISSION_DENIED', directory: denied.directory, error: denied.message });
      }
      const command = packages.getUpdateCommand(manager.packageManager, { targetVersion: info.version });
      await installer.install(res, { command, launch, manager, current: info.currentVersion, version: info.version });
    } catch (error) {
      console.error('Failed to install update:', error);
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to install update' });
    }
  });

  registerCatalogRoutes(app, dependencies);
};
