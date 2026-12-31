const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const hashes = require('./sha256.json');

function verifyBinding(file, arch, version) {
  if (version !== '1.2.0-beta.19') throw new Error(`Unsupported node-pty version: ${version}`);
  if (arch !== 'x64' && arch !== 'arm64') throw new Error(`Unsupported Windows PTY architecture: ${arch}`);
  if (createHash('sha256').update(readFileSync(file)).digest('hex') !== hashes[arch]) {
    throw new Error(`Invalid OpenChamber ConPTY binding for ${arch}`);
  }
}

let provider;
function loadWindowsPty() {
  if (provider) return provider;
  const file = path.join(__dirname, `win32-${process.arch}`, 'conpty.node');
  verifyBinding(file, process.arch, require('node-pty/package.json').version);
  if (require.cache[require.resolve('node-pty/lib/windowsPtyAgent.js')]) {
    throw new Error('node-pty was loaded before the OpenChamber ConPTY binding');
  }
  const binding = require(file);
  const utils = require('node-pty/lib/utils.js');
  const original = utils.loadNativeModule;
  utils.loadNativeModule = name => name === 'conpty' ? { module: binding, dir: __dirname } : original(name);
  provider = require('node-pty');
  return provider;
}

module.exports = { verifyBinding, loadWindowsPty };
