const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

module.exports = function buildMacVibrancy(directory, arch) {
  const target = arch === 'x64' ? 'x86_64' : arch;
  if (!['arm64', 'x86_64'].includes(target)) throw new Error(`Unsupported Mac architecture: ${arch}`);
  const source = path.join(__dirname, '..', 'mac-vibrancy.mm');
  const output = path.join(directory, 'mac-vibrancy.node');
  const include = path.resolve(fs.realpathSync(process.execPath), '../../include/node');
  fs.mkdirSync(directory, { recursive: true });
  const temporary = `${output}.${process.pid}`;
  try {
    const clang = process.env.OC_NIX_CLANGXX;
    execFileSync(clang || '/usr/bin/xcrun', [
      ...(clang ? [] : ['clang++']), '-std=c++17', '-O2', '-fobjc-arc', '-bundle', '-undefined', 'dynamic_lookup',
      '-framework', 'Cocoa', '-arch', target, '-mmacosx-version-min=12.0',
      '-I', include, source, '-o', temporary,
    ], { stdio: 'inherit' });
    fs.renameSync(temporary, output);
  } finally {
    fs.rmSync(temporary, { force: true });
  }
};
