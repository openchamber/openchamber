import assert from 'node:assert/strict';

const [work, stage, ...versions] = process.argv.slice(2);
for (const spec of versions) {
  const [name, version] = spec.split('@');
  const pkg = await Bun.file(`${work}/node_modules/${name}/package.json`).json();
  assert.equal(pkg.name, name);
  assert.equal(pkg.version, version, `Expected ${spec}`);
}
assert.equal(Bun.version, '1.4.5', 'Revalidate host ABI and snapshots before changing the embedded engine');
const entry = `${work}/engine.mjs`;
const bundle = await Bun.build({
  entrypoints: [entry],
  target: 'bun', outdir: work, naming: 'compiled.mjs',
});
if (!bundle.success) throw new AggregateError(bundle.logs);
const file = `${stage}/oc-workflow-engine`;
const mac = process.platform === 'darwin' && process.env.OC_MAC_ARCH;
const build = Bun.spawnSync([process.execPath, '--no-env-file', '--no-install', 'build', '--compile',
  ...(mac ? [`--target=bun-darwin-${mac}`, `--compile-executable-path=${process.env.OC_MAC_BUN}`] : []),
  '--no-compile-autoload-dotenv', '--no-compile-autoload-bunfig', 'compiled.mjs', '--outfile', file],
{ cwd: work, stderr: 'inherit' });
assert.ok(build.success);
if (mac) process.exit(0);
const digest = async path => [...new Bun.CryptoHasher('sha256').update(await Bun.file(path).arrayBuffer()).digest()].join(',');
await Bun.write(`${stage}/include/automation_digest.h`,
  `#define OCWF_HAS_ENGINE 1\nstatic const unsigned char automation_digest[32] = {${await digest(`${stage}/oc-workflow-vm`)}};\n` +
  `static const unsigned char engine_digest[32] = {${await digest(file)}};\n`);
