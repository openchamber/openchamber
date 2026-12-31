import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { bloodLaunchIdentity } from './blood.mjs';

const PREFIX = 'OPENCHAMBER_SERVICE_';
const envSnapshotSchema = z.record(z.string(), z.string());
const DEFAULT_LEASE_GRACE_MS = 10_000;

export const launchKeyFor = (settingsPath, config, launch) => crypto.createHash('sha256')
  .update(JSON.stringify([path.resolve(settingsPath), config.bindHost, config.uiPassword ?? '', config.lanActive,
    ...(launch?.bloodRoot ? [bloodLaunchIdentity(launch.bloodRoot, launch.opencodeCwd), config.lanBlockedReason ?? null] : [])]))
  .digest('hex').slice(0, 16);

const writeEnvSnapshot = (runDir, snapshot) => {
  if (!snapshot) return '';
  const file = path.join(runDir, `shell-env-${crypto.randomBytes(8).toString('hex')}.json`);
  fs.writeFileSync(file, JSON.stringify(snapshot), { mode: 0o600 });
  return file;
};

const takeEnvSnapshot = (file) => {
  if (!file) return null;
  try {
    const parsed = envSnapshotSchema.safeParse(JSON.parse(fs.readFileSync(file, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
};

export const buildServiceLaunchEnv = (baseEnv, launch, runDir) => ({
  ...baseEnv,
  ELECTRON_RUN_AS_NODE: '1',
  [`${PREFIX}USER_DATA`]: launch.userDataDir,
  [`${PREFIX}SETTINGS_PATH`]: launch.settingsPath,
  [`${PREFIX}APP_VERSION`]: launch.appVersion,
  [`${PREFIX}BUILD_ID`]: launch.buildId,
  [`${PREFIX}BLOOD_ROOT`]: launch.bloodRoot || '',
  [`${PREFIX}LOGIN_AGENT`]: launch.loginAgent ? '1' : '0',
  [`${PREFIX}PACKAGED`]: launch.packaged ? '1' : '0',
  [`${PREFIX}RESOURCES_PATH`]: launch.resourcesPath || '',
  [`${PREFIX}DIST_DIR`]: launch.distDir,
  [`${PREFIX}REGISTRY_ID`]: launch.registryId,
  [`${PREFIX}OPENCODE_CWD`]: launch.opencodeCwd,
  [`${PREFIX}BUILTIN_EXTENSIONS_DIR`]: launch.builtInExtensionsDir || '',
  [`${PREFIX}LOGIN_SHELL_ENV`]: runDir ? writeEnvSnapshot(runDir, launch.loginShellEnv) : '',
  [`${PREFIX}KEEP_RUNNING`]: launch.keepRunning ? '1' : '0',
  [`${PREFIX}NOTIFIER`]: launch.notifierPath || '',
  [`${PREFIX}APP_ID`]: launch.appId || '',
});

export const readServiceLaunch = (env) => {
  const read = (name) => {
    const value = env[`${PREFIX}${name}`] ?? '';
    delete env[`${PREFIX}${name}`];
    return value;
  };
  delete env.ELECTRON_RUN_AS_NODE;
  const launch = {
    userDataDir: read('USER_DATA'),
    settingsPath: read('SETTINGS_PATH'),
    appVersion: read('APP_VERSION'),
    buildId: read('BUILD_ID'),
    bloodRoot: read('BLOOD_ROOT') || null,
    loginAgent: read('LOGIN_AGENT') === '1',
    packaged: read('PACKAGED') === '1',
    resourcesPath: read('RESOURCES_PATH'),
    distDir: read('DIST_DIR'),
    registryId: read('REGISTRY_ID'),
    opencodeCwd: read('OPENCODE_CWD'),
    builtInExtensionsDir: read('BUILTIN_EXTENSIONS_DIR'),
    loginShellEnv: takeEnvSnapshot(read('LOGIN_SHELL_ENV')),
    keepRunning: read('KEEP_RUNNING') === '1',
    notifierPath: read('NOTIFIER'),
    appId: read('APP_ID') || 'OpenChamber',
    leaseGraceMs: Number(read('LEASE_GRACE_MS')) || DEFAULT_LEASE_GRACE_MS,
  };
  if (!launch.userDataDir || !launch.settingsPath) throw new Error('The OpenChamber server was started without its launch settings');
  return launch;
};
