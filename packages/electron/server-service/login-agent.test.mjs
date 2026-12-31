import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { createMacLoginAgent, findAgentServiceName, readAgentLaunch, reconcileMacLoginItems, writeAgentLaunch } from './login-agent.mjs';
import { buildServiceLaunchEnv, launchKeyFor, readServiceLaunch } from './launch.mjs';
import { bloodPlatform } from '../blood-platform.mjs';

const roots = [];
afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

const makeBundle = (root, name, bundleId) => {
  const contents = path.join(root, `${name}.app`, 'Contents');
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Library', 'LaunchAgents'), { recursive: true });
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<plist><dict><key>CFBundleIdentifier</key>\n<string>${bundleId}</string></dict></plist>`);
  fs.writeFileSync(path.join(contents, 'Library', 'LaunchAgents', `${bundleId}.server.plist`), '<plist/>');
  return {
    contents,
    main: path.join(contents, 'MacOS', name),
    helper: path.join(contents, 'Frameworks', `${name} Helper.app`, 'Contents', 'MacOS', `${name} Helper`),
  };
};

const launchFor = (resourcesPath, userDataDir) => ({
  userDataDir,
  settingsPath: path.join(userDataDir, 'settings.json'),
  resourcesPath,
  distDir: path.join(resourcesPath, 'web-dist'),
  registryId: 'desktop',
  opencodeCwd: '/tmp/cwd',
  builtInExtensionsDir: path.join(resourcesPath, 'app.asar.unpacked', 'ext'),
  notifierPath: path.join(resourcesPath, '..', 'Helpers', 'OpenChamber Notifications.app', 'Contents', 'MacOS', 'OpenChamber Notifications'),
  appId: 'dev.openchamber.desktop',
});

describe('the macOS login agent', () => {
  test('finds only the launch its own app saved, so a test build never starts the real app\'s server', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-agent-'));
    roots.push(root);
    const home = path.join(root, 'home');
    const real = makeBundle(path.join(root, 'apps'), 'OpenChamber', 'dev.openchamber.desktop');
    const test = makeBundle(path.join(root, 'test'), 'OpenChamber', 'dev.openchamber.sptest');
    writeAgentLaunch({ mainExecutable: real.main, launch: launchFor(path.join(real.contents, 'Resources'), '/real/profile'), logsDir: '/real/logs', home, env: { OPENCHAMBER_DATA_DIR: '/real/data', XDG_DATA_HOME: '/real/xdg', OPENAI_API_KEY: 'sk-secret' } });

    expect(readAgentLaunch({ helperExecutable: test.helper, home })).toBeNull();
    const launch = readAgentLaunch({ helperExecutable: real.helper, home });
    expect(launch?.userDataDir).toBe('/real/profile');
    expect(launch?.env).toEqual({ OPENCHAMBER_DATA_DIR: '/real/data', XDG_DATA_HOME: '/real/xdg' });
    expect(launch?.entryPath).toBe(path.join(real.contents, 'Resources', 'app.asar', 'dist-bundle', 'service.mjs'));
  });

  test('takes bundle paths from the bundle it runs from, so an updated or moved app starts its own files', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-agent-'));
    roots.push(root);
    const home = path.join(root, 'home');
    const moved = makeBundle(path.join(root, 'moved'), 'OpenChamber', 'dev.openchamber.desktop');
    writeAgentLaunch({ mainExecutable: moved.main, launch: launchFor('/Applications/OpenChamber.app/Contents/Resources', '/profile'), logsDir: '/logs', home });
    const launch = readAgentLaunch({ helperExecutable: moved.helper, home });
    const resources = path.join(moved.contents, 'Resources');
    expect(launch?.distDir).toBe(path.join(resources, 'web-dist'));
    expect(launch?.notifierPath).toBe(path.join(moved.contents, 'Helpers', 'OpenChamber Notifications.app', 'Contents', 'MacOS', 'OpenChamber Notifications'));
    expect(launch?.builtInExtensionsDir).toBe(path.join(resources, 'app.asar.unpacked', 'ext'));
    expect(fs.statSync(path.join(home, 'Library', 'Application Support', 'dev.openchamber.desktop', 'server-agent.json')).mode & 0o777).toBe(0o600);
  });

  test('registers the bundled agent and turns the app login item off', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-agent-'));
    roots.push(root);
    const bundle = makeBundle(root, 'OpenChamber', 'dev.openchamber.desktop');
    expect(findAgentServiceName(bundle.contents)).toBe('dev.openchamber.desktop.server.plist');
    const calls = [];
    let status = 'not-registered';
    const app = {
      setLoginItemSettings: (options) => {
        calls.push(options);
        if (options.type === 'agentService') status = options.openAtLogin ? 'enabled' : 'not-registered';
      },
      getLoginItemSettings: () => ({ status }),
    };
    const agent = createMacLoginAgent({ app, mainExecutable: bundle.main });
    expect(agent.set(true)).toBe(true);
    expect(calls).toEqual([
      { type: 'agentService', serviceName: 'dev.openchamber.desktop.server.plist', openAtLogin: true },
      { openAtLogin: false },
    ]);
    expect(agent.enabled()).toBe(true);
    expect(agent.set(false)).toBe(false);
  });

  test('login after a bundle move starts its native server and reuses it only for matching LAN settings', () => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-agent-native-'));
    roots.push(home);
    const bundle = makeBundle(home, 'Moved', 'dev.openchamber.test');
    const root = path.join(bundle.contents, 'Resources', 'openchamber-native');
    fs.mkdirSync(path.join(root, 'bin'), { recursive: true });
    fs.writeFileSync(path.join(root, bloodPlatform().launcher), '', { mode: 0o700 });
    fs.writeFileSync(path.join(root, 'SHA256SUMS'), 'new build');
    writeAgentLaunch({ mainExecutable: bundle.main, launch: launchFor('/old/Resources', '/profile'), logsDir: '/logs', home });
    const agent = readAgentLaunch({ helperExecutable: bundle.helper, home });
    const env = buildServiceLaunchEnv({}, { ...agent, packaged: true });
    const service = readServiceLaunch(env);
    expect(service.bloodRoot).toBe(fs.realpathSync(root));
    expect(service.loginAgent).toBe(true);
    expect(env).toEqual({});
    const key = (launch, lanBlockedReason) => launchKeyFor(service.settingsPath, {
      bindHost: '127.0.0.1', lanActive: false, lanBlockedReason,
    }, launch);
    const main = { ...agent, loginAgent: false };
    expect(key(service, null)).toBe(key(main, null));
    expect(key(service, null)).not.toBe(key(main, 'missing-password'));
  });

  const loginItems = ({ agentOn = false, appOn = false, agentRegisters = true } = {}) => {
    const items = { agent: agentOn, app: appOn, appArgs: [] };
    const app = {
      setLoginItemSettings: (options) => {
        if (options.type === 'agentService') items.agent = options.openAtLogin && agentRegisters;
        else {
          items.app = options.openAtLogin;
          items.appArgs = options.args ?? [];
        }
      },
      getLoginItemSettings: (options) => (options?.type === 'agentService' ? { status: items.agent ? 'enabled' : 'not-registered' } : { openAtLogin: items.app }),
    };
    return { items, app };
  };

  const reconcile = (state, wantsAgent) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-agent-'));
    roots.push(root);
    const bundle = makeBundle(root, 'OpenChamber', 'dev.openchamber.desktop');
    const { items, app } = loginItems(state);
    reconcileMacLoginItems({ app, agent: createMacLoginAgent({ app, mainExecutable: bundle.main }), wantsAgent, backgroundArg: '--background' });
    return items;
  };

  test('start at login follows keep running: one registration, never both, never lost', () => {
    expect(reconcile({ appOn: true }, true)).toMatchObject({ agent: true, app: false });
    expect(reconcile({ agentOn: true, appOn: true }, true)).toMatchObject({ agent: true, app: false });
    expect(reconcile({ agentOn: true }, false)).toEqual({ agent: false, app: true, appArgs: ['--background'] });
    expect(reconcile({}, true)).toMatchObject({ agent: false, app: false });
    expect(reconcile({}, false)).toMatchObject({ agent: false, app: false });
  });

  test('keeps the app login item when the agent cannot be registered', () => {
    expect(reconcile({ appOn: true, agentRegisters: false }, true)).toMatchObject({ agent: false, app: true });
  });
});
