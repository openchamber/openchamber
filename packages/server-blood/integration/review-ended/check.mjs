import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { setTimeout as delay } from 'node:timers/promises';

process.umask(0o077);
const directory = '/tmp/opencode/project';
const profile = '/tmp/opencode/oc-profile-review';
const password = randomUUID();
for (const path of [profile, directory, 'dist']) mkdirSync(path);
execFileSync('git', ['init', '-q', directory]);
writeFileSync('dist/index.html', '<title>Review</title>');
writeFileSync('opencode', '#!/bin/sh\nexec node /test/core.mjs\n', { mode: 0o700 });
function settings(mode) {
  writeFileSync(`${profile}/settings.json`, JSON.stringify({
    nativeNotificationsEnabled: mode !== 'native', notificationMode: mode === 'focused' ? 'hidden-only' : 'always',
    notifyOnCompletion: mode !== 'off', locale: ['disputed', 'failed'].includes(mode) ? 'uk' : 'en',
  }));
}
settings('on');
const server = spawn('/native/server', [], { env: {
  ...process.env, OPENCHAMBER_LOCAL_DIRECTORY: directory, OPENCHAMBER_LOCAL_PROFILE: profile,
  OPENCHAMBER_LOCAL_TOKEN: randomUUID(), OPENCHAMBER_LOCAL_UI_PASSWORD: password,
  OPENCHAMBER_LOCAL_DIST: '/tmp/opencode/dist', OPENCHAMBER_LOCAL_OPENCODE_BINARY: '/tmp/opencode/opencode',
} });
const exit = once(server, 'exit');
const lines = createInterface({ input: server.stderr });
lines.on('line', line => console.error(line));
try {
  let base;
  for await (const line of lines) {
    base = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1];
    if (base) break;
  }
  assert.ok(base);
  const headers = { origin: base, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' };
  const call = async (path, body) => {
    const response = await fetch(base + path, { headers, method: body ? 'POST' : 'GET', body: JSON.stringify(body), signal: AbortSignal.timeout(55000) });
    if (!response.ok) assert.fail(`${path}: ${response.status} ${await response.text()}`);
    return response;
  };
  headers.cookie = (await call('/auth/session', { password })).headers.get('set-cookie').split(';')[0];
  const stream = await call('/api/notifications/stream');
  const frames = createInterface({ input: Readable.fromWeb(stream.body) });
  const received = [];
  let ready = false;
  frames.on('line', line => {
    if (!line.startsWith('data:')) return;
    const frame = JSON.parse(line.slice(5));
    if (frame.type === 'openchamber:notification-stream-ready') ready = true;
    if (frame.type === 'openchamber:notification') received.push(frame.properties);
  });
  async function until(check) {
    for (let i = 0; i < 100; i++) {
      if (await check()) return;
      await delay(100);
    }
    assert.fail(`Timeout: ${check}, notifications: ${JSON.stringify(received)}`);
  }
  await until(() => ready);
  for (const mode of ['on', 'off', 'native', 'focused', 'disputed', 'failed']) {
    settings(mode);
    if (mode === 'focused') {
      await call('/api/push/visibility', { clientId: 'fixture', visible: true });
      assert.equal((await (await call('/api/push/visibility')).json()).visible, true);
    }
    const originalSessionID = `ses_source_${mode}`;
    const start = await call('/api/auto-review/runs', { directory, originalSessionID, reviewSessionID: `ses_review_${mode}`,
      prompts: { reviewStart: 'Check', reviewRules: 'Rules', feedbackToImplementer: 'Fix', responseToReviewer: 'Read' } });
    assert.equal((await start.json()).run.status, 'running');
    const status = ['disputed', 'failed'].includes(mode) ? mode : 'clean';
    await until(async () => (await (await call('/api/auto-review')).json()).runs
      .some(run => run.originalSessionID === originalSessionID && run.status === status));
    await delay(1800);
    const steps = ['on', 'off'].includes(mode) ? ['finding', 'fix', 'verify'] : ['verify'];
    assert.deepEqual(readFileSync(`/tmp/home/${mode}-steps`, 'utf8').trim().split('\n'),
      steps.map(step => `${step}:ses_${step === 'fix' ? 'source' : 'review'}_${mode}`));
    for (const step of steps) {
      for (const ms of [100, 200, 1250]) assert.ok(Number(readFileSync(`/tmp/home/evt_${mode}_${step}-${ms}`)) > 0);
    }
    console.log(mode, status, steps.length * 3, 'events, cumulative notices:', received.map(frame => frame.tag));
    if (status !== 'clean') {
      assert.equal(received.length, mode === 'disputed' ? 3 : 4);
      const notice = received.at(-1);
      assert.equal(notice.tag, `review-${originalSessionID}`);
      assert.deepEqual([notice.title, notice.body], mode === 'disputed'
        ? ['Ревʼю чекає твого рішення', 'Щодо деяких зауважень досі суперечка']
        : ['Ревʼю не вдалося', "The reviewer's turn failed: Fixture failure"]);
      continue;
    }
    assert.deepEqual(received.map(frame => frame.tag), ['ready-ses_parallel', 'review-ses_source_on']);
    const { kind, title, body, sessionId, tag, requireHidden, directory: project } = received[1];
    assert.deepEqual({ kind, title, body, sessionId, tag, requireHidden, project }, {
      kind: 'review', title: 'Review finished', body: 'No findings left', sessionId: 'ses_source_on',
      tag: 'review-ses_source_on', requireHidden: false, project: directory,
    });
  }
  settings('on');
  process.kill(Number(readFileSync('/tmp/home/core-pid')), 'SIGUSR2');
  await until(() => received.length > 4);
  await delay(1500);
  assert.deepEqual(received.map(frame => frame.tag), ['ready-ses_parallel', 'review-ses_source_on',
    'review-ses_source_disputed', 'review-ses_source_failed', 'ready-ses_independent']);
  console.log('Stream still live after re-enabling:', received.at(-1).tag);
} finally {
  server.kill();
  await exit;
}
