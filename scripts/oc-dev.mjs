#!/usr/bin/env node
/**
 * OpenChamber local development helper.
 *
 * This script owns the interactive `bun run oc-dev` menu and the equivalent
 * non-interactive commands for common local workflows: web deploys, mobile
 * builds/device deploys, Electron, VS Code, and maintainer release tasks.
 *
 * Personal or machine-specific options are intentionally kept out of git.
 * The only supported user config is:
 *
 *   ~/.config/openchamber/oc-dev.json
 *
 * See `scripts/oc-dev.config.example.json` for the shape. The config can set
 * local device/app preferences such as `ios.deviceName`, `ios.useXcodeBeta`,
 * `ios.xcodeAppName`, and `electron.opencodeConfigDir` (prefilled when the
 * Electron start asks for a separate OpenCode config directory), and can
 * define `remoteDeployments`. Remote deploy
 * menu entries are shown only when configured. Maintainer-only actions such as
 * release creation are hidden unless `features.releaseTools` is true.
 *
 * Menus are platform-aware: macOS-only iOS/Xcode actions are hidden off macOS.
 * Direct unsupported commands fail with a clear error instead of relying on
 * prompts for safety.
 */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, rmSync, statSync, unlinkSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { cancel, intro, isCancel, log, outro, select, text } from '@clack/prompts';
import { RELEASE_PACKAGE_FILES } from './bump-version.mjs';
import { pointSdkAtArchive } from './lib/sdk-override.mjs';
import { installedWebCli, installedWebCliProbe } from './lib/installed-web-cli.mjs';
import { installElectronScript } from './lib/install-electron-script.mjs';
import { rebuildServerVerdict, rebuildServerWarning, waitForIdleServer } from './lib/rebuild-server-guard.mjs';
import { serviceBuildId } from '../packages/electron/server-service/build-id.mjs';
import { probeRunningService } from '../packages/electron/server-service/probe.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const configPath = path.join(os.homedir(), '.config', 'openchamber', 'oc-dev.json');

const GLOBAL_PORT = '2606';
const TESTING_PORT = '1202';
const TESTING_DIR = 'testing-dev';
const REMOTE_RUNTIME_ENV = 'PATH=$HOME/.opencode/bin:$HOME/.local/bin:$HOME/.bun/bin:$PATH; if [ -z "${OPENCODE_BINARY:-}" ]; then OPENCODE_CANDIDATE=$(command -v opencode 2>/dev/null || true); if [ -n "$OPENCODE_CANDIDATE" ]; then export OPENCODE_BINARY="$OPENCODE_CANDIDATE"; fi; fi';

const isTty = Boolean(process.stdout.isTTY) && Boolean(process.stdin.isTTY);
const isMac = process.platform === 'darwin';

function printHelp() {
  console.log(`Usage:
  bun run oc-dev [action] [options]
  node scripts/oc-dev.mjs [action] [options]

Actions:
  build-deploy-web                 Build web package and deploy
  remote-deploy-web                Deploy to configured remote target
  start-web-dev                    Start web development loop
  mobile-tools                     Mobile build/sync/deploy helper menu
  start-electron-app               Start Electron app in dev mode
  prepare-opencode-server          Bundle the OpenCode server for Electron
  build-electron-app               Build Electron app artifacts
  install-electron-app             macOS: build the app and replace /Applications/OpenChamber.app
                                   (asks first when the server restarts with sessions running;
                                   --now skips the question, without a terminal it waits for them)
  start-vscode-extension           Build + launch VS Code extension host
  install-vscode-extension-local   Build, package, and install local VSIX
  create-release                   Validate and bump release version

Options:
  -a, --action <action>
  --deployment-mode <global|testing>
  --remote-id <id>                 Remote deployment id from ${configPath}
  --target <test-api|test-ui>      Compatibility alias for remote deployment selection
  --web-mode <hmr|hmr-react-scan|hmr-lan>
  --mobile-task <task>
  --adb-address <host:port>        Wireless ADB address for android-connect
  --vsix-cleanup <delete|keep>
  --version <semver>
  --opencode-config-dir <path>     OpenCode config directory for the started Electron app
                                   (OPENCODE_CONFIG_DIR); lets a v2 checkout run beside a v1
                                   install without sharing opencode.json
  -h, --help

Mobile tasks:
  build, sync, android-devices, android-connect, android-deploy-usb, android-run, android-logcat,
  ios-sim-build, ios-sim-run, ios-sim-serve, ios-sim-kill, ios-device-sync-debug
`);
}

function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const readValue = () => {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) throw new Error(`Missing value for ${arg}`);
      index += 1;
      return value;
    };

    switch (arg) {
      case '-h':
      case '--help':
        options.help = true;
        break;
      case '-a':
      case '--action':
        options.action = readValue();
        break;
      case '--now':
        options.now = true;
        break;
      case '--deployment-mode':
        options.deploymentMode = readValue();
        break;
      case '--remote-id':
        options.remoteId = readValue();
        break;
      case '--target':
        options.target = readValue();
        break;
      case '--web-mode':
        options.webMode = readValue();
        break;
      case '--mobile-task':
        options.mobileTask = readValue();
        break;
      case '--adb-address':
        options.adbAddress = readValue();
        break;
      case '--vsix-cleanup':
        options.vsixCleanup = readValue();
        break;
      case '--version':
        options.version = readValue();
        break;
      case '--opencode-config-dir':
        options.opencodeConfigDir = readValue();
        break;
      default:
        if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
        if (options.action) throw new Error(`Unexpected argument: ${arg}`);
        options.action = arg;
        break;
    }
  }
  return options;
}

function loadConfig() {
  if (!existsSync(configPath)) return { remoteDeployments: [] };
  try {
    const parsed = JSON.parse(readFileSync(configPath, 'utf8'));
    return {
      ...parsed,
      remoteDeployments: Array.isArray(parsed.remoteDeployments) ? parsed.remoteDeployments : [],
    };
  } catch (error) {
    throw new Error(`Failed to read ${configPath}: ${error.message}`);
  }
}

function quote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd || repoRoot,
    env: { ...process.env, ...(options.env || {}) },
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    shell: options.shell || false,
  });
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(`${options.label || [command, ...args].join(' ')} failed`);
  }
  return result.stdout?.trim() || '';
}

// VS Code's `code` is a .cmd shim on Windows, and Node spawns those only
// through a shell, which then needs each argument quoted.
function runCode(args, options = {}) {
  if (process.platform !== 'win32') return run('code', args, options);
  return run('code', args.map((arg) => `"${arg}"`), { ...options, shell: true, label: options.label || ['code', ...args].join(' ') });
}

function step(label, fn) {
  log.step(label);
  const result = fn();
  log.success(`${label} completed`);
  return result;
}

// The release notes source plus the files generated from it; all go into the release commit.
// CHANGELOG.md is legacy (older installs read it for update notes); it is
// refreshed only while it exists.
const RELEASE_CHANGELOG_FILES = ['changelog', 'packages/vscode/CHANGELOG.md', ...(existsSync(path.join(repoRoot, 'CHANGELOG.md')) ? ['CHANGELOG.md'] : [])];

function printReleaseNextSteps(version) {
  log.success(`Release v${version} prepared locally`);
  log.info('Next steps (only the release files are staged, unrelated changes stay out):');
  console.log(`  git add ${[...RELEASE_PACKAGE_FILES, 'bun.lock', ...RELEASE_CHANGELOG_FILES].join(' ')}`);
  console.log(`  git commit -m "release v${version}"`);
  console.log(`  git tag v${version}`);
  console.log(`  git push origin main v${version}`);
  console.log('');
  console.log('Pushing the tag is what starts the GitHub Actions release; pushing main alone does not.');
}

function normalizeAction(action = '') {
  const normalized = action.toLowerCase();
  const aliases = {
    'deploy-web': 'build-deploy-web',
    'build/deploy-web': 'build-deploy-web',
    'web-dev': 'start-web-dev',
    mobile: 'mobile-tools',
    'mobile-menu': 'mobile-tools',
    'remote-deploy-web': 'remote-deploy-web',
    'electron-dev': 'start-electron-app',
    'opencode-server': 'prepare-opencode-server',
    'electron-opencode-server': 'prepare-opencode-server',
    'electron-build': 'build-electron-app',
    'electron-install': 'install-electron-app',
    'rebuild-desktop': 'install-electron-app',
    'vscode-dev': 'start-vscode-extension',
    'vscode-install-local': 'install-vscode-extension-local',
    release: 'create-release',
  };
  return aliases[normalized] || normalized;
}

function ensurePromptable() {
  if (!isTty) throw new Error('Missing required option and no TTY is available for prompting.');
}

async function chooseValue(current, choices, message) {
  if (current) return current;
  ensurePromptable();
  const value = await select({ message, options: choices });
  if (isCancel(value)) {
    cancel('Operation cancelled.');
    process.exit(130);
  }
  return value;
}

async function chooseText(current, message, placeholder) {
  if (current) return current;
  ensurePromptable();
  const value = await text({ message, placeholder });
  if (isCancel(value)) {
    cancel('Operation cancelled.');
    process.exit(130);
  }
  return value;
}

function validateAdbAddress(address) {
  const normalized = String(address || '').trim();
  if (!/^[^\s:]+:\d{1,5}$/.test(normalized)) {
    throw new Error('Invalid wireless ADB address. Use host:port, e.g. 192.168.1.139:38181');
  }
  const port = Number(normalized.split(':').at(-1));
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Invalid wireless ADB port. Use a port between 1 and 65535.');
  }
  return normalized;
}

function removeFilesByPrefixSuffix(directory, prefix, suffix) {
  if (!existsSync(directory)) return;
  for (const entry of readdirSync(directory)) {
    if (!entry.startsWith(prefix) || !entry.endsWith(suffix)) continue;
    unlinkSync(path.join(directory, entry));
  }
}

function latestFileByExtensions(directory, extensions) {
  if (!existsSync(directory)) return '';
  return readdirSync(directory)
    .filter((entry) => extensions.some((extension) => entry.endsWith(extension)))
    .map((entry) => {
      const filePath = path.join(directory, entry);
      return { filePath, mtimeMs: statSync(filePath).mtimeMs };
    })
    .sort((left, right) => right.mtimeMs - left.mtimeMs)[0]?.filePath || '';
}

function resetDirectory(directory) {
  mkdirSync(directory, { recursive: true });
  for (const entry of ['package.json', 'package-lock.json', 'pnpm-lock.yaml', 'bun.lockb']) {
    rmSync(path.join(directory, entry), { force: true });
  }
  rmSync(path.join(directory, 'node_modules'), { recursive: true, force: true });
}

function globalBunDir() {
  const bunInstall = process.env.BUN_INSTALL || path.join(os.homedir(), '.bun');
  return path.join(bunInstall, 'install', 'global');
}

function installedGlobalWebCli() {
  return installedWebCli(globalBunDir());
}

function stopInstalledInstance(directory, port) {
  const cliPath = installedWebCli(directory);
  if (!cliPath) return;
  run('node', [cliPath, 'stop', '--port', port], { cwd: directory, allowFail: true, label: `stop instance on ${port}` });
}

function startInstalledInstance(directory, port) {
  const cliPath = installedWebCli(directory);
  if (!cliPath) throw new Error(`OpenChamber CLI was not installed in ${directory}`);
  run('node', [cliPath, '--port', port], {
    cwd: directory,
    env: {
      OPENCHAMBER_UI_PASSWORD: process.env.OPENCHAMBER_PASSWORD || '',
      OPENCHAMBER_HOST: '0.0.0.0',
    },
    label: `start instance on ${port}`,
  });
}

function packWorkspace(label, workspaceDir) {
  // bun rewrites the workspace link to @openchamber/sdk; npm pack would ship `workspace:*`.
  const packOutput = step(label, () => run('bun', ['pm', 'pack', '--destination', repoRoot], { cwd: path.join(repoRoot, workspaceDir), capture: true }));
  // bun prints the archive as an absolute path (npm printed a bare file name).
  const packageName = packOutput.split('\n').find((line) => line.trim().endsWith('.tgz'))?.trim();
  if (!packageName) throw new Error(`Archive creation failed: bun pm pack did not print a .tgz file for ${workspaceDir}.`);
  return path.isAbsolute(packageName) ? packageName : path.join(repoRoot, packageName);
}

/**
 * The web package depends on @openchamber/sdk at the app's version. Until that
 * version is on npm (it ships with the release), an install has to take the
 * SDK from a tarball built here, so both archives travel together and the
 * target's package.json gets an override pointing at the SDK tarball.
 */
function packageWeb() {
  step('Building SDK', () => run('bun', ['run', '--cwd', 'packages/sdk', 'build']));
  const sdkFile = packWorkspace('Creating SDK package archive', 'packages/sdk');
  step('Building web bundle', () => run('bun', ['run', '--cwd', 'packages/web', 'build']));
  const webFile = packWorkspace('Creating web package archive', 'packages/web');
  return { webFile, sdkFile };
}

/** Node one-liner that points the SDK dependency at a tarball; runs over ssh. */
function sdkOverrideScript(sdkPath) {
  return `node -e "const fs=require('fs');const p=JSON.parse(fs.readFileSync('package.json','utf8'));p.overrides={...(p.overrides||{}),'@openchamber/sdk':'file:${sdkPath}'};fs.writeFileSync('package.json',JSON.stringify(p,null,2)+'\\n')"`;
}

async function selectRemoteDeployment(config, options) {
  if (options.remoteId) {
    const remote = config.remoteDeployments.find((entry) => entry.id === options.remoteId);
    if (!remote) throw new Error(`No remote deployment with id "${options.remoteId}" in ${configPath}`);
    return remote;
  }

  if (options.target) {
    const normalizedTarget = options.target.toLowerCase();
    const apiOnly = ['test', 'testing', 'test-api', 'api', 'api-only'].includes(normalizedTarget);
    const withUi = ['test-ui', 'ui', 'with-ui'].includes(normalizedTarget);
    if (!apiOnly && !withUi) throw new Error('Invalid --target. Use test-api or test-ui.');
    const remote = config.remoteDeployments.find((entry) => Boolean(entry.apiOnly) === apiOnly || (!entry.apiOnly && withUi));
    if (remote) return remote;
  }

  if (config.remoteDeployments.length === 0) {
    throw new Error(`No remoteDeployments configured in ${configPath}`);
  }

  return chooseValue(
    '',
    config.remoteDeployments.map((remote) => ({ value: remote.id, label: remote.label || remote.id, hint: `${remote.host}:${remote.port}` })),
    'Select remote deployment',
  ).then((id) => config.remoteDeployments.find((entry) => entry.id === id));
}

async function deployWeb(options, config) {
  const deploymentMode = (await chooseValue(options.deploymentMode, [
    { value: 'global', label: 'Global' },
    { value: 'testing', label: 'Testing' },
  ], 'Select installation mode')).toLowerCase();

  if (!['global', 'testing'].includes(deploymentMode)) {
    throw new Error('Invalid deployment mode. Use global or testing. Use remote-deploy-web for configured remote deployments.');
  }

  const { webFile: packageFile, sdkFile } = packageWeb();

  if (deploymentMode === 'testing') {
    const testingDir = path.join(os.homedir(), TESTING_DIR);
    step(`Stopping testing instance on ${TESTING_PORT}`, () => stopInstalledInstance(testingDir, TESTING_PORT));
    step('Preparing testing install directory', () => {
      resetDirectory(testingDir);
      run('bun', ['init', '-y'], { cwd: testingDir });
      pointSdkAtArchive(testingDir, sdkFile);
    });
    step('Installing testing package', () => run('bun', ['add', packageFile], { cwd: testingDir }));
    step(`Starting testing instance on ${TESTING_PORT}`, () => startInstalledInstance(testingDir, TESTING_PORT));
    return;
  }

  // The installed CLI, not `openchamber` from PATH: bun's global bin is often missing from PATH (Windows
  // by default), and a stop that silently misses leaves the old server holding the port.
  step(`Stopping global instance on ${GLOBAL_PORT}`, () => stopInstalledInstance(globalBunDir(), GLOBAL_PORT));
  step('Removing old global package', () => {
    run('bun', ['remove', '-g', '@openchamber/web'], { allowFail: true, label: 'remove @openchamber/web' });
    run('bun', ['remove', '-g', 'openchamber'], { allowFail: true, label: 'remove openchamber' });
  });
  step('Installing package globally', () => {
    // Only for this install: `openchamber update` later runs `bun add -g` on the
    // same manifest and must resolve the published SDK, not this checkout's tarball.
    // That update re-resolves the lockfile but keeps the SDK this deploy put on disk
    // while the version number matches; `bun remove -g @openchamber/web` first clears it.
    const restoreManifest = pointSdkAtArchive(globalBunDir(), sdkFile);
    try {
      run('bun', ['add', '-g', packageFile]);
    } finally {
      restoreManifest();
    }
  });
  step(`Starting global instance on ${GLOBAL_PORT}`, () => {
    const cliPath = installedGlobalWebCli();
    if (!cliPath) throw new Error('Global OpenChamber CLI was not installed by bun add -g');
    run('node', [cliPath, '--port', GLOBAL_PORT], { env: { OPENCHAMBER_UI_PASSWORD: process.env.OPENCHAMBER_PASSWORD || '', OPENCHAMBER_HOST: '0.0.0.0' } });
  });
}

async function deployRemoteWeb(options, config) {
  const remote = await selectRemoteDeployment(config, options);
  const { webFile: packageFile, sdkFile } = packageWeb();
  const sdkBase = path.basename(sdkFile);
  const host = remote.host;
  const dir = remote.dir;
  const port = String(remote.port);
  const apiOnly = remote.apiOnly ? 'true' : 'false';
  const bindHost = remote.lan === false ? '127.0.0.1' : '0.0.0.0';
  const packageBase = path.basename(packageFile);

  if (!host || !dir || !port) throw new Error(`Remote deployment ${remote.id} must define host, dir, and port.`);

  step('Preparing remote directories', () => run('ssh', [host, `mkdir -p ~/${dir}/releases`]));
  step(`Stopping remote instance on ${host}:${port}`, () => run('ssh', [host, `set -e; ${REMOTE_RUNTIME_ENV}; cd ~/${dir} 2>/dev/null || exit 0; PORT=${quote(port)}; TMPDIR=$(node -p "require('os').tmpdir()" 2>/dev/null || echo /tmp); PIDFILE="$TMPDIR/openchamber-${port}.pid"; INSTANCEFILE="$TMPDIR/openchamber-${port}.json"; CLI=$(node -e ${quote(installedWebCliProbe)}); if [ -n "$CLI" ]; then bun "$CLI" stop --port "$PORT" >/dev/null 2>&1 || node "$CLI" stop --port "$PORT" >/dev/null 2>&1 || true; fi; if command -v lsof >/dev/null 2>&1; then lsof -ti :"$PORT" | xargs -r kill >/dev/null 2>&1 || true; sleep 0.5; lsof -ti :"$PORT" | xargs -r kill -9 >/dev/null 2>&1 || true; fi; rm -f "$PIDFILE" "$INSTANCEFILE"`], { label: 'stop remote instance' }));
  step('Copying package to remote', () => {
    run('ssh', [host, `mkdir -p ~/${dir}/releases && rm -f ~/${dir}/releases/*.tgz`]);
    run('scp', ['-q', packageFile, `${host}:~/${dir}/releases/${packageBase}`]);
    run('scp', ['-q', sdkFile, `${host}:~/${dir}/releases/${sdkBase}`]);
  });
  step('Resetting remote install state', () => run('ssh', [host, `cd ~/${dir} && rm -f package.json package-lock.json pnpm-lock.yaml bun.lockb && rm -rf node_modules`]));
  step('Preparing remote package manifest', () => run('ssh', [host, `set -e; cd ~/${dir}; ${REMOTE_RUNTIME_ENV}; if command -v bun >/dev/null 2>&1; then bun init -y; else npm init -y; fi; ${sdkOverrideScript(`./releases/${sdkBase}`)}`]));
  step('Installing remote package', () => run('ssh', [host, `set -e; cd ~/${dir}; ${REMOTE_RUNTIME_ENV}; if command -v bun >/dev/null 2>&1; then bun add ./releases/${packageBase}; else npm install ./releases/${packageBase}; fi`]));
  step(`Starting remote instance on ${host}:${port}`, () => run('ssh', [host, `set -e; cd ~/${dir}; ${REMOTE_RUNTIME_ENV}; CLI=$(node -e ${quote(installedWebCliProbe)}); test -n "$CLI"; PASSWORD_VALUE=$(grep '^export OPENCHAMBER_UI_PASSWORD=' ~/.bashrc 2>/dev/null | sed -E 's/.*=["“]?([^"”]+)["”]?/\\1/' || true); if [ -n "$PASSWORD_VALUE" ]; then export OPENCHAMBER_UI_PASSWORD="$PASSWORD_VALUE"; fi; if [ ${quote(apiOnly)} = 'true' ]; then export OPENCHAMBER_API_ONLY=true; fi; if command -v bun >/dev/null 2>&1; then OPENCHAMBER_HOST=${quote(bindHost)} bun "$CLI" --port ${quote(port)} >/dev/null 2>&1; else OPENCHAMBER_HOST=${quote(bindHost)} node "$CLI" --port ${quote(port)} >/dev/null 2>&1; fi; sleep 0.5; if command -v lsof >/dev/null 2>&1; then lsof -ti :${quote(port)} >/dev/null 2>&1 || exit 1; fi`]));
  log.success(`Remote deployment ready: ${host}:${port}`);
}

async function startWebDev(options) {
  const mode = await chooseValue(options.webMode, [
    { value: 'hmr', label: 'Web HMR' },
    { value: 'hmr-react-scan', label: 'Web HMR + React Scan' },
    { value: 'hmr-lan', label: 'Web HMR LAN/mobile' },
  ], 'Select web dev mode');

  if (mode === 'hmr-react-scan') {
    run('bun', ['run', 'dev'], { env: { VITE_ENABLE_REACT_SCAN: '1' } });
  } else if (mode === 'hmr-lan') {
    log.info('Starting web HMR LAN/mobile loop. Open the LAN URL printed after startup.');
    run('bun', ['run', 'dev'], { env: { OPENCHAMBER_HMR_HOST: '0.0.0.0' } });
  } else {
    run('bun', ['run', 'dev']);
  }
}

async function mobileTools(options, config) {
  const mobileTaskChoices = [
    { value: 'build', label: 'Build mobile web assets' },
    { value: 'sync', label: 'Sync native projects' },
    { value: 'android-devices', label: 'Android: list USB devices' },
    { value: 'android-connect', label: 'Android: connect wireless ADB device' },
    { value: 'android-deploy-usb', label: 'Android: rebuild + deploy to USB device' },
    { value: 'android-run', label: 'Android: install + launch existing APK' },
    { value: 'android-logcat', label: 'Android: logcat' },
    { value: 'ios-sim-build', label: 'iOS Simulator: build' },
    { value: 'ios-sim-run', label: 'iOS Simulator: install + launch' },
    { value: 'ios-sim-serve', label: 'iOS Simulator: browser preview' },
    { value: 'ios-sim-kill', label: 'iOS Simulator: stop browser preview' },
    { value: 'ios-device-sync-debug', label: 'iOS Device: sync + open debugger workspace' },
  ].filter((choice) => isMac || !choice.value.startsWith('ios-'));
  const task = await chooseValue(options.mobileTask, mobileTaskChoices, 'Select mobile action');

  if (task.startsWith('ios-') && !isMac) {
    throw new Error('iOS mobile actions require macOS and Xcode.');
  }

  const mobileCwd = path.join(repoRoot, 'packages/mobile');
  const mobileRun = (label, script) => step(label, () => run('bun', ['run', script], { cwd: mobileCwd }));
  switch (task) {
    case 'build': return mobileRun('Building mobile web assets', 'build');
    case 'sync': return mobileRun('Syncing native projects', 'sync');
    case 'android-devices': return mobileRun('Listing Android USB devices', 'android:devices');
    case 'android-connect': {
      const address = validateAdbAddress(await chooseText(options.adbAddress, 'Enter wireless ADB address', '192.168.1.139:38181'));
      step(`Connecting wireless ADB device at ${address}`, () => run('node', ['scripts/with-mobile-env.mjs', `adb connect ${quote(address)}`], { cwd: mobileCwd }));
      return mobileRun('Listing Android devices', 'android:devices');
    }
    case 'android-deploy-usb':
      mobileRun('Building Android debug APK', 'build:android:debug');
      return mobileRun('Installing and launching Android app on USB device', 'android:run');
    case 'android-run': return mobileRun('Installing and launching Android app on USB device', 'android:run');
    case 'android-logcat': return mobileRun('Streaming Android app logs', 'android:logcat');
    case 'ios-sim-build': return mobileRun('Building iOS Simulator app', 'build:ios:simulator');
    case 'ios-sim-run': return mobileRun('Installing and launching iOS Simulator app', 'sim:run');
    case 'ios-sim-serve': return mobileRun('Starting iOS Simulator browser preview', 'sim:serve');
    case 'ios-sim-kill': return mobileRun('Stopping iOS Simulator browser preview', 'sim:kill');
    case 'ios-device-sync-debug': {
      mobileRun('Syncing iOS native project', 'sync');
      const deviceName = process.env.IOS_DEVICE_NAME || config.ios?.deviceName || 'iPhone Bohdan';
      const xcodeAppName = process.env.XCODE_APP_NAME || config.ios?.xcodeAppName || (config.ios?.useXcodeBeta ? 'Xcode-beta' : 'Xcode');
      log.info(`Target physical device: ${deviceName}`);
      log.warn('CLI can sync/build/install parts of iOS, but attaching Apple\'s debugger to a physical iPhone is still Xcode\'s job. Select the device in Xcode and press Run.');
      if (process.platform !== 'darwin') throw new Error('Opening Xcode requires macOS.');
      return step(`Opening iOS workspace in ${xcodeAppName}`, () => run('open', ['-a', xcodeAppName, path.join(mobileCwd, 'ios/App/App.xcworkspace')]));
    }
    default:
      throw new Error(`Unknown mobile task: ${task}`);
  }
}

/**
 * Environment for a started dev app. `OPENCODE_CONFIG_DIR` reaches the
 * OpenChamber server and the managed OpenCode it spawns, so one machine can
 * run a v2 checkout and a v1 install side by side: they share the sessions
 * database (separate tables) but not the config file, which v1 rejects once
 * v2 has written to it.
 */
function devAppEnv(opencodeConfigDir) {
  if (!opencodeConfigDir) return {};
  const configDir = path.resolve(opencodeConfigDir.replace(/^~(?=$|\/)/, os.homedir()));
  if (!existsSync(configDir)) throw new Error(`OpenCode config directory not found: ${configDir}`);
  log.info(`Using OpenCode config directory ${configDir}`);
  return { OPENCODE_CONFIG_DIR: configDir };
}

/**
 * The flag wins; otherwise an interactive run asks, with the last directory
 * from `oc-dev.json` (`electron.opencodeConfigDir`) prefilled; a non-TTY run
 * keeps OpenCode's default directory instead of hanging on a prompt.
 */
async function chooseOpencodeConfigDir(options, config) {
  if (options.opencodeConfigDir) return options.opencodeConfigDir;
  if (!isTty) return '';
  const remembered = config.electron?.opencodeConfigDir || '';
  const mode = await chooseValue('', [
    { value: 'default', label: 'Default (~/.config/opencode)' },
    { value: 'separate', label: 'Separate directory', hint: 'run this checkout beside a v1 install' },
  ], 'OpenCode config for the Electron app');
  if (mode === 'default') return '';
  const value = await text({
    message: 'OpenCode config directory',
    initialValue: remembered || path.join(os.homedir(), '.config', 'opencode-v2'),
    validate: (input) => (input.trim() ? undefined : 'Enter a directory path'),
  });
  if (isCancel(value)) {
    cancel('Operation cancelled.');
    process.exit(130);
  }
  return value.trim();
}

async function startElectronApp(options, config) {
  const env = devAppEnv(await chooseOpencodeConfigDir(options, config));
  prepareOpenCodeServer();
  run('bun', ['run', 'electron:dev'], { env });
}

function prepareOpenCodeServer() {
  step('Preparing bundled OpenCode server', () => run('bun', ['--filter', '@openchamber/electron', 'prepare:opencode-server']));
}

function buildElectronApp() {
  prepareOpenCodeServer();
  run('bun', ['run', 'electron:build'], { env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  const distDir = path.join(repoRoot, 'packages/electron/dist');
  if (!existsSync(distDir) || !isMac) return;
  const artifact = latestFileByExtensions(distDir, ['.dmg', '-mac.zip']);
  if (artifact) run('open', [artifact]);
}

const INSTALLED_APP = '/Applications/OpenChamber.app';

/**
 * Builds the app folder only (no installer), then a detached helper waits for
 * the running app to quit, swaps /Applications/OpenChamber.app and opens it.
 * The helper is detached because a project action runs inside OpenChamber's
 * own server: with "Keep working after you quit" off, quitting the app stops
 * that server and everything it started. The background server needs no
 * step here: the new app keeps it when the server code is unchanged (a UI-only
 * change) and replaces it when the code differs (`server-build.json`).
 */
const INSTALLED_USER_DATA = path.join(os.homedir(), 'Library', 'Application Support', 'OpenChamber');
const INSTALL_LOG = path.join(os.homedir(), 'Library', 'Logs', 'OpenChamber', 'rebuild-install.log');

/**
 * A new build whose server code differs restarts the running server, which
 * interrupts the sessions working in it. Ask first, or wait for them without
 * a terminal to ask in. Returns false when the install should not happen.
 */
async function confirmServerReplacement(options) {
  if (options.now) return true;
  const electronDir = path.join(repoRoot, 'packages/electron');
  const { version } = JSON.parse(readFileSync(path.join(electronDir, 'package.json'), 'utf8'));
  const newBuildId = serviceBuildId(version, path.join(electronDir, 'dist-bundle', 'service.mjs'));
  const probe = () => probeRunningService({ userDataDir: INSTALLED_USER_DATA });
  const verdict = rebuildServerVerdict({ running: await probe(), newBuildId });
  if (verdict.kind === 'install') return true;
  const waitForSessions = () => waitForIdleServer({
    probe,
    newBuildId,
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    onStill: (count) => log.step(count === null ? 'Waiting: OpenChamber cannot tell right now whether sessions are running.' : `Waiting for ${count} running session${count === 1 ? '' : 's'} to finish.`),
  });
  log.warn(rebuildServerWarning(verdict));
  if (!isTty) {
    if (verdict.workingSessions === null) throw new Error('Cannot tell whether sessions are running and there is no terminal to ask in. Run it from a terminal, or add --now to install anyway.');
    log.info('No terminal to ask in: installing once no session is running (Ctrl+C or --now to change that).');
    await waitForSessions();
    return true;
  }
  const choice = await select({
    message: 'Install the new build now?',
    options: [
      { value: 'now', label: 'Install now', hint: 'running sessions are interrupted' },
      ...(verdict.workingSessions === null ? [] : [{ value: 'wait', label: 'Wait until no session is running, then install' }]),
      { value: 'cancel', label: 'Cancel', hint: 'the build stays in packages/electron/dist' },
    ],
  });
  if (isCancel(choice) || choice === 'cancel') return false;
  if (choice === 'wait') await waitForSessions();
  return true;
}

async function installElectronApp(options) {
  if (!isMac) throw new Error('install-electron-app replaces /Applications/OpenChamber.app and runs on macOS only.');
  prepareOpenCodeServer();
  run('bun', ['run', 'electron:build', '--', '--dir'], { env: { CSC_IDENTITY_AUTO_DISCOVERY: 'false' } });
  const distDir = path.join(repoRoot, 'packages/electron/dist');
  const built = readdirSync(distDir)
    .filter((name) => name.startsWith('mac'))
    .map((name) => path.join(distDir, name, 'OpenChamber.app'))
    .filter((candidate) => existsSync(candidate))
    .sort((left, right) => statSync(right).mtimeMs - statSync(left).mtimeMs)[0];
  if (!built) throw new Error(`No OpenChamber.app under ${distDir}`);
  log.success(`Built ${built}`);
  if (!await confirmServerReplacement(options)) {
    log.info('Not installed. Run Rebuild desktop app again when the sessions are done.');
    return;
  }
  const script = installElectronScript({
    built,
    installed: INSTALLED_APP,
    waitForPid: process.pid,
    lock: path.join(os.tmpdir(), 'oc-dev-install-electron.flock'),
    logFile: INSTALL_LOG,
    stateFile: path.join(path.dirname(INSTALL_LOG), 'rebuild-install.state'),
  });
  mkdirSync(path.dirname(INSTALL_LOG), { recursive: true });
  const logFd = openSync(INSTALL_LOG, 'a');
  const helper = spawn('/bin/sh', ['-c', script], { detached: true, stdio: ['ignore', logFd, logFd] });
  closeSync(logFd);
  helper.unref();
  log.info(`OpenChamber quits now, the new build replaces /Applications/OpenChamber.app and opens. The background server restarts only if its code changed. Log: ${INSTALL_LOG}`);
}

function startVsCodeExtension() {
  const vscodeDir = path.join(repoRoot, 'packages/vscode');
  removeFilesByPrefixSuffix(vscodeDir, 'openchamber-', '.vsix');
  step('Building VS Code extension', () => run('bun', ['run', 'vscode:build']));
  runCode(['--extensionDevelopmentPath', vscodeDir]);
}

async function installVsCodeExtensionLocal(options) {
  let cleanup = options.vsixCleanup;
  if (!cleanup && isTty) {
    cleanup = await chooseValue('', [
      { value: 'delete', label: 'Delete VSIX after install' },
      { value: 'keep', label: 'Keep VSIX after install' },
    ], 'Select VSIX cleanup mode');
  }
  cleanup ||= 'delete';
  if (!['delete', 'keep'].includes(cleanup)) throw new Error('Invalid --vsix-cleanup. Use delete or keep.');

  const vscodeDir = path.join(repoRoot, 'packages/vscode');
  step('Building VS Code extension', () => run('bun', ['run', '--cwd', 'packages/vscode', 'build']));
  step('Removing found VSIX package(s) before install flow', () => removeFilesByPrefixSuffix(vscodeDir, 'openchamber-', '.vsix'));
  step('Packaging VSIX', () => run('bun', ['x', 'vsce', 'package', '--no-dependencies'], { cwd: vscodeDir }));
  step('Installing VSIX locally', () => {
    runCode(['--uninstall-extension', 'fedaykindev.openchamber'], { label: 'uninstall old extension', allowFail: true });
    // Found here rather than by a shell glob, which cmd.exe does not expand.
    const vsix = readdirSync(vscodeDir).find((name) => name.startsWith('openchamber-') && name.endsWith('.vsix'));
    if (!vsix) throw new Error('vsce package did not produce an openchamber-*.vsix');
    runCode(['--install-extension', path.join(vscodeDir, vsix)], { label: 'install VSIX' });
  });
  if (cleanup === 'delete') {
    step('Removing local VSIX package(s) after install', () => removeFilesByPrefixSuffix(vscodeDir, 'openchamber-', '.vsix'));
  }
}

async function createRelease(options) {
  if (!options.config?.features?.releaseTools) {
    throw new Error(`Release tools are disabled. Set features.releaseTools=true in ${configPath} to enable this maintainer task.`);
  }

  let version = options.version;
  if (!version) {
    ensurePromptable();
    version = await text({ message: 'Enter release version', placeholder: '1.4.7' });
    if (isCancel(version)) {
      cancel('Operation cancelled.');
      process.exit(130);
    }
  }
  if (!/^\d+\.\d+\.\d+(-[a-zA-Z0-9.]+)?$/.test(version)) throw new Error('Invalid version format. Use semver, e.g. 1.4.7 or 1.4.7-beta.1');
  // Turns changelog/unreleased.md into changelog/<version>.md dated today and
  // regenerates the outputs; fails when nothing was written for the release.
  step('Promoting the changelog', () => run('node', ['scripts/changelog/build.mjs', '--release', version]));
  step('Validating codebase', () => run('bun', ['run', 'release:prepare']));
  step(`Bumping version to ${version}`, () => run('node', ['scripts/bump-version.mjs', version]));
  printReleaseNextSteps(version);
}

async function chooseAction(config) {
  const options = [
    { value: 'build-deploy-web', label: 'Build/Deploy web' },
    { value: 'start-web-dev', label: 'Start web dev' },
    { value: 'mobile-tools', label: 'Mobile tools' },
    { value: 'start-electron-app', label: 'Start Electron app' },
    { value: 'prepare-opencode-server', label: 'Prepare bundled OpenCode server' },
    ...(isMac ? [{ value: 'install-electron-app', label: 'Rebuild desktop app', hint: 'replaces /Applications/OpenChamber.app and reopens it' }] : []),
    { value: 'build-electron-app', label: 'Build Electron app' },
    { value: 'start-vscode-extension', label: 'Start VS Code extension' },
    { value: 'install-vscode-extension-local', label: 'Install VS Code extension locally' },
  ];

  if (config.features?.releaseTools) {
    options.push({ value: 'create-release', label: 'Create Release' });
  }
  if (config.remoteDeployments.length > 0) {
    options.splice(1, 0, { value: 'remote-deploy-web', label: 'Deploy configured remote web' });
  }
  const action = await chooseValue('', options, 'Select OpenChamber dev action');
  return action;
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    printHelp();
    return;
  }

  const config = loadConfig();
  const interactive = !options.action;
  if (interactive) intro('OpenChamber dev');
  let action = normalizeAction(options.action || await chooseAction(config));

  switch (action) {
    case 'build-deploy-web':
      await deployWeb(options, config);
      break;
    case 'remote-deploy-web':
      await deployRemoteWeb(options, config);
      break;
    case 'start-web-dev':
      await startWebDev(options);
      break;
    case 'mobile-tools':
      await mobileTools(options, config);
      break;
    case 'start-electron-app':
      await startElectronApp(options, config);
      break;
    case 'prepare-opencode-server':
      prepareOpenCodeServer();
      break;
    case 'build-electron-app':
      buildElectronApp();
      break;
    case 'install-electron-app':
      await installElectronApp(options);
      break;
    case 'start-vscode-extension':
      startVsCodeExtension();
      break;
    case 'install-vscode-extension-local':
      await installVsCodeExtensionLocal(options);
      break;
    case 'create-release':
      options.config = config;
      await createRelease(options);
      break;
    default:
      throw new Error(`Unknown action: ${action}`);
  }
  if (interactive) outro('Done');
}

main().catch((error) => {
  log.error(error.message);
  process.exit(1);
});
