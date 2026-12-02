import { z } from 'zod';

const PREFIX = 'OPENCHAMBER_SERVICE_';
const envSnapshotSchema = z.record(z.string(), z.string());
const DEFAULT_LEASE_GRACE_MS = 10_000;

const encodeEnvSnapshot = (snapshot) => (snapshot ? Buffer.from(JSON.stringify(snapshot)).toString('base64') : '');

const decodeEnvSnapshot = (encoded) => {
  if (!encoded) return null;
  try {
    const parsed = envSnapshotSchema.safeParse(JSON.parse(Buffer.from(encoded, 'base64').toString('utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
};

export const buildServiceLaunchEnv = (baseEnv, launch) => ({
  ...baseEnv,
  ELECTRON_RUN_AS_NODE: '1',
  [`${PREFIX}USER_DATA`]: launch.userDataDir,
  [`${PREFIX}SETTINGS_PATH`]: launch.settingsPath,
  [`${PREFIX}APP_VERSION`]: launch.appVersion,
  [`${PREFIX}BUILD_ID`]: launch.buildId,
  [`${PREFIX}PACKAGED`]: launch.packaged ? '1' : '0',
  [`${PREFIX}RESOURCES_PATH`]: launch.resourcesPath || '',
  [`${PREFIX}DIST_DIR`]: launch.distDir,
  [`${PREFIX}REGISTRY_ID`]: launch.registryId,
  [`${PREFIX}OPENCODE_CWD`]: launch.opencodeCwd,
  [`${PREFIX}BUILTIN_EXTENSIONS_DIR`]: launch.builtInExtensionsDir || '',
  [`${PREFIX}LOGIN_SHELL_ENV`]: encodeEnvSnapshot(launch.loginShellEnv),
  [`${PREFIX}KEEP_RUNNING`]: launch.keepRunning ? '1' : '0',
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
    packaged: read('PACKAGED') === '1',
    resourcesPath: read('RESOURCES_PATH'),
    distDir: read('DIST_DIR'),
    registryId: read('REGISTRY_ID'),
    opencodeCwd: read('OPENCODE_CWD'),
    builtInExtensionsDir: read('BUILTIN_EXTENSIONS_DIR'),
    loginShellEnv: decodeEnvSnapshot(read('LOGIN_SHELL_ENV')),
    keepRunning: read('KEEP_RUNNING') === '1',
    leaseGraceMs: Number(read('LEASE_GRACE_MS')) || DEFAULT_LEASE_GRACE_MS,
  };
  if (!launch.userDataDir || !launch.settingsPath) throw new Error('The OpenChamber server was started without its launch settings');
  return launch;
};
