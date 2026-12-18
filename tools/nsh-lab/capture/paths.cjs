'use strict';
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');

function local(field) {
  const api = path.resolve(__dirname, '../integration/machine.py');
  const value = execFileSync('python3', ['-B', api, 'local', field], {encoding:'utf8'}).replace(/\n$/, '');
  if (!path.isAbsolute(value) || value.split('/').includes('..')) {
    throw Error(`Expected an absolute local.${field} path`);
  }
  return value;
}

const root = local('root');
if (path.resolve(root) !== path.dirname(__dirname)) throw Error('Wrong capture installation');
const instance = require('node:crypto').createHash('sha256').update(path.resolve(root)).digest('hex').slice(0,24);
const state = path.join(local('proof'), 'nsh-lab', 'capture', instance);
const approvals = process.env.NSH_CAPTURE_APPROVALS || path.join(state, 'approved');
if (!path.resolve(approvals).startsWith(state + '/')) throw Error('Invalid approval path');
const chrome = local('chrome');
const reference = local('reactRef');
const script = name => fs.readFileSync(path.join(__dirname, name), 'utf8');
module.exports = {state, chrome, reference, script, approvals};
