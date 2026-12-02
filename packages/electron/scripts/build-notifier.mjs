import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'native', 'notifier');
const staged = path.join(root, 'resources', 'notifier');
const binary = process.platform === 'win32' ? 'openchamber-notifier.exe' : 'openchamber-notifier';

fs.rmSync(staged, { recursive: true, force: true });
fs.mkdirSync(staged, { recursive: true });

if (process.platform === 'darwin') {
  console.log('[notifier] macOS uses its own notification helper; nothing to build');
  process.exit(0);
}

const build = spawnSync('cargo', ['build', '--release', '--locked', '--manifest-path', path.join(crate, 'Cargo.toml')], { stdio: 'inherit' });
if (build.error || build.status !== 0) {
  console.error(`[notifier] cargo build failed${build.error ? `: ${build.error.message}` : ''}; install Rust (https://rustup.rs) to package the desktop app`);
  process.exit(1);
}
fs.copyFileSync(path.join(crate, 'target', 'release', binary), path.join(staged, binary));
console.log(`[notifier] staged resources/notifier/${binary}`);
