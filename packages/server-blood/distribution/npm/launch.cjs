#!/usr/bin/env node
// The package ships this file as bin/openchamber.exe. The install script replaces it with the
// native command, so it runs only where npm blocked that script.
const { existsSync } = require('node:fs');
const { join } = require('node:path');

const args = process.argv.slice(2);
try {
  const { platformComponent } = require('../select.mjs');
  const { name, root } = platformComponent();
  const windows = process.platform === 'win32';
  const command = join(root, 'bin', windows ? 'openchamber.exe' : 'openchamber');
  if (!existsSync(command)) throw new Error(`${name} is incomplete: ${command} is missing`);
  if (windows) {
    const { status, error } = require('node:child_process').spawnSync(command, args, { stdio: 'inherit' });
    if (error) throw error;
    process.exitCode = status ?? 1;
  } else process.execve(command, [command, ...args], process.env);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
