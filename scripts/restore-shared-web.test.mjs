import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const restoreScript = fileURLToPath(new URL('../.github/actions/restore-shared-web/restore.sh', import.meta.url));
const restoreOutputs = path.join(path.dirname(restoreScript), 'restore-outputs.sh');
const webVersion = '2.10.1-canary.20261216.1';
const webFiles = [
  'packages/web/dist/index.html',
  'packages/web/dist/mobile.html',
  'packages/web/build/server/index.js',
  'packages/web/build/bin/cli.js',
];

function write(root, file, contents) {
  const destination = path.join(root, file);
  mkdirSync(path.dirname(destination), { recursive: true });
  writeFileSync(destination, contents);
}

function fixture(t, files = webFiles, { blood = false, corruptUI = false } = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'oc shared web '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const producer = path.join(root, 'producer');
  const consumer = path.join(root, 'consumer');
  const artifact = path.join(root, 'shared-web');
  const archive = path.join(artifact, 'web.tar');

  for (const file of files) write(producer, file, `built ${file}`);
  if (blood) {
    const manifest = files.map(file => `${createHash('sha256').update(`built ${file}`).digest('hex')}  ${file}\n`).join('');
    write(producer, 'ui-dist.sha256', manifest);
    if (corruptUI) write(producer, 'dist/index.html', 'different UI');
  }
  mkdirSync(artifact);
  execFileSync('tar', ['-cf', archive, ...(blood ? ['dist', 'ui-dist.sha256'] : files)], { cwd: producer });
  const checksum = createHash('sha256').update(readFileSync(archive)).digest('hex');
  write(artifact, 'web.sha256', `${checksum}  web.tar\n`);

  write(consumer, blood ? 'package.json' : 'packages/web/package.json', JSON.stringify({ version: webVersion }));
  write(consumer, blood ? 'dist/stale.js' : 'packages/web/dist/stale.js', 'stale output');
  write(consumer, 'packages/sdk/dist/index.js', 'runner SDK');
  let source;
  if (blood) {
    symlinkSync(fileURLToPath(new URL('.', import.meta.url)), path.join(consumer, 'scripts'), 'junction');
    source = 'a'.repeat(40);
  } else {
    execFileSync('git', ['init', '-q'], { cwd: consumer });
    execFileSync('git', [
      '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
      'commit', '--allow-empty', '--no-verify', '--no-gpg-sign', '-qm', 'Fixture',
    ], { cwd: consumer });
    source = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: consumer, encoding: 'utf8' }).trim();
  }
  write(artifact, 'source', `${source}\r\n`);
  write(artifact, 'version', `${webVersion}\r\n`);

  write(root, 'bash-env', 'sha256sum() { return 127; }\n');
  const restore = (expected = checksum) => spawnSync('bash', blood
    ? [restoreOutputs, artifact, expected, source]
    : [restoreScript, artifact, expected], {
    cwd: consumer,
    encoding: 'utf8',
    env: { ...process.env, OPENCHAMBER_RUNTIME: 'web', BASH_ENV: path.join(root, 'bash-env') },
  });
  return { artifact, archive, consumer, restore };
}

test('restores the portable build without GNU sha256sum and keeps the consumer SDK', (t) => {
  const { consumer, restore } = fixture(t);
  const result = restore();
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr);
  for (const file of webFiles) {
    assert.equal(readFileSync(path.join(consumer, file), 'utf8'), `built ${file}`);
  }
  assert.equal(existsSync(path.join(consumer, 'packages/web/dist/stale.js')), false);
  assert.equal(readFileSync(path.join(consumer, 'packages/sdk/dist/index.js'), 'utf8'), 'runner SDK');
});

const bloodFiles = ['index.html', 'mobile.html', 'mini-chat.html', 'sw.js', 'share-document.js']
  .map(name => `dist/${name}`);

test('restores the Blood UI without the web workspace', (t) => {
  const { consumer, restore } = fixture(t, bloodFiles, { blood: true });
  const result = restore();
  assert.equal(result.status, 0, result.stderr);
  for (const file of bloodFiles) assert.equal(readFileSync(path.join(consumer, file), 'utf8'), `built ${file}`);
  assert.ok(existsSync(path.join(consumer, 'ui-dist.sha256')));
  assert.equal(existsSync(path.join(consumer, 'packages/web')), false);
  assert.equal(existsSync(path.join(consumer, 'dist/stale.js')), false);
});

test('rejects a Blood UI that differs from its manifest before replacing local output', (t) => {
  const { consumer, restore } = fixture(t, bloodFiles, { blood: true, corruptUI: true });
  const result = restore();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Blood UI files differ/);
  assert.equal(readFileSync(path.join(consumer, 'dist/stale.js'), 'utf8'), 'stale output');
});

const invalidArtifacts = [
  ['different commit', ({ artifact }) => write(artifact, 'source', '0'.repeat(40)), /does not match checkout/],
  ['different version', ({ artifact }) => write(artifact, 'version', '0.0.0'), /does not match web version/],
  ['different producer digest', ({ artifact }) => write(artifact, 'web.sha256', `${'0'.repeat(64)}  web.tar\n`), /does not match the producer output/],
  ['damaged archive', ({ archive }) => appendFileSync(archive, 'corruption'), /artifact checksum mismatch/],
];

for (const [problem, invalidate, message] of invalidArtifacts) {
  test(`refuses a ${problem} before replacing local output`, (t) => {
    const build = fixture(t);
    invalidate(build);
    const { consumer, restore } = build;
    const result = restore();
    assert.equal(result.status, 1);
    assert.match(result.stdout + result.stderr, message);
    assert.equal(readFileSync(path.join(consumer, 'packages/web/dist/stale.js'), 'utf8'), 'stale output');
  });
}

test('refuses a replacement archive even when its own checksum is correct', (t) => {
  const build = fixture(t);
  appendFileSync(build.archive, 'different bytes');
  const replaced = createHash('sha256').update(readFileSync(build.archive)).digest('hex');
  write(build.artifact, 'web.sha256', `${replaced}  web.tar\n`);
  const result = build.restore();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /does not match the producer output/);
  assert.equal(readFileSync(path.join(build.consumer, 'packages/web/dist/stale.js'), 'utf8'), 'stale output');
});

test('refuses a verified archive without the mobile entry', (t) => {
  const { restore } = fixture(t, webFiles.filter((file) => !file.endsWith('/mobile.html')));
  const result = restore();
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing packages\/web\/dist\/mobile\.html/);
});
