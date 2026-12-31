import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTargetArchitecture } from './target-architecture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'native', 'notifier');
const staged = path.join(root, 'resources', 'notifier');
const windowBlurCrate = path.join(root, 'native', 'window-blur');
const windowBlurStaged = path.join(root, 'resources', 'window-blur');

const RUST_TARGETS = {
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  linux: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' },
};

const macSources = path.join(root, 'native', 'notifier-macos', 'Sources', 'main.swift');
const macStaged = path.join(root, 'resources', 'notifier-macos');
const MAC_NOTIFIER_APP = 'OpenChamber Notifications.app';
const MAC_SWIFT_TARGETS = { x64: 'x86_64-apple-macos12.0', arm64: 'arm64-apple-macos12.0' };

fs.rmSync(staged, { recursive: true, force: true });
fs.mkdirSync(staged, { recursive: true });

const buildMacNotifier = () => {
  const target = MAC_SWIFT_TARGETS[resolveTargetArchitecture().node];
  const packageJson = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const contents = path.join(macStaged, MAC_NOTIFIER_APP, 'Contents');
  fs.rmSync(macStaged, { recursive: true, force: true });
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  const executable = path.join(contents, 'MacOS', 'OpenChamber Notifications');
  const swift = process.env.OC_NIX_SWIFTC;
  const build = spawnSync(swift || 'xcrun', [...(swift ? ['-sdk', process.env.SDKROOT] : ['swiftc']), '-O', '-target', target, '-framework', 'AppKit', '-framework', 'UserNotifications', '-o', executable, macSources], { stdio: 'inherit' });
  if (build.error || build.status !== 0) {
    console.error(`[notifier] swiftc for ${target} failed${build.error ? `: ${build.error.message}` : ''}; install the Xcode command line tools to package the desktop app`);
    process.exit(1);
  }
  const icons = process.env.OPENCHAMBER_DESKTOP_CHANNEL === 'canary' ? 'icons-canary' : 'icons';
  fs.copyFileSync(path.join(root, 'resources', icons, 'icon.icns'), path.join(contents, 'Resources', 'icon.icns'));
  const plist = {
    CFBundleIdentifier: `${packageJson.build.appId}.notifications`,
    CFBundleName: 'OpenChamber Notifications',
    CFBundleDisplayName: 'OpenChamber',
    CFBundleExecutable: 'OpenChamber Notifications',
    CFBundleIconFile: 'icon.icns',
    CFBundlePackageType: 'APPL',
    CFBundleShortVersionString: packageJson.version,
    CFBundleVersion: packageJson.version,
    LSMinimumSystemVersion: '12.0',
    LSUIElement: true,
  };
  const plistPath = path.join(contents, 'Info.plist');
  fs.writeFileSync(plistPath, JSON.stringify(plist));
  const convert = spawnSync('plutil', ['-convert', 'xml1', plistPath], { stdio: 'inherit' });
  if (convert.status !== 0) process.exit(1);
  console.log(`[notifier] staged resources/notifier-macos/${MAC_NOTIFIER_APP} for ${target}`);
};

if (process.platform === 'darwin') {
  buildMacNotifier();
  process.exit(0);
}

const target = RUST_TARGETS[process.platform]?.[resolveTargetArchitecture().node];
if (!target) {
  console.error(`[notifier] no Rust target for ${process.platform}`);
  process.exit(1);
}
spawnSync('rustup', ['target', 'add', target], { stdio: 'inherit' });

const buildCrate = (source, name, destination) => {
  const binary = process.platform === 'win32' ? `${name}.exe` : name;
  const build = spawnSync('cargo', ['build', '--release', '--locked', '--target', target, '--manifest-path', path.join(source, 'Cargo.toml')], { stdio: 'inherit' });
  if (build.error || build.status !== 0) {
    console.error(`[notifier] cargo build of ${name} for ${target} failed${build.error ? `: ${build.error.message}` : ''}; install Rust (https://rustup.rs) to package the desktop app`);
    process.exit(1);
  }
  fs.mkdirSync(destination, { recursive: true });
  fs.copyFileSync(path.join(source, 'target', target, 'release', binary), path.join(destination, binary));
  console.log(`[notifier] staged ${path.relative(root, path.join(destination, binary))} for ${target}`);
};

buildCrate(crate, 'openchamber-notifier', staged);
if (process.platform === 'linux') buildCrate(windowBlurCrate, 'openchamber-window-blur', windowBlurStaged);
