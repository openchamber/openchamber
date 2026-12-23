import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const lock = Bun.JSONC.parse(read('../../../bun.lock'));
const web = JSON.parse(read('../package.json'));
const sdk = JSON.parse(read('../../sdk/package.json'));
const { name, version, bundleDependencies, optionalDependencies } = web;
const dependencies = { ...web.dependencies };
delete dependencies[sdk.name];
for (const bundled of bundleDependencies) delete dependencies[bundled];
const packages = { '': { name, version, dependencies, optionalDependencies } };

function add(parents, dep, range, optional) {
  const path = [...parents];
  while (path.length && !lock.packages[[...path, dep].join('/')]) path.pop();
  path.push(dep);
  const key = path.join('/');
  const location = `node_modules/${path.join('/node_modules/')}`;
  const [id, registry, meta, integrity] = lock.packages[key] ?? [];
  const pinned = id?.slice(dep.length + 1);
  if (!pinned || !id.startsWith(`${dep}@`) || !Bun.semver.satisfies(pinned, range)) {
    throw new Error(`No matching bun.lock entry for ${key}@${range}`);
  }
  const existing = packages[location];
  if (existing && (!existing.optional || optional)) return;

  if (registry || !integrity) throw new Error(`Expected a public npm package with integrity for ${key}`);
  const { optionalPeers, os, cpu, libc, ...fields } = meta;
  const entry = {
    version: pinned, optional: optional || undefined, integrity,
    resolved: `https://registry.npmjs.org/${dep}/-/${dep.split('/').at(-1)}-${pinned}.tgz`,
    ...fields,
  };
  for (const [field, value] of Object.entries({ os, cpu, libc })) {
    if (value) entry[field] = [value].flat();
  }
  if (optionalPeers) {
    entry.peerDependenciesMeta = Object.fromEntries(optionalPeers.map((peer) => [peer, { optional: true }]));
  }
  packages[location] = entry;
  visit(path, entry, optional);
}

function visit(path, entry, optional) {
  for (const [dep, range] of Object.entries(entry.dependencies ?? {})) add(path, dep, range, optional);
  for (const [dep, range] of Object.entries(entry.optionalDependencies ?? {})) add(path, dep, range, true);
  for (const [dep, range] of Object.entries(entry.peerDependencies ?? {})) {
    if (!entry.peerDependenciesMeta?.[dep]?.optional) add(path.slice(0, -1), dep, range, optional);
  }
}

const load = (file) => JSON.parse(readFileSync(file, 'utf8'));
const save = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);

export function packRuntimeDependencies(root, webTarball, sdkTarball) {
  visit([], packages[''], false);
  const stage = join(root, 'package');
  const clean = join(root, 'runtime');
  mkdirSync(clean);
  save(join(clean, 'package.json'), packages['']);
  save(join(clean, 'npm-shrinkwrap.json'), { name, version, lockfileVersion: 3, requires: true, packages });
  execFileSync('npm', ['ci', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund'], { cwd: clean });
  const modules = join(stage, 'node_modules');
  mkdirSync(stage);
  renameSync(join(clean, 'node_modules'), modules);
  for (const file of ['.bin', '.package-lock.json']) rmSync(join(modules, file), { recursive: true, force: true });
  execFileSync('tar', ['-xzf', webTarball, '-C', root]);
  const sdkDir = join(modules, sdk.name);
  mkdirSync(sdkDir, { recursive: true });
  execFileSync('tar', ['-xzf', sdkTarball, '--strip-components=1', '-C', sdkDir]);
  const manifest = load(join(stage, 'package.json'));
  if (manifest.dependencies[sdk.name] !== sdk.version) throw new Error('The packed web and SDK versions disagree');
  for (const [dep, range] of Object.entries(sdk.dependencies ?? {})) {
    if (!Bun.semver.satisfies(manifest.dependencies[dep] ?? '', range)) {
      throw new Error(`The bundled SDK needs ${dep}@${range} in the web runtime`);
    }
  }
  manifest.bundleDependencies = Object.keys(manifest.dependencies);
  manifest.optionalDependencies = {};
  for (const [location, entry] of Object.entries(packages)) {
    if (!location) continue;
    if (entry.optional) {
      if (!entry.os || entry.dependencies || entry.optionalDependencies || entry.peerDependencies || location.includes('/node_modules/')) {
        throw new Error(`Expected a platform-specific leaf package at ${location}`);
      }
      manifest.optionalDependencies[location.slice('node_modules/'.length)] = entry.version;
      continue;
    }
    const file = join(stage, location, 'package.json');
    const installed = load(file);
    if (installed.version !== entry.version) throw new Error(`Unexpected version at ${location}`);
    if (installed.optionalDependencies) {
      for (const [dep, range] of Object.entries(installed.optionalDependencies)) {
        const leaf = packages[`node_modules/${dep}`];
        if (!leaf?.optional || !Bun.semver.satisfies(leaf.version, range)) {
          throw new Error(`Missing platform dependency ${dep}@${range} for ${location}`);
        }
      }
      delete installed.optionalDependencies;
      save(file, installed);
    }
  }
  save(join(stage, 'package.json'), manifest);
  const output = join(root, `openchamber-web-${version}-bundled.tgz`);
  execFileSync('tar', ['-czf', output, '-C', root, 'package'], { env: { ...process.env, COPYFILE_DISABLE: '1' } });
  return output;
}
