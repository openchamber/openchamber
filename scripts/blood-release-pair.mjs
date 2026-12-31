import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';

function readRegular(root, name) {
  const file = path.join(root, name);
  if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(`Expected a regular Blood release file: ${name}`);
  }
  return readFileSync(file);
}

function checksum(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

// Both consumers copy the entire directory, including files absent from a partial manifest.
function checkTree(root, contents) {
  const dist = path.join(root, 'dist');
  if (!lstatSync(dist).isDirectory()) throw new Error('Expected a Blood UI directory');
  const files = [];
  for (const entry of readdirSync(dist, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if (!entry.isFile()) throw new Error(`Unexpected Blood UI entry: ${file}`);
    const name = path.relative(root, file).split(path.sep).join('/');
    files.push(`${checksum(readFileSync(file))}  ${name}`);
  }
  const expected = contents.toString('utf8').trimEnd().split('\n');
  if (!files.length || files.sort().join('\n') !== expected.sort().join('\n')) {
    throw new Error('Blood UI files differ from the build manifest');
  }
}

export function checkBloodUIExport(root, digest) {
  const contents = readRegular(root, 'ui-dist.sha256');
  if (checksum(contents) !== digest) throw new Error('Blood UI manifest does not match the producer digest');
  checkTree(root, contents);
}

// Only for an archive already verified against its producer's digest.
export function checkBloodArtifact(root) {
  checkTree(root, readRegular(root, 'ui-dist.sha256'));
}

export function checkBloodReleasePair(root, digest, platform = process.platform) {
  const receipt = readRegular(root, 'ui-server.sha256');
  const sums = readRegular(root, 'SHA256SUMS').toString('utf8').split('\n');
  const server = platform === 'win32' ? 'libexec/server.exe' : 'libexec/server';
  const first = receipt.indexOf(10);
  const serverLine = receipt.subarray(0, first).toString('utf8');
  if (first < 0 || !lstatSync(path.join(root, 'libexec')).isDirectory()
    || serverLine !== `${checksum(readRegular(root, server))}  ${server}`
    || !sums.includes(serverLine) || !sums.includes(`${checksum(receipt)}  ui-server.sha256`)) {
    throw new Error('Blood server differs from the UI build receipt');
  }
  const manifest = receipt.subarray(first + 1);
  if (digest !== undefined && checksum(manifest) !== digest) {
    throw new Error('Blood server was built with a different UI manifest');
  }
  checkTree(root, manifest);
}
