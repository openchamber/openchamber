import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { parseJsonFileText } from '../../host-shared/lib/shared/json-values.js';
import { desktopBloodRoot } from './blood.mjs';

const AGENT_LAUNCH_FILE = 'server-agent.json';
const AGENT_PLIST_SUFFIX = '.server.plist';
const AGENT_ENV_KEYS = ['OPENCHAMBER_DATA_DIR', 'OPENCHAMBER_RELAY_HOST', 'XDG_DATA_HOME', 'XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'XDG_CACHE_HOME'];

const agentLaunchSchema = z.object({
  userDataDir: z.string().min(1),
  settingsPath: z.string().min(1),
  logsDir: z.string().min(1),
  resourcesPath: z.string(),
  distDir: z.string(),
  registryId: z.string(),
  opencodeCwd: z.string(),
  builtInExtensionsDir: z.string().optional().default(''),
  notifierPath: z.string().optional().default(''),
  appId: z.string().optional().default(''),
  env: z.record(z.string(), z.string()).optional().default({}),
});

const bundleContentsOf = (mainExecutable) => path.resolve(mainExecutable, '..', '..');

const bundleContentsOfHelper = (helperExecutable) => path.resolve(helperExecutable, '..', '..', '..', '..', '..');

const readBundleIdentifier = (contents) => {
  try {
    const plist = fs.readFileSync(path.join(contents, 'Info.plist'), 'utf8');
    return /<key>CFBundleIdentifier<\/key>\s*<string>([^<]+)<\/string>/.exec(plist)?.[1] ?? null;
  } catch {
    return null;
  }
};

const agentLaunchPath = (bundleId, home = os.homedir()) => path.join(home, 'Library', 'Application Support', bundleId, AGENT_LAUNCH_FILE);

export const findAgentServiceName = (contents) => {
  try {
    return fs.readdirSync(path.join(contents, 'Library', 'LaunchAgents')).find((name) => name.endsWith(AGENT_PLIST_SUFFIX)) ?? null;
  } catch {
    return null;
  }
};

const dataLocationEnv = (env) => Object.fromEntries(AGENT_ENV_KEYS.filter((key) => env[key]).map((key) => [key, env[key]]));

export const writeAgentLaunch = ({ mainExecutable, launch, logsDir, home, env = process.env }) => {
  const bundleId = readBundleIdentifier(bundleContentsOf(mainExecutable));
  if (!bundleId) return null;
  const file = agentLaunchPath(bundleId, home);
  const record = agentLaunchSchema.parse({ ...launch, logsDir, builtInExtensionsDir: launch.builtInExtensionsDir ?? '', env: dataLocationEnv(env) });
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  fs.writeFileSync(file, JSON.stringify(record), { mode: 0o600 });
  return file;
};

export const readAgentLaunch = ({ helperExecutable, home }) => {
  const contents = bundleContentsOfHelper(helperExecutable);
  const bundleId = readBundleIdentifier(contents);
  if (!bundleId) return null;
  let record;
  try {
    record = agentLaunchSchema.parse(parseJsonFileText(fs.readFileSync(agentLaunchPath(bundleId, home), 'utf8')));
  } catch {
    return null;
  }
  const resourcesPath = path.join(contents, 'Resources');
  const savedContents = record.resourcesPath ? path.dirname(record.resourcesPath) : '';
  const rebase = (value) => (savedContents && value.startsWith(`${savedContents}${path.sep}`) ? contents + value.slice(savedContents.length) : value);
  return {
    ...record,
    resourcesPath,
    bloodRoot: desktopBloodRoot({ packaged: true, resourcesPath }),
    loginAgent: true,
    distDir: rebase(record.distDir),
    builtInExtensionsDir: rebase(record.builtInExtensionsDir),
    notifierPath: rebase(record.notifierPath),
    entryPath: path.join(resourcesPath, 'app.asar', 'dist-bundle', 'service.mjs'),
    packageJsonPath: path.join(resourcesPath, 'app.asar', 'package.json'),
  };
};

export const createMacLoginAgent = ({ app, mainExecutable }) => {
  const serviceName = findAgentServiceName(bundleContentsOf(mainExecutable));
  const options = { type: 'agentService', serviceName };
  return {
    available: Boolean(serviceName),
    enabled: () => Boolean(serviceName) && app.getLoginItemSettings(options).status === 'enabled',
    set: (enabled) => {
      if (!serviceName) return false;
      app.setLoginItemSettings({ ...options, openAtLogin: enabled });
      const registered = app.getLoginItemSettings(options).status === 'enabled';
      if (enabled && registered) app.setLoginItemSettings({ openAtLogin: false });
      return registered;
    },
  };
};

export const reconcileMacLoginItems = ({ app, agent, wantsAgent, backgroundArg, log }) => {
  if (!agent.available) return;
  const agentOn = agent.enabled();
  const appOn = app.getLoginItemSettings().openAtLogin === true;
  if (wantsAgent && appOn && !agentOn) {
    if (agent.set(true)) log?.info('[service] login item moved to the server login agent');
  } else if (wantsAgent && appOn) {
    app.setLoginItemSettings({ openAtLogin: false });
  } else if (!wantsAgent && agentOn) {
    app.setLoginItemSettings({ openAtLogin: true, args: [backgroundArg] });
    agent.set(false);
    log?.info('[service] login agent replaced by the app login item');
  }
};
