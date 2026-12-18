import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

// Scratch copies run below the installed gallery. Resolve the reader from this module.
let root = import.meta.dirname;
while (!fs.existsSync(path.join(root, 'integration/machine.py'))) {
  if (root === path.dirname(root)) throw Error('Missing lab integration directory');
  root = path.dirname(root);
}
const settings = new Map();
export function setting(field) {
  if (!settings.has(field)) {
    const value = execFileSync('python3', ['-B', path.join(root, 'integration/machine.py'), 'local', field],
      {encoding:'utf8'}).replace(/\r?\n$/, '');
    if (!path.isAbsolute(value) || value === '/' || value.split('/').includes('..')) throw Error(`Invalid local.${field}`);
    settings.set(field, value);
  }
  return settings.get(field);
}
