'use strict';
const path = require('node:path');
const {execFileSync} = require('node:child_process');
module.exports = function setting(field) {
  const reader = path.resolve(__dirname, '../integration/machine.py');
  const value = execFileSync('python3', ['-B', reader, 'local', field], {encoding:'utf8'}).replace(/\r?\n$/, '');
  if (!path.isAbsolute(value) || value === '/' || value.split('/').includes('..')) throw Error(`Invalid local.${field}`);
  return value;
};
