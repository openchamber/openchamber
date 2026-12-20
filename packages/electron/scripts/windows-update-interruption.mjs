import fs from 'node:fs';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { setImmediate as nextTurn, setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  installedVersion, isRunning, killTree, leftovers, runInstaller, shortcutTargets, snapshot, startInstaller, startedVersion, uninstall, waitForExit,
} from './windows-installer-harness.mjs';

const { values } = parseArgs({
  options: {
    old: { type: 'string' },
    new: { type: 'string' },
    dir: { type: 'string' },
    product: { type: 'string', default: 'OpenChamber' },
    moments: { type: 'string', default: '12' },
    report: { type: 'string' },
    'allow-broken': { type: 'boolean', default: false },
  },
});
if (!values.old || !values.new || !values.dir) {
  console.error('Usage: windows-update-interruption.mjs --old <exe> --new <exe> --dir <install-dir> [--product <name>] [--moments <n>] [--report <file>] [--allow-broken]');
  process.exit(2);
}
const { dir, product } = values;
const exe = path.join(dir, `${product}.exe`);
const VERSION = "require('./resources/app.asar/package.json').version";
const UPDATE = ['--updated', '/S'];

const installOld = async () => {
  for (let attempt = 1; ; attempt += 1) {
    await uninstall(dir, product);
    const code = await runInstaller(values.old, ['/S']);
    if (code === 0) return;
    console.log(`The old installer exited with ${code}`);
    if (attempt === 5) throw new Error('Could not install the old version');
  }
};
const describe = (versions) => {
  const started = startedVersion(dir, product, VERSION);
  return {
    files: installedVersion(dir, versions),
    started,
    shortcuts: started !== 'no executable' && shortcutTargets(product).every((target) => target.toLowerCase() === exe.toLowerCase()) ? 'work' : 'dead',
    leftovers: leftovers(dir).join(' ') || '-',
  };
};

await installOld();
const versions = { old: snapshot(dir) };
const oldVersion = startedVersion(dir, product, VERSION);
const startedAt = performance.now();
const exitCode = await runInstaller(values.new, UPDATE);
const duration = performance.now() - startedAt;
if (exitCode !== 0) throw new Error(`The new installer exited with ${exitCode}`);
versions.new = snapshot(dir);
const newVersion = startedVersion(dir, product, VERSION);
console.log(`${oldVersion} -> ${newVersion}, uninterrupted update: ${(duration / 1000).toFixed(1)} s, ${JSON.stringify(describe(versions))}`);
if (installedVersion(dir, versions) !== 'new') throw new Error('Both installers carry the same files');

const count = Number(values.moments);
const moments = Array.from({ length: count }, (_, index) => {
  const after = (duration * (index + 1)) / (count + 1);
  return { name: `${(after / 1000).toFixed(1)} s`, wait: () => delay(after) };
});
for (const after of [0, 50, 200, 500, 1000, 2000]) {
  moments.push({
    name: `swap + ${after} ms`,
    wait: async (child) => {
      while (isRunning(child) && !fs.existsSync(path.join(dir, '.update-old')) && fs.existsSync(exe)) await nextTurn();
      if (after) await delay(after);
    },
  });
}

const rows = [];
for (const moment of moments) {
  if (installedVersion(dir, versions) !== 'old') await installOld();
  const child = startInstaller(values.new, UPDATE);
  await moment.wait(child);
  const finished = !isRunning(child);
  if (finished) await waitForExit(child);
  else await killTree(child);
  const after = describe(versions);
  const retryCode = await runInstaller(values.new, UPDATE);
  const later = describe(versions);
  const ok = after.files !== 'broken' && [oldVersion, newVersion].includes(after.started) && after.shortcuts === 'work'
    && retryCode === 0 && later.files === 'new' && later.started === newVersion && later.leftovers === '-';
  const row = { moment: moment.name + (finished ? ' (had finished)' : ''), ...after, 'update later': `${later.started} (${later.files})`, ok };
  rows.push(row);
  console.log(JSON.stringify(row));
}
console.table(rows);
if (values.report) {
  const columns = Object.keys(rows[0]);
  fs.writeFileSync(values.report, [
    `${oldVersion} -> ${newVersion}, uninterrupted update ${(duration / 1000).toFixed(1)} s`, '',
    `| ${columns.join(' | ')} |`, `|${' --- |'.repeat(columns.length)}`,
    ...rows.map((row) => `| ${columns.map((column) => row[column]).join(' | ')} |`), '',
  ].join('\n'));
}
await uninstall(dir, product);
const broken = rows.filter((row) => !row.ok).length;
console.log(`${rows.length - broken} of ${rows.length} interruptions left a working app`);
if (broken && !values['allow-broken']) process.exit(1);
