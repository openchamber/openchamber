import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { constants as fsConstants } from 'node:fs';
import { access, cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { bloodCoreInput, bloodTarget, checkBloodBundle, checkBloodCli, checkBloodResources, installBloodBundle, installBloodCli, installBloodResources } from './blood-resources.mjs';
import { canaryBuildConfig } from './canary-build-config.mjs';
import { bloodPlatform } from '../blood-platform.mjs';
import { localMacSigningConfig } from './local-mac-signing.mjs';

const [mode, ...args] = process.argv.slice(2);
const dev = mode === '--dev';
const signStage = process.platform === 'win32' && !dev ? process.env.OPENCHAMBER_SIGNPATH_STAGE : undefined;
const prepackaged = signStage === 'assemble' && args[0] === '--prepackaged' ? args.splice(0, 2)[1] : undefined;
if (signStage === 'assemble' && (!prepackaged || !path.isAbsolute(prepackaged))) {
  throw new Error('SignPath assembly requires the signed unpacked app');
}
const directory = prepackaged ? path.join(prepackaged, 'resources/openchamber-native')
  : dev || !args.length || args[0].startsWith('-') ? process.env.OPENCHAMBER_DESKTOP_BLOOD_ROOT : args.shift();
const [option, ...extra] = args;
if (dev) {
  if (!directory || !path.isAbsolute(directory) || extra.length || ![undefined, '--check'].includes(option)) {
    throw new Error('Usage: OPENCHAMBER_DESKTOP_BLOOD_ROOT=/absolute/path/to/package bun run electron:dev [--check]');
  }
} else if (mode !== '--blood-ui' || !directory || directory.startsWith('-') || extra.length
  || ![undefined, '--check', '--dir'].includes(option)) {
  throw new Error('Usage: bun run package:blood <unpacked Blood distribution> [--check|--dir]');
}
const arch = bloodTarget();
const platform = bloodPlatform();
const mac = process.platform === 'darwin';
const windows = process.platform === 'win32';
if (dev && arch !== process.arch) throw new Error('Desktop development requires host-native resources');
if (!windows) process.umask(process.umask() | 0o022);
const source = path.resolve(directory);
const root = fileURLToPath(new URL('../', import.meta.url));
const manifest = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
const resources = await checkBloodResources(source, manifest);
if (!dev && process.platform === 'linux' && arch === 'x64') {
  // GGUF is loaded on demand, so a working server alone cannot prove it was staged.
  const sums = (await readFile(path.join(source, 'SHA256SUMS'), 'utf8')).split('\n');
  for (const library of ['liboc_asr.so', 'libtranscribe.so', 'glibc-hwcaps/x86-64-v3/libtranscribe.so']) {
    if (!sums.some(line => line.slice(64) === `  lib/${library}`)) {
      throw new Error(`Missing verified lib/${library}. Build the Linux x64 distribution with OC_TRANSCRIBE_SDK.`);
    }
  }
}
const { cli, bundle } = dev ? {} : bloodCoreInput(root, source);
if (cli !== undefined) resources.cliSha256 = await checkBloodCli(cli, resources.opencode);
if (bundle) await checkBloodBundle(bundle, resources.opencode);
const release = process.env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary'
  ? canaryBuildConfig(manifest.build) : manifest.build;
const { name, version, main, description, author, homepage } = manifest;
const app = { name, version, main, description, author, homepage, type: 'module' };
const installers = !dev && option === undefined;
const packagedResources = context => mac
  ? path.join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
  : path.join(context.appOutDir, 'resources');
const config = {
  appId: release.appId,
  productName: release.productName,
  electronVersion: process.env.OC_NIX_ELECTRON_VERSION || manifest.devDependencies.electron,
  ...(process.env.OC_NIX_ELECTRON_VERSION ? { electronDist: process.env.ELECTRON_OVERRIDE_DIST_PATH } : {}),
  // electron-builder 26.8.1 refuses `checksums`; this verifies against the release's own list.
  electronDownload: { isVerifyChecksum: true },
  npmRebuild: false,
  directories: { buildResources: release.directories.buildResources, output: path.join(root, 'dist') },
  files: ['dist-bundle/**/*', 'preload.cjs', 'browser-panel-preload.cjs'],
  extraResources: release.extraResources.filter(({ to }) => to.startsWith('icons/') || (!mac && to === 'notifier')),
  [platform.builder]: release[platform.builder],
  ...(windows && { nsis: release.nsis }),
  ...(process.platform === 'linux' && { deb: release.deb, rpm: release.rpm }),
  publish: release.publish,
  afterPack: async (context) => {
    const target = packagedResources(context);
    if (process.platform === 'linux') {
      await access(path.join(target, 'window-blur/openchamber-window-blur'), fsConstants.X_OK);
    }
    await installBloodResources(source, target, manifest);
    if (cli !== undefined) await installBloodCli(cli, target, manifest);
    if (bundle && !mac && !windows) await installBloodBundle(bundle, target, manifest);
    if (windows) return;
    const dirs = ['openchamber-native'];
    if (cli !== undefined) dirs.push('opencode-cli');
    if (bundle && !mac) dirs.push('opencode-server');
    execFileSync(mac ? '/bin/chmod' : '/usr/bin/chmod', ['-R', 'u=rwX,go=rX', ...dirs], { cwd: target });
    if (mac) createRequire(import.meta.url)('./after-pack.cjs').finishMacPackage(context, target);
  },
};

const projectDir = await mkdtemp(path.join(tmpdir(), 'openchamber-blood-'));
try {
  await writeFile(path.join(projectDir, 'package.json'), JSON.stringify(app));
  const nativeInputs = mac ? ['resources/entitlements.mac.plist']
    : windows ? ['resources/installer.nsh', 'resources/installer-swap.nsh', 'resources/installer-swap-templates.nsh', 'resources/installer-user-folder.nsh']
      : ['resources/linux'];
  for (const file of ['preload.cjs', 'browser-panel-preload.cjs', release.directories.buildResources, ...nativeInputs]) {
    await cp(path.join(root, file), path.join(projectDir, file), { recursive: true });
  }
  if (!prepackaged && (installers || (!dev && option === '--dir'))) {
    execFileSync(process.execPath, ['scripts/build-notifier.mjs'], { cwd: root, stdio: 'inherit' });
    const notifier = mac ? 'resources/notifier-macos' : 'resources/notifier';
    await cp(path.join(root, notifier), path.join(projectDir, notifier), { recursive: true });
    if (process.platform === 'linux') {
      await cp(path.join(root, 'resources/window-blur'), path.join(projectDir, 'resources/window-blur'), { recursive: true });
    }
  }
  if (!prepackaged) {
    execFileSync(process.env.BUN || 'bun', [
      '--no-install', path.join(root, 'scripts/bundle-main.mjs'), '--blood-ui', source, path.join(projectDir, 'dist-bundle'),
    ], { stdio: 'inherit' });
  }
  if (dev) {
    for (const file of ['preload.cjs', 'browser-panel-preload.cjs', 'resources']) {
      const dest = path.join(projectDir, 'dist-bundle', file);
      if (windows && file !== 'resources') await cp(path.join(projectDir, file), dest);
      else if (windows) await symlink(path.join(projectDir, file), dest, 'junction');
      else await symlink(path.join('..', file), dest);
    }
    await symlink(path.join(source, 'dist'), path.join(projectDir, 'resources/web-dist'), windows ? 'junction' : 'dir');
    for (const file of ['entry.mjs', 'main.mjs', 'service.mjs', 'preload.cjs', 'browser-panel-preload.cjs', 'resources/web-dist/index.html']) {
      await access(path.join(projectDir, 'dist-bundle', file));
    }
  }
  if (option === '--check') {
    console.log(JSON.stringify({ app, resources, files: config.files }));
  } else if (dev) {
    const electron = path.join(process.env.ELECTRON_OVERRIDE_DIST_PATH ||
      path.join(path.dirname(createRequire(import.meta.url).resolve('electron')), 'dist'), platform.electron);
    const env = {
      ...process.env,
      OPENCHAMBER_ELECTRON_DEV: '1',
      OPENCHAMBER_ELECTRON_USE_BUNDLED_UI: '1',
      OPENCHAMBER_ELECTRON_LOAD_SERVER_UI: '0',
      OPENCHAMBER_ELECTRON_DEV_RELAUNCH_EXIT_CODE: '75',
      OPENCHAMBER_DESKTOP_BLOOD_ROOT: source,
    };
    let code;
    do {
      const child = spawn(electron, [projectDir], { env, stdio: 'inherit' });
      const stop = () => child.kill('SIGTERM');
      process.once('SIGINT', stop);
      process.once('SIGTERM', stop);
      try {
        [code] = await once(child, 'exit');
      } finally {
        process.off('SIGINT', stop);
        process.off('SIGTERM', stop);
      }
    } while (code === 75);
    process.exitCode = code ?? 1;
  } else {
    const { build, Platform, Arch } = createRequire(import.meta.url)('electron-builder');
    if (mac) {
      if (process.env.OC_NIX_ELECTRON_VERSION) {
        Object.assign(config.mac, { identity: '-', notarize: false, timestamp: 'none' });
        config.mac.extendInfo.LSEnvironment = { OPENCODE_BINARY: process.env.OC_NIX_OPENCODE };
      } else {
        Object.assign(config.mac, localMacSigningConfig(process.env, []));
      }
      config.mac.signIgnore = ['/Contents/Resources/openchamber-native(?:/|$)'];
      if (process.env.CSC_IDENTITY_AUTO_DISCOVERY === 'false') config.mac.notarize = false;
      config.afterSign = async context => {
        await checkBloodResources(path.join(packagedResources(context), 'openchamber-native'), manifest);
      };
    }
    if (signStage) config.win.signtoolOptions = { sign: path.join(root, 'scripts/windows-signpath.mjs') };
    if (windows && !process.env.CSC_LINK && !process.env.WINDOWS_CSC_LINK) process.env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
    const builder = Platform.fromString(platform.builder);
    const targets = builder.createTarget(option === '--dir' ? ['dir'] : config[platform.builder].target, Arch[arch]);
    await build({ projectDir, config, targets, prepackaged, publish: 'never' });
  }
} finally {
  await rm(projectDir, { recursive: true, force: true });
}
