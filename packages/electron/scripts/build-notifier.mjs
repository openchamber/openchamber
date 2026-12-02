import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveTargetArchitecture } from './target-architecture.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'native', 'notifier');
const staged = path.join(root, 'resources', 'notifier');

const RUST_TARGETS = {
  win32: { x64: 'x86_64-pc-windows-msvc', arm64: 'aarch64-pc-windows-msvc' },
  linux: { x64: 'x86_64-unknown-linux-gnu', arm64: 'aarch64-unknown-linux-gnu' },
};

fs.rmSync(staged, { recursive: true, force: true });
fs.mkdirSync(staged, { recursive: true });

if (process.platform === 'darwin') {
  console.log('[notifier] macOS uses its own notification helper; nothing to build');
  process.exit(0);
}

const target = RUST_TARGETS[process.platform]?.[resolveTargetArchitecture().node];
if (!target) {
  console.error(`[notifier] no Rust target for ${process.platform}`);
  process.exit(1);
}
const binary = process.platform === 'win32' ? 'openchamber-notifier.exe' : 'openchamber-notifier';
spawnSync('rustup', ['target', 'add', target], { stdio: 'inherit' });
const build = spawnSync('cargo', ['build', '--release', '--locked', '--target', target, '--manifest-path', path.join(crate, 'Cargo.toml')], { stdio: 'inherit' });
if (build.error || build.status !== 0) {
  console.error(`[notifier] cargo build for ${target} failed${build.error ? `: ${build.error.message}` : ''}; install Rust (https://rustup.rs) to package the desktop app`);
  process.exit(1);
}
fs.copyFileSync(path.join(crate, 'target', target, 'release', binary), path.join(staged, binary));
console.log(`[notifier] staged resources/notifier/${binary} for ${target}`);
