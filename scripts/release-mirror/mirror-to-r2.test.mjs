import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { NIGHTS_KEPT } from '../changelog/canary-notes.mjs';
import { forEachParallel, manifestFiles, planMirror, releaseVersionOf, retrying } from './mirror-to-r2.mjs';

const stable = (name) => `desktop/stable/${name}`;
const canary = (name) => `desktop/canary/${name}`;

test('reads every file a manifest names', () => {
  const manifest = `version: 2.7.0
files:
  - url: OpenChamber-2.7.0-mac-arm64.zip
    sha512: abc
    size: 1
  - url: 'OpenChamber-2.7.0-mac-x64.zip'
    size: 2
path: OpenChamber-2.7.0-mac-arm64.zip
releaseDate: '2026-11-08T01:46:33.163Z'
`;
  assert.deepEqual(manifestFiles(manifest), ['OpenChamber-2.7.0-mac-arm64.zip', 'OpenChamber-2.7.0-mac-x64.zip', 'OpenChamber-2.7.0-mac-arm64.zip']);
});

test('tells a release and a Canary night from the file name', () => {
  assert.equal(releaseVersionOf('OpenChamber-2.7.0-win-x64.exe'), '2.7.0');
  assert.equal(releaseVersionOf('OpenChamber-2.7.1-canary.20261108.12-29901784-android.apk'), '2.7.1-canary.20261108.12');
  assert.equal(releaseVersionOf('OpenChamber-canary-android.apk'), null);
  assert.equal(releaseVersionOf('canary-notes.json'), null);
});

test('Stable keeps the previous release whole, deletes older files and keeps every blockmap', () => {
  const keys = ['2.6.0', '2.6.1', '2.7.0'].flatMap((version) => [stable(`OpenChamber-${version}-win-x64.exe`), stable(`OpenChamber-${version}-win-x64.exe.blockmap`)])
    .concat(stable('latest.yml'));
  assert.deepEqual(planMirror(keys, '2.7.0').remove, [stable('OpenChamber-2.6.0-win-x64.exe')]);
  // Mirroring the next release: 2.7.0 becomes the previous one and stays.
  assert.deepEqual(planMirror(keys, '2.7.1').remove, [stable('OpenChamber-2.6.0-win-x64.exe'), stable('OpenChamber-2.6.1-win-x64.exe')]);
});

test('the release the website links stays when a release in between was never published', () => {
  // 2.7.0 is live; 2.7.1 reached the mirror but was never published; now 2.7.2.
  const keys = ['2.7.0', '2.7.1'].map((version) => stable(`OpenChamber-${version}-win-x64.exe`));
  assert.deepEqual(planMirror(keys, '2.7.2', 'stable', ['2.7.0']).remove, []);
  assert.deepEqual(planMirror(keys, '2.7.2', 'stable').remove, [stable('OpenChamber-2.7.0-win-x64.exe')]);
});

test('Canary keeps the blockmaps of the nights its notes cover and nothing else of older nights', () => {
  const nights = Array.from({ length: NIGHTS_KEPT + 2 }, (_, index) => `2.7.1-canary.202611${String(index + 1).padStart(2, '0')}.${index + 1}`);
  const tonight = nights.at(-1);
  const keys = nights.flatMap((version) => [canary(`OpenChamber-${version}-win-x64.exe`), canary(`OpenChamber-${version}-win-x64.exe.blockmap`)])
    .concat(canary('latest.yml'), canary('OpenChamber-canary-android.apk'), canary('canary-notes.json'), canary('files.json'));
  const removed = planMirror(keys, tonight, 'canary').remove;
  // Every older night's installer goes; tonight's stays.
  for (const version of nights.slice(0, -1)) assert.ok(removed.includes(canary(`OpenChamber-${version}-win-x64.exe`)));
  assert.ok(!removed.includes(canary(`OpenChamber-${tonight}-win-x64.exe`)));
  // Blockmaps of the two nights beyond the kept ones go, the rest stay.
  assert.deepEqual(removed.filter((key) => key.endsWith('.blockmap')), nights.slice(0, 2).map((version) => canary(`OpenChamber-${version}-win-x64.exe.blockmap`)));
  // Files with fixed names are replaced, never deleted.
  assert.ok(!removed.some((key) => /canary-android\.apk$|canary-notes\.json$|files\.json$|\.yml$/.test(key)));
});

test('an empty mirror takes the first build', () => {
  assert.deepEqual(planMirror([], '2.7.0').remove, []);
  assert.deepEqual(planMirror([], '2.7.1-canary.20261108.12', 'canary').remove, []);
});

test('refuses a build older than one the mirror serves, and allows the same one again', () => {
  assert.match(planMirror([stable('OpenChamber-2.7.1-mac-arm64.zip')], '2.7.0').refuse, /2\.7\.1/);
  assert.deepEqual(planMirror([stable('OpenChamber-2.7.0-mac-arm64.zip')], '2.7.0').remove, []);
  assert.match(planMirror([stable('OpenChamber-2.10.0-win-x64.exe')], '2.9.0').refuse, /2\.10\.0/);
  // Nights order by day, then by run number.
  assert.match(planMirror([canary('OpenChamber-2.7.1-canary.20261109.3-win-x64.exe')], '2.7.1-canary.20261108.12', 'canary').refuse, /20261109/);
  assert.deepEqual(planMirror([canary('OpenChamber-2.7.1-canary.20261108.9-win-x64.exe')], '2.7.1-canary.20261108.12', 'canary').remove, [canary('OpenChamber-2.7.1-canary.20261108.9-win-x64.exe')]);
});

test('an upload that fails is tried again, and the last failure comes through', async () => {
  let calls = 0;
  const flaky = async () => { calls += 1; if (calls < 3) throw new Error('InvalidPart'); return 'done'; };
  assert.equal(await retrying(flaky, { pauseMs: 0 }), 'done');
  assert.equal(calls, 3);

  calls = 0;
  const broken = async () => { calls += 1; throw new Error(`InvalidPart ${calls}`); };
  await assert.rejects(retrying(broken, { pauseMs: 0 }), /InvalidPart 3/);
  assert.equal(calls, 3);
});

test('uploads at most the limit at once and starts the next one as soon as one ends', async () => {
  const uploads = new Map(['a', 'b', 'c'].map((name) => [name, Promise.withResolvers()]));
  const started = [];
  const cStarted = Promise.withResolvers();
  const done = forEachParallel([...uploads.keys()], 2, (name) => {
    started.push(name);
    if (name === 'c') cStarted.resolve();
    return uploads.get(name).promise;
  });
  assert.deepEqual(started, ['a', 'b']);
  uploads.get('b').resolve();
  await cStarted.promise;
  uploads.get('a').resolve();
  uploads.get('c').resolve();
  await done;
  assert.deepEqual(started, ['a', 'b', 'c']);
});

test('a failed upload waits for the running ones and starts no more', async () => {
  const running = Promise.withResolvers();
  const started = [];
  let settled = false;
  const done = forEachParallel(['broken', 'running', 'never'], 2, async (name) => {
    started.push(name);
    if (name === 'broken') throw new Error('InvalidPart');
    await running.promise;
  }).finally(() => { settled = true; });
  const rejected = assert.rejects(done, /InvalidPart/);
  await new Promise(setImmediate);
  assert.equal(settled, false);
  running.resolve();
  await rejected;
  assert.deepEqual(started, ['broken', 'running']);
});

/** Runs the script against an `aws` that records when each call starts and ends. */
const mirrorWithRecordedAws = async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'oc-mirror-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const log = path.join(root, 'calls');
  writeFileSync(log, '');
  const names = ['mac-arm64.zip', 'mac-x64.zip', 'win-x64.exe', 'linux-x86_64.AppImage', 'linux-arm64.AppImage'].map((suffix) => `OpenChamber-2.7.0-${suffix}`);
  for (const name of names) writeFileSync(path.join(root, name), name);
  writeFileSync(path.join(root, 'latest.yml'), `version: 2.7.0\nfiles:\n  - url: ${names[2]}\n`);
  const aws = path.join(root, 'aws');
  writeFileSync(aws, `#!/usr/bin/env bash
if [[ "$1" == s3api ]]; then echo '{"Contents":[{"Key":"desktop/stable/OpenChamber-2.5.0-win-x64.exe"},{"Key":"desktop/stable/OpenChamber-2.6.0-win-x64.exe"}]}'; exit; fi
target="$4"; [[ "$2" == rm ]] && target="$3"
echo "start $2 \${target##*/}" >> "${log}"
sleep 0.05
echo "end $2 \${target##*/}" >> "${log}"
`);
  chmodSync(aws, 0o755);
  const script = fileURLToPath(new URL('./mirror-to-r2.mjs', import.meta.url));
  const code = await new Promise((resolve) => {
    execFile(process.execPath, [script, '--channel', 'stable', '--dir', root, '--version', '2.7.0'], {
      env: { ...process.env, PATH: `${root}${path.delimiter}${process.env.PATH}`, R2_ACCOUNT_ID: 'test' },
    }, (error) => resolve(error ? error.code : 0));
  });
  return { code, names, calls: readFileSync(log, 'utf8').trim().split('\n') };
};

test('every file is up before the manifest, then the index, then older files go', async (t) => {
  const { code, names, calls } = await mirrorWithRecordedAws(t);
  assert.equal(code, 0);
  const manifest = calls.indexOf('start cp latest.yml');
  for (const name of names) assert.ok(calls.indexOf(`end cp ${name}`) >= 0 && calls.indexOf(`end cp ${name}`) < manifest, name);
  assert.deepEqual(calls.slice(manifest), [
    'start cp latest.yml', 'end cp latest.yml',
    'start cp files.json', 'end cp files.json',
    'start rm OpenChamber-2.5.0-win-x64.exe', 'end rm OpenChamber-2.5.0-win-x64.exe',
  ]);
});
