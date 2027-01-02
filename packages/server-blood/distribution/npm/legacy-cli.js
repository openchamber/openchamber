#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { platformComponent } from '../../select.mjs';

const args = process.argv.slice(2);
const fail = (error) => {
  console.error(error.message);
  process.exit(1);
};

function run(command) {
  const pass = ['SIGINT', 'SIGTERM', 'SIGQUIT', 'SIGHUP'];
  let child;
  for (const signal of pass) process.on(signal, () => child.kill(signal));
  child = spawn(command, args, { stdio: 'inherit' });
  child.on('error', fail);
  child.on('exit', (code, signal) => {
    if (!signal) process.exit(code);
    for (const name of pass) process.removeAllListeners(name);
    process.kill(process.pid, signal);
  });
}

try {
  const { name, root } = platformComponent();
  const windows = process.platform === 'win32';
  const command = join(root, 'bin', windows ? 'openchamber.exe' : 'openchamber');
  if (!existsSync(command)) throw new Error(`${name} is incomplete: ${command} is missing`);
  if (!windows && typeof process.execve === 'function' && !process.versions.bun) {
    process.execve(command, [command, ...args], process.env);
  } else run(command);
} catch (error) {
  fail(error);
}
