const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const LOCKFILE_PATH = path.resolve(__dirname, '..', '..', '..', 'bun.lock');

const registryTarballUrl = (name, version) => (
  `https://registry.npmjs.org/${name}/-/${name.split('/').pop()}-${version}.tgz`
);

const readLockedIntegrity = (name, version, lockfilePath = LOCKFILE_PATH) => {
  const spec = `"${name}@${version}"`;
  const entry = fs.readFileSync(lockfilePath, 'utf8').split('\n').find((line) => line.includes(spec));
  const integrity = entry ? /"sha512-([A-Za-z0-9+/=]+)"/.exec(entry)?.[1] : null;
  if (!integrity) {
    throw new Error(`bun.lock has no sha512 for ${name}@${version}`);
  }
  return integrity;
};

const archiveMatches = (archivePath, integrity) => (
  createHash('sha512').update(fs.readFileSync(archivePath)).digest('base64') === integrity
);

const fetchLockedArchive = async ({ name, version, archivePath, lockfilePath = LOCKFILE_PATH, fetchImpl = fetch }) => {
  const integrity = readLockedIntegrity(name, version, lockfilePath);
  if (fs.existsSync(archivePath) && archiveMatches(archivePath, integrity)) {
    return { archivePath, cached: true };
  }
  const url = registryTarballUrl(name, version);
  const response = await fetchImpl(url);
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`);
  }
  fs.mkdirSync(path.dirname(archivePath), { recursive: true });
  const temp = `${archivePath}.tmp`;
  fs.writeFileSync(temp, Buffer.from(await response.arrayBuffer()));
  if (!archiveMatches(temp, integrity)) {
    fs.rmSync(temp, { force: true });
    throw new Error(`Downloaded ${name}@${version} does not match the sha512 in bun.lock`);
  }
  fs.renameSync(temp, archivePath);
  return { archivePath, cached: false };
};

const extractArchive = (archivePath, destination) => {
  fs.rmSync(destination, { recursive: true, force: true });
  fs.mkdirSync(destination, { recursive: true });
  const result = spawnSync('tar', ['-xzf', path.relative(destination, archivePath)], {
    cwd: destination,
    encoding: 'utf8',
    stdio: 'pipe',
    windowsHide: true,
  });
  if (result.status !== 0) {
    throw new Error(`Failed to extract ${archivePath}${result.stderr ? `\n${result.stderr.trim()}` : ''}`);
  }
};

module.exports = { readLockedIntegrity, fetchLockedArchive, extractArchive };
