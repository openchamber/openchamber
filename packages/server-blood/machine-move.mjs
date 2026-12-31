import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

export async function checkMove(local, remote, id, recovery, reopenRemote) {
  const call = async (peer, path, body) => {
    const headers = { authorization: `Bearer ${peer.token}`, 'content-type': 'application/json' };
    if (path.startsWith('/api/session')) headers['x-opencode-directory'] = encodeURIComponent(peer.root);
    const response = await fetch(peer.origin + path, { method: body ? 'POST' : 'GET', headers,
      body: JSON.stringify(body), signal: AbortSignal.timeout(45000) });
    if (response.status === 204 && path.endsWith('/prompt')) return;
    const result = await response.json();
    assert.ok(response.ok, `${path}: ${response.status} ${result.code ?? result.error ?? ''}`);
    return result.data ?? result;
  };
  const journal = peer => JSON.parse(readFileSync(`${peer.profile}/machine-work/session-moves.json`));
  const observe = (peer, ready, action) => {
    const dir = `${peer.profile}/machine-work`;
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const watcher = watch(dir, (_, name) => {
      if (name === 'session-moves.json' && ready(journal(peer))) {
        watcher.close();
        action();
      }
    });
    return watcher;
  };
  const history = (peer, session) => call(peer, `/api/session/${session}/message?limit=100&order=asc`);
  const prompt = async (peer, session, text, files) => {
    await call(peer, `/api/session/${session}/prompt`, { text, files });
    for (let i = 0; i < 300; i++) {
      const rows = await history(peer, session);
      if (rows.at(-1)?.type === 'idle' && !(session in await call(peer, '/api/session/active'))) {
        assert.equal(rows.at(-1).outcome, 'succeeded', JSON.stringify(rows.slice(-2)).slice(-600));
        assert.ok(JSON.stringify(rows).includes(text));
        return rows;
      }
      await delay(100);
    }
    assert.fail('turn did not finish');
  };
  const source = await call(local, '/api/session', { location: { directory: local.root }, model: { providerID: 'fixture', id: 'local' } });
  const data = Buffer.from('текст\n'.repeat(24000)).toString('base64');
  const file = { name: 'note.txt', uri: `data:text/plain;base64,${data}` };
  const before = await prompt(local, source.id, 'Before moving', [file]);
  assert.ok(JSON.stringify(before).includes(data));
  const route = `/api/openchamber/nodes/${id}/sessions/${source.id}/move?source=local`;
  const move = () => call(local, route, { projectDirectory: remote.root, push: false });
  assert.equal((await call(local, route)).checkouts[0].directory, remote.root);
  const importing = j => Object.values(j.participants).some(p => p.phase === 'importing');
  const changed = `${local.root}/parallel`;
  const change = observe(remote, importing, () => writeFileSync(changed, 'keep'));
  try {
    await assert.rejects(move(), /409 move_proof_invalid/);
    assert.equal(readFileSync(changed, 'utf8'), 'keep');
    assert.deepEqual(await history(local, source.id), before);
    assert.equal((await call(remote, '/api/session')).length, 0);
    rmSync(changed);
  } finally { change.close(); }
  console.log('Move: concurrent checkout edit retained, staged import rolled back');
  const first = observe(remote, importing, recovery.pauseLocal);
  const pending = move().then(() => null, error => error);
  try {
    for (let i = 0; i < 500 && !Object.values(journal(remote).participants).some(p => p.phase === 'prepared'); i++) await delay(10);
    assert.ok(Object.values(journal(remote).participants).some(p => p.phase === 'prepared'));
    assert.equal(Object.values(journal(local).jobs)[0].phase, 'staging');
    await recovery.restartLocal(true);
  } finally { first.close(); recovery.resumeLocal(); }
  assert.ok((await pending) instanceof TypeError);
  await reopenRemote(remote.root);
  assert.deepEqual(await history(local, source.id), before);
  const orphan = Object.values(journal(remote).participants).find(p => p.phase === 'prepared').sessionId;
  const blocked = (peer, session, code) => assert.rejects(call(peer, `/api/session/${session}/model`,
    { model: { providerID: 'fixture', id: 'local' } }), new RegExp(`409 ${code}`));
  await blocked(local, source.id, 'session_moving');
  await blocked(remote, orphan, 'session_moving');
  console.log('Move: coordinator killed during import, both restarted, both copies fenced');
  const second = observe(local, j => Object.values(j.jobs).some(job => job.phase === 'commit'), recovery.pauseLocal);
  const decision = move().then(() => null, error => error);
  let job;
  try {
    for (let i = 0; i < 1000; i++) {
      [job] = Object.values(journal(local).jobs);
      if (job?.phase === 'commit') break;
      await delay(10);
    }
    assert.ok(job?.durable);
    await recovery.restartLocal(true);
  } finally { second.close(); recovery.resumeLocal(); }
  assert.ok((await decision) instanceof TypeError);
  await reopenRemote(remote.root);
  const result = await move();
  assert.equal(result.sessionId, job.copyId);
  assert.notEqual(result.sessionId, orphan);
  assert.equal(result.pushed, false);
  assert.deepEqual(await move(), result);
  await blocked(local, source.id, 'session_moved');
  assert.equal((await call(local, '/api/session')).length, 0);
  assert.equal((await call(remote, '/api/session')).length, 1);
  const content = rows => rows.filter(r => ['user', 'assistant'].includes(r.type)).map(({ type, text, files }) => ({
    type, text, files: files?.map(({ data, ...rest }) => ({ ...rest, hash: createHash('sha256').update(data).digest('hex') })),
  }));
  assert.ok(JSON.stringify(before).includes('Answer from fixture'));
  assert.deepEqual(content(await history(remote, result.sessionId)), content(before));
  console.log('Move: coordinator killed at durable decision, one copy after retry');
  const extra = { name: 'large.txt', uri: `data:text/plain;base64,${Buffer.from('history\n'.repeat(88000)).toString('base64')}` };
  await prompt(remote, result.sessionId, 'On the other machine', [extra]);
  const middle = await prompt(remote, result.sessionId, 'Still there', [extra]);
  assert.ok(JSON.stringify(middle).length > 2 * 1024 * 1024);
  const back = `/api/openchamber/nodes/local/sessions/${result.sessionId}/move?source=${id}`;
  assert.equal((await call(local, back)).checkouts[0].directory, local.root);
  const bringBack = () => call(local, back, { projectDirectory: local.root, push: false });
  const importer = observe(local, importing, recovery.pauseLocal);
  const interrupted = bringBack().then(() => null, error => error);
  try {
    for (let i = 0; i < 1500 && !importing(journal(local)); i++) await delay(10);
    assert.ok(importing(journal(local)));
    await recovery.restartLocal(true);
  } finally { importer.close(); recovery.resumeLocal(); }
  assert.ok((await interrupted) instanceof TypeError);
  await blocked(remote, result.sessionId, 'session_moving');
  assert.deepEqual(await history(remote, result.sessionId), middle);
  console.log('Move: destination killed during reverse import, original history intact');
  const returned = await bringBack();
  assert.equal(returned.nodeId, null);
  assert.equal(returned.key, local.root);
  await recovery.restartLocal();
  await reopenRemote(remote.root);
  assert.equal(returned.pushed, false);
  assert.deepEqual(await bringBack(), returned);
  const redirect = `/api/openchamber/nodes/session-moves/${result.sessionId}`;
  assert.equal((await call(local, redirect)).redirect.key, local.root);
  assert.equal((await call(remote, redirect)).redirect.key, null);
  await blocked(remote, result.sessionId, 'session_moved');
  assert.equal((await call(remote, '/api/session')).length, 0);
  assert.equal((await call(local, '/api/session')).length, 1);
  assert.deepEqual(content(await history(local, returned.sessionId)), content(middle));
  const final = await prompt(local, returned.sessionId, 'Back here');
  assert.equal(content(final).length, 8);
  assert.deepEqual(content(final).slice(0, 6), content(middle));
  assert.equal(JSON.stringify(final).split('Answer from fixture').length - 1, 4);
  for (const peer of [local, remote]) assert.equal(Object.keys(journal(peer).jobs).length, 0);
  console.log(`Move: ${JSON.stringify(final).length} characters, attachments intact, 4 turns, no pending jobs`);
}
