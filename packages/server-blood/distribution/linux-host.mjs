import assert from 'node:assert/strict';

assert.ok(process.platform === 'linux' && ['x64', 'arm64'].includes(process.arch),
  'Build Linux releases on a native x64 or arm64 host');
export const loader = process.arch === 'arm64' ? '/lib/ld-linux-aarch64.so.1' : '/lib64/ld-linux-x86-64.so.2';
export const multiarch = process.arch === 'arm64' ? 'aarch64-linux-gnu' : 'x86_64-linux-gnu';
