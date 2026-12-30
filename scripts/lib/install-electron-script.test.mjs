import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { installElectronScript } from './install-electron-script.mjs';

const stand = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-install-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const built = path.join(dir, 'build', 'OpenChamber.app');
  const installed = path.join(dir, 'Applications', 'OpenChamber.app');
  for (const bundle of [built, installed]) {
    fs.mkdirSync(path.join(bundle, 'Contents', 'MacOS'), { recursive: true });
    fs.writeFileSync(path.join(bundle, 'Contents', 'MacOS', 'OpenChamber'), '#!/bin/sh\n', { mode: 0o755 });
  }
  fs.writeFileSync(path.join(built, 'version'), 'new');
  fs.writeFileSync(path.join(installed, 'version'), 'old');
  const opened = path.join(dir, 'opened');
  const opener = path.join(dir, 'open.sh');
  fs.writeFileSync(opener, `#!/bin/sh\necho "$1" >> ${JSON.stringify(opened)}\n`, { mode: 0o755 });
  return { dir, built, installed, lock: path.join(dir, 'install.lock'), opened, opener };
};

const install = (paths, extra = {}, env = process.env) => spawnSync('/bin/sh', ['-c', installElectronScript({
  built: paths.built,
  installed: paths.installed,
  waitForPid: 999999,
  lock: paths.lock,
  logFile: '/tmp/rebuild-install.log',
  stateFile: path.join(paths.dir, 'install.state'),
  openCommand: JSON.stringify(paths.opener),
  notifyCommand: `echo >> ${JSON.stringify(path.join(paths.dir, 'notices'))}`,
  ...extra,
})], { encoding: 'utf8', env });

test('the new build replaces the installed app, opens it and leaves nothing behind', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  const result = install(paths);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
  assert.equal(fs.existsSync(paths.opened), true);
  assert.equal(fs.existsSync(`${paths.installed}.new`), false);
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
});

test('a second install while one runs leaves the app alone', { skip: process.platform !== 'darwin', timeout: 30_000 }, async (t) => {
  const paths = stand(t);
  const holder = spawn('perl', ['-MFcntl=:flock', '-e', 'open(my $f, ">>", $ARGV[0]) or die; flock($f, LOCK_EX) or die; print "held\n"; $| = 1; sleep 30', paths.lock], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => holder.kill('SIGKILL'));
  await once(holder.stdout, 'data');
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(paths.opened), false);
  assert.match(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /still installing/);
});

test('a lock file left by an install that is gone does not block the next one', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.writeFileSync(paths.lock, '');
  const result = install(paths);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
});

test('an earlier install that left no app in place gets the previous app back before it starts', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.renameSync(paths.installed, `${paths.installed}.previous`);
  fs.mkdirSync(path.join(`${paths.installed}.new`, 'Contents'), { recursive: true });
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.equal(fs.existsSync(paths.opened), true);
});

test('a build that cannot be copied leaves the installed app unchanged', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(paths.opened), true);
  assert.match(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /Copying the new build failed.*open again.*Details: \/tmp\/rebuild-install.log/);
  assert.match(result.stdout, /copying the new build/);
});

test('a first install needs no app already in place', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.rmSync(paths.installed, { recursive: true });
  const result = install(paths);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
});

test('a build that does not open puts the previous app back', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.writeFileSync(paths.opener, `#!/bin/sh\necho "$1" >> ${JSON.stringify(paths.opened)}\n[ $(wc -l < ${JSON.stringify(paths.opened)}) -gt 1 ]\n`, { mode: 0o755 });
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.equal(fs.readFileSync(paths.opened, 'utf8').trim().split('\n').length, 2);
});

const hasCompiler = process.platform === 'darwin' && spawnSync('cc', ['--version']).status === 0;

test('a running app from the installed path is asked to quit without installing an update, then replaced', { skip: !hasCompiler }, (t) => {
  const paths = stand(t);
  const executable = path.join(paths.installed, 'Contents', 'MacOS', 'OpenChamber');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  const source = path.join(paths.dir, 'app.c');
  fs.writeFileSync(source, '#include <unistd.h>\nint main(void) { for (;;) pause(); }\n');
  assert.equal(spawnSync('cc', ['-o', executable, source]).status, 0);
  spawnSync('/bin/sh', ['-c', `( ${JSON.stringify(executable)} >/dev/null 2>&1 & )`]);
  const running = () => spawnSync('/bin/sh', ['-c', `ps -axo ppid=,comm= | awk -v exe=${JSON.stringify(executable)} '$1 == 1 && $2 == exe'`], { encoding: 'utf8' }).stdout.trim();
  assert.notEqual(running(), '');
  const result = install(paths);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(running(), '');
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
});

test('an app started from a terminal is found and stopped too', { skip: !hasCompiler, timeout: 60_000 }, async (t) => {
  const paths = stand(t);
  const executable = path.join(paths.installed, 'Contents', 'MacOS', 'OpenChamber');
  fs.mkdirSync(path.dirname(executable), { recursive: true });
  const source = path.join(paths.dir, 'app.c');
  fs.writeFileSync(source, '#include <unistd.h>\nint main(void) { for (;;) pause(); }\n');
  assert.equal(spawnSync('cc', ['-o', executable, source]).status, 0);
  const app = spawn(executable, [], { stdio: 'ignore' });
  t.after(() => { try { app.kill('SIGKILL'); } catch {} });
  const result = install(paths);
  assert.equal(result.status, 0, result.stderr);
  const [, signal] = app.exitCode !== null || app.signalCode !== null ? [app.exitCode, app.signalCode] : await once(app, 'exit');
  assert.equal(signal ?? app.signalCode, 'SIGTERM');
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
});

test('an install that stopped before the new app opened gives the previous app back first', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.writeFileSync(path.join(paths.dir, 'install.state'), 'swapping\n');
  fs.cpSync(paths.installed, `${paths.installed}.previous`, { recursive: true });
  fs.writeFileSync(path.join(paths.installed, 'version'), 'unconfirmed');
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.match(result.stdout, /putting the previous app back/);
});

test('a first install whose app does not open leaves nothing installed and says so', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.rmSync(paths.installed, { recursive: true });
  fs.writeFileSync(paths.opener, '#!/bin/sh\nexit 1\n', { mode: 0o755 });
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.equal(fs.existsSync(paths.installed), false);
  assert.match(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /not installed/);
});

test('a previous copy an earlier cleanup left half deleted never replaces the working app', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.mkdirSync(path.join(`${paths.installed}.previous`, 'Contents', 'Resources'), { recursive: true });
  const result = install(paths);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'new');
  assert.match(result.stdout, /removing the copy an earlier install left/);
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.deepEqual(fs.readdirSync(path.dirname(paths.installed)).filter((name) => name.includes('.discard')), []);
});

test('a rejected first install that cannot be removed is reported where it is and not opened', { skip: process.platform !== 'darwin' }, (t) => {
  let unlock = () => {};
  t.after(() => unlock());
  const paths = stand(t);
  unlock = () => fs.chmodSync(path.join(paths.installed, 'Contents'), 0o755);
  fs.rmSync(paths.installed, { recursive: true });
  fs.writeFileSync(paths.opener, `#!/bin/sh\nchmod 555 ${JSON.stringify(paths.installed)}/Contents\nexit 1\n`, { mode: 0o755 });
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.match(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /could not be removed/);
  assert.doesNotMatch(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /not installed\./);
});

test('a finished install whose cleanup failed is not undone by the next run', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.cpSync(paths.installed, `${paths.installed}.previous`, { recursive: true });
  fs.writeFileSync(path.join(paths.installed, 'version'), 'installed');
  fs.writeFileSync(path.join(paths.dir, 'install.state'), 'done\n');
  fs.mkdirSync(path.join(`${paths.installed}.discard-123`, 'stuck'), { recursive: true });
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'installed');
  assert.equal(fs.existsSync(`${paths.installed}.previous`), false);
  assert.deepEqual(fs.readdirSync(path.dirname(paths.installed)).filter((name) => name.includes('.discard')), []);
});

test('a state that cannot be written stops the install before the app is moved aside', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.mkdirSync(path.join(paths.dir, 'install.state'));
  const result = install(paths);
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
  assert.match(fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8'), /Could not write/);
});

test('a missing state keeps the previous app instead of discarding it', { skip: process.platform !== 'darwin' }, (t) => {
  const paths = stand(t);
  fs.cpSync(paths.installed, `${paths.installed}.previous`, { recursive: true });
  fs.writeFileSync(path.join(paths.installed, 'version'), 'unconfirmed');
  const result = install({ ...paths, built: path.join(paths.dir, 'missing', 'OpenChamber.app') });
  assert.notEqual(result.status, 0);
  assert.equal(fs.readFileSync(path.join(paths.installed, 'version'), 'utf8'), 'old');
});

const fakeApp = (t, paths, body = 'for (;;) pause();') => {
  const executable = path.join(paths.installed, 'Contents', 'MacOS', 'OpenChamber');
  const source = path.join(paths.dir, 'app.c');
  fs.writeFileSync(source, `#include <signal.h>\n#include <unistd.h>\nint main(void) { ${body} }\n`);
  assert.equal(spawnSync('cc', ['-o', executable, source]).status, 0);
  const running = () => spawnSync('/bin/sh', ['-c', `ps -axo pid=,comm= | awk -v exe=${JSON.stringify(executable)} '$2 == exe { print $1 }'`], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).map(Number);
  const start = `( ${JSON.stringify(executable)} >/dev/null 2>&1 9>&- & )`;
  t.after(() => { for (const pid of running()) process.kill(pid, 'SIGKILL'); });
  return { executable, running, start };
};

const startWithRestarts = async (t, app, restarts) => {
  const keeper = spawn('/bin/sh', ['-c', `n=0; while :; do ${JSON.stringify(app.executable)} >/dev/null 2>&1 & echo started; wait $!; n=$((n + 1)); [ $n -le ${restarts} ] || exit 0; done`], { stdio: ['ignore', 'pipe', 'ignore'] });
  t.after(() => keeper.kill('SIGKILL'));
  await once(keeper.stdout, 'data');
  while (app.running().length === 0) await new Promise((resolve) => setTimeout(resolve, 20));
};

const notices = (paths) => fs.readFileSync(path.join(paths.dir, 'notices'), 'utf8');
const versionOf = (paths) => fs.readFileSync(path.join(paths.installed, 'version'), 'utf8');

test('an app started again right after it quits is asked to quit too, then replaced', { skip: !hasCompiler, timeout: 60_000 }, async (t) => {
  const paths = stand(t);
  const app = fakeApp(t, paths);
  await startWithRestarts(t, app, 1);
  const result = install(paths, { quitSeconds: 5 });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(app.running(), []);
  assert.equal(versionOf(paths), 'new');
  assert.equal(result.stdout.match(/asking OpenChamber to quit/g).length, 2);
});

test('an app started while the new build is copied is asked to quit before the swap', { skip: !hasCompiler, timeout: 60_000 }, (t) => {
  const paths = stand(t);
  const app = fakeApp(t, paths);
  const bin = path.join(paths.dir, 'bin');
  fs.mkdirSync(bin);
  fs.writeFileSync(path.join(bin, 'ditto'), `#!/bin/sh\n/usr/bin/ditto "$@" || exit 1\n${app.start}\nsleep 0.5\n`, { mode: 0o755 });
  const result = install(paths, { quitSeconds: 5 }, { ...process.env, PATH: `${bin}:${process.env.PATH}` });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stdout, /asking OpenChamber to quit/);
  assert.deepEqual(app.running(), []);
  assert.equal(versionOf(paths), 'new');
});

test('an app that is always started again stops the install and says the old build is running', { skip: !hasCompiler, timeout: 60_000 }, async (t) => {
  const paths = stand(t);
  const app = fakeApp(t, paths);
  await startWithRestarts(t, app, 1000);
  const result = install(paths, { quitSeconds: 5 });
  assert.notEqual(result.status, 0);
  assert.equal(versionOf(paths), 'old');
  assert.match(notices(paths), /started OpenChamber again each time.*old build is still the one running/);
  assert.equal(result.stdout.match(/asking OpenChamber to quit/g).length, 5);
});

test('an app that never quits is asked once and stops the install with the old build running', { skip: !hasCompiler, timeout: 60_000 }, async (t) => {
  const paths = stand(t);
  const app = fakeApp(t, paths, 'signal(SIGTERM, SIG_IGN); for (;;) pause();');
  await startWithRestarts(t, app, 0);
  await new Promise((resolve) => setTimeout(resolve, 300));
  const result = install(paths, { quitSeconds: 2 });
  assert.notEqual(result.status, 0);
  assert.equal(versionOf(paths), 'old');
  assert.equal(app.running().length, 1);
  assert.equal(fs.existsSync(`${paths.installed}.new`), false);
  assert.match(notices(paths), /did not quit within 2 seconds.*old build is still the one running/);
  assert.equal(result.stdout.match(/asking OpenChamber to quit/g).length, 1);
});
