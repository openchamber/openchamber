import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = pathToFileURL(resolve(process.argv[2], 'lib/spaces') + '/');
const load = name => import(new URL(`${name}.js`, root));
const tools = await load('tools');
const { FILLER_PROGRAM, fillerProgram, buildFillInput } = await load('tools-filler');
const { SpaceError } = await load('errors');
const failure = code => e => e instanceof SpaceError && e.code === code;
const directory = await mkdtemp(join(tmpdir(), 'isolated-tools-'));
const keys = [];
try {
  const file = join(directory, 'package.json');
  await writeFile(file, JSON.stringify({ version: '2.12.1', dependencies: { '@opencode/client': '2.7.0' } }));
  const versions = tools.readHostToolVersions(file);
  assert.deepEqual(versions, { webVersion: '2.12.1', openCodeVersion: '2.7.0' });
  const registry = tools.createRegistryToolsSource(versions);
  const archive = join(directory, 'archive');
  const bytes = Buffer.from([255, 0, 10, 4]);
  await writeFile(archive, bytes);
  const packed = tools.createPackedToolsSource({ webTarballPath: archive, sdkTarballPath: archive, openCodeVersion: versions.openCodeVersion });
  for (const source of [registry, packed]) {
    assert(Object.isFrozen(source));
    assert.equal(tools.requireToolsSource(source), source);
    assert.throws(() => tools.requireToolsSource({ ...source }), failure('invalid_tools_source'));
    const key = tools.toolsContentKey(source, 'local');
    const input = buildFillInput({ key, packageJson: source.packageJson, files: source.files });
    const boundary = input.indexOf(10);
    const header = JSON.parse(input.subarray(0, boundary));
    assert.equal(header.key, key);
    assert.equal(header.files[0].name, 'package.json');
    assert.equal(header.files.length, source.files.length + 1);
    if (source === packed) assert.deepEqual(input.subarray(-8), Buffer.concat([bytes, bytes]));
    keys.push(key, createHash('sha256').update(input).digest('hex'));
  }
  assert.throws(() => tools.createRegistryToolsSource({ ...versions, revision: '/' }), failure('invalid_tools_revision'));
  assert.throws(() => tools.createRegistryToolsSource({ ...versions, webVersion: 'latest' }), failure('invalid_tools_version'));
  assert.throws(() => buildFillInput({ key: keys[0], packageJson: '{}', files: [{ name: 'a/b', bytes }] }), failure('invalid_tools_file'));
  assert.equal(FILLER_PROGRAM, fillerProgram());
  const variant = fillerProgram({ aarch64: 'one', x86_64: 'two' });
  assert.notEqual(variant, FILLER_PROGRAM);
  console.log(JSON.stringify({ keys, payload: createHash('sha256').update(variant).digest('hex') }));
} finally {
  await rm(directory, { recursive: true, force: true });
}
