import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const root = read('package.json');
const manifests = ['package.json', ...root.workspaces.flatMap((pattern) =>
  Array.from(new Bun.Glob(`${pattern}/package.json`).scanSync({ onlyFiles: true })))];
const packages = manifests.map((file) => [file, read(file)]);
const local = new Set(packages.map(([, manifest]) => manifest.name));
const exact = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[\w.-]+)?(?:\+[\w.-]+)?$/;

for (const [file, manifest] of packages) {
  for (const field of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    if (file === join('packages', 'sdk', 'package.json') && field === 'dependencies') continue;
    for (const [name, spec] of Object.entries(manifest[field] ?? {})) {
      if (local.has(name) && spec.startsWith('workspace:')) continue;
      if (exact.test(spec) && Bun.semver.satisfies(spec, spec)) continue;
      console.error(`${file}: ${field}.${name} must use an exact version, got ${spec}`);
      process.exitCode = 1;
    }
  }
}
