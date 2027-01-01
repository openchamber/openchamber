import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';

assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
const stage = process.argv[2];
const directory = `${process.env.OC_TEST_ROOT}/project`;
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const token = randomBytes(32).toString('hex');
const warming = `${profile}/session-warming.json`;
const settings = `${profile}/settings.json`;
const seed = { projects: [{ id: 'first', path: directory, label: 'Allowed' }], packSeed: { value: 'preserve' } };
const env = { ...process.env, OPENCHAMBER_LOCAL_DIRECTORY: directory, OPENCHAMBER_LOCAL_PROFILE: profile,
  OPENCHAMBER_LOCAL_TOKEN: token };

async function exercise(slot, previous, next) {
  const root = `${stage}/${slot}`;
  const command = (...args) => {
    const raw = execFileSync(`${root}/bin/openchamber`, [...args, '--json'], {
      cwd: directory, env: { ...env, OPENCHAMBER_LOCAL_DIST: `${root}/dist` }, encoding: 'utf8', timeout: 30000,
    });
    assert.ok(!raw.includes(token));
    return JSON.parse(raw);
  };
  const { port, pid } = command('start', '--port', '31000');
  const url = `http://127.0.0.1:${port}`;
  const request = (route, options) => fetch(url + route, { redirect: 'error', signal: AbortSignal.timeout(5000), ...options });
  async function duration(expected, minutes) {
    const response = await request(`/api/session-warming${minutes ? '/duration' : ''}`, {
      method: minutes ? 'PUT' : 'GET',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: minutes ? JSON.stringify({ scope: 'session', minutes }) : undefined,
    });
    const body = await response.json();
    if (minutes === 45) {
      assert.equal(response.status, 400);
      assert.deepEqual(body, { error: "scope must be 'all' or 'session' and minutes one of 30, 60, 120, 180" });
      return;
    }
    assert.equal(response.status, 200);
    assert.ok(Number.isSafeInteger(body.revision));
    assert.deepEqual(body, { revision: body.revision, enabled: false, minutes: expected, sessions: [] });
  }
  try {
    assert.ok(Number.isInteger(port) && port > 0 && pid > 1);
    assert.equal(command('status').instances[0].pid, pid);
    assert.match((await (await request('/health')).json()).runtime, /^(desktop|web)$/);
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/api/session-warming')).status, 401);
    assert.equal(command('projects', '--port', String(port)).projects[0].path, directory);
    if (previous) await duration(previous);
    if (next) await duration(next, next);
    await duration(null, 45);
    await duration(next ?? previous);
  } finally {
    const stopped = command('stop', '--port', String(port));
    assert.equal(stopped.stoppedCount, 1);
    assert.equal(stopped.results[0].pid, pid);
    assert.deepEqual(command('status').instances, []);
    await assert.rejects(request('/health'));
  }
  assert.deepEqual(JSON.parse(readFileSync(settings)).packSeed, seed.packSeed);
  console.log(slot, 'status, UI, authorization, projects, warming, stop:', next ?? previous);
}

try {
  mkdirSync(directory);
  writeFileSync(settings, JSON.stringify(seed));
  await exercise('previous', undefined, 120);
  await exercise('candidate', 120, 180);
  const saved = readFileSync(warming);
  const result = spawnSync(`${stage}/incomplete/bin/openchamber-server`, [], { cwd: directory, env, timeout: 10000 });
  assert.ifError(result.error);
  assert.ok(result.status > 0);
  assert.match(result.stderr.toString(), /lib\/.*: No such file/);
  assert.deepEqual(readFileSync(warming), saved);
  await exercise('previous', 180);
  console.log('10 warming responses across upgrade and rollback; missing libraries refused');
} finally {
  rmSync(profile, { recursive: true, force: true });
}
