import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { accessSync, constants, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readBinaryArchitecture } from '../../../electron/scripts/binary-architecture.mjs';
import { readPinnedOpenCodeServerVersion, verifyOpenCodeServer } from '../../../electron/scripts/opencode-server-staging.mjs';
import { checkBloodReleasePair } from '../../../../scripts/blood-release-pair.mjs';
import { checkCli } from '../check-cli.mjs';

const [action, digest] = process.argv.slice(2);
const arch = process.env.OC_MAC_ARCH;
assert.ok(['x64', 'arm64'].includes(arch));
const core = 'libexec/opencode-server';
const version = JSON.parse(readFileSync(new URL('../../../../package.json', import.meta.url))).version;
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex');
function files(dir) {
  assert.ok(lstatSync(dir).isDirectory(), dir);
  return readdirSync(dir).flatMap(name => {
    assert.ok(!/[\r\n\\]/.test(name));
    const file = join(dir, name);
    const stat = lstatSync(file);
    if (stat.isDirectory()) return files(file);
    assert.ok(stat.isFile() && stat.nlink === 1, file);
    return file;
  });
}
function manifest(dir) {
  return files(dir).filter(file => file !== join(dir, 'SHA256SUMS')).map(file =>
    `${hash(file)}  ${file.slice(dir.length + 1)}`).sort();
}
function verify(dir) {
  assert.deepEqual(readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trimEnd().split('\n').sort(), manifest(dir));
}
if (action === 'inputs') {
  assert.equal(hash(`${core}/SHA256SUMS`), digest);
  verify(core);
  unlinkSync(`${core}/SHA256SUMS`);
  writeFileSync('libexec/version', `${version}\n`, { flag: 'wx' });
} else {
  assert.ok(action === 'seal' || action === 'verify');
  assert.equal(readFileSync('libexec/version', 'utf8'), `${version}\n`);
}
verify('data');
accessSync('data/espeak-ng-data/phontab');
accessSync(`${core}/node`, constants.X_OK);
assert.equal(readBinaryArchitecture(`${core}/node`, 'darwin'), arch);
const options = { platform: 'darwin', arch, version: readPinnedOpenCodeServerVersion() };
if (action !== 'inputs') {
  const team = process.env.OC_MAC_TEAM_ID;
  const dryRun = process.env.OC_MAC_DRY_RUN === '1';
  if (dryRun) assert.ok(!team && !process.env.OC_MAC_IDENTITY);
  else assert.match(team, /^[A-Z0-9]{10}$/);
  const requirement = `anchor apple generic and certificate leaf[subject.OU] = "${team}" and certificate leaf[field.1.2.840.113635.100.6.1.13] exists`;
  const cli = ['bin/openchamber', 'bin/openchamber-native', 'libexec/oc-cli-commands'];
  for (const file of cli) accessSync(file, constants.X_OK);
  assert.equal(hash(cli[0]), hash(cli[1]));
  const addon = files('bin').filter(name => name.endsWith('.node'));
  for (const file of [...cli, ...addon, 'libexec/server', 'libexec/npm-owner', 'libexec/oc-workflow-vm', 'libexec/oc-workflow-engine',
    ...files('lib'), ...files(core).filter(name => execFileSync('/usr/bin/file', ['-b', name], { encoding: 'utf8' }).startsWith('Mach-O'))]) {
    assert.equal(readBinaryArchitecture(file, 'darwin'), arch, file);
    execFileSync('/usr/bin/codesign', ['--verify', '--strict', ...dryRun ? [] : ['-R', requirement], file]);
    const deps = execFileSync('/usr/bin/otool', ['-L', file], { encoding: 'utf8' }).trimEnd().split('\n').slice(1);
    if (file.startsWith(`${core}/`) || addon.includes(file)) {
      const id = execFileSync('/usr/bin/otool', ['-D', file], { encoding: 'utf8' }).trimEnd().split('\n')[1];
      if (id && deps[0]?.trim().split(' (compatibility version')[0] === id) deps.shift();
    }
    for (const dep of deps) {
      const name = dep.trim().split(' (compatibility version')[0];
      assert.ok(!name.split('/').includes('..'), dep);
      if (name.startsWith('/usr/lib/') || name.startsWith('/System/Library/')) continue;
      assert.match(name, /^@rpath\/lib[\w.+-]+\.dylib$/);
      accessSync(join('lib', name.slice(7)));
    }
  }
  const rows = [...files('bin'), ...files('lib'), ...files('libexec'), ...files('server'), 'ui-server.sha256', 'data/SHA256SUMS'];
  const expected = rows.sort().map(file => `${hash(file)}  ${file}\n`).join('');
  if (action === 'seal') writeFileSync('SHA256SUMS', expected, { flag: 'wx' });
  assert.equal(readFileSync('SHA256SUMS', 'utf8'), expected);
  checkBloodReleasePair('.', undefined, 'darwin');
  if (process.arch === arch) {
    options.runtime = `${core}/node`;
    assert.equal(execFileSync(cli[0], ['--version'], { encoding: 'utf8' }).trim(), version);
  }
}
verifyOpenCodeServer(core, options);
if (action === 'verify' && process.arch === arch && process.env.OC_MAC_CHECK_CLI === '1') {
  const root = process.cwd();
  assert.ok(root.startsWith('/private/tmp/opencode/'));
  const profile = mkdtempSync('/private/tmp/opencode/oc-profile-');
  try {
    const work = mkdtempSync('/private/tmp/opencode/oc-cli-');
    try {
      const home = join(work, 'home');
      const project = join(work, 'project');
      for (const dir of [home, project]) mkdirSync(dir, { mode: 0o700 });
      await checkCli(root, version, {
        HOME: home, PATH: '/usr/bin:/bin', OPENCHAMBER_LOCAL_DIRECTORY: project,
        OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_DIST: join(root, 'dist'),
        OPENCHAMBER_LOCAL_TOKEN: randomBytes(32).toString('hex'),
      });
    } finally {
      rmSync(work, { recursive: true, force: true });
    }
  } finally {
    rmSync(profile, { recursive: true, force: true });
  }
}
