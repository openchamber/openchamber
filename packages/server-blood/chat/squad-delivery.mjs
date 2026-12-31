// Run with isolated.sh node chat/squad-delivery.mjs SERVER LIB [park|peer|passes].
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { cleanup, launch, profile, readReply, root, sibling, toolReply } from './fixtures.mjs';

const [, , binary, lib, selected] = process.argv;
// The desktop host owns schedule.lock and drives the real squad scheduler.
const token = `oc_client_desktop_${randomUUID()}`;
const commands = new Map();
const calls = [];
let worker;
let failure;
let base;
const provider = createServer(async (req, res) => {
  try {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const request = JSON.parse(raw);
    const last = request.messages.at(-1);
    const prompt = JSON.stringify(last.content);
    let step;
    if (request.tools?.length && !request.messages[0]?.content.startsWith('You name conversations')) {
      const command = [...commands.values()].find(c => raw.includes(c.id));
      if (process.env.CHAT_RECORD) console.log(last.role, command ? 'lead' : prompt.slice(0, 170), prompt.slice(-100));
      const reply = last.role === 'tool' && readReply(last);
      if (command) {
        if (reply) command.reply = reply;
        else if (prompt.includes(command.id)) step = command.step;
      } else {
        if (reply) {
          calls.push(reply);
          if (reply.action === 'report.send') assert.ok(reply.ok, last.content);
        }
        step = await worker({ raw, prompt, reply });
      }
    }
    toolReply(res, request, step, 'Finished turn');
  } catch (error) {
    failure ??= error;
    res.writeHead(500).end();
  }
});

const start = async () => {
  base = await launch(binary, [], {
    LD_LIBRARY_PATH: lib, OPENCHAMBER_LOCAL_DIRECTORY: root, OPENCHAMBER_LOCAL_PROFILE: profile,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_OPENCODE_BINARY: process.env.OCPROCESS_TEST_BINARY,
  });
};
async function session(path, body) {
  const res = await fetch(`${base}/api/session${path}`, {
    method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  assert.ok(res.ok, `${path} ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text).data;
}
async function until(label, check) {
  const deadline = Date.now() + 45000;
  while (Date.now() < deadline) {
    if (failure) throw failure;
    if (await check()) return;
    await delay(150);
  }
  assert.fail(`Timeout: ${label}, calls: ${calls.map(c => c.action)}, tasks: ${JSON.stringify(pools().flatMap(p =>
    p.tasks.map(t => [t.key, t.state, t.reason, t.question])))}`);
}
const lead = async title => (await session('', {
  title, location: { directory: root }, model: { id: 'local', providerID: 'fixture' },
  metadata: { openchamber: { lead: { at: Date.now() } } },
})).id;
async function action(owner, name, parameters, ok = true) {
  const c = { id: randomUUID(), step: [`squad.${name}`, parameters] };
  const idle = async () => !(await session('/active'))[owner];
  await until('lead idle', idle);
  commands.set(c.id, c);
  await session(`/${owner}/prompt`, { text: c.id });
  await until(name, () => c.reply && idle());
  commands.delete(c.id);
  assert.equal(c.reply.ok, ok, JSON.stringify(c.reply).slice(0, 600));
  return c.reply.data;
}
const create = async (owner, squad) => (await action(owner, 'create', {
  squad: { approvedModels: ['fixture/local'], limit: 1, ...squad },
})).squadId;
const report = data => ['report.send', data];
const done = summary => report({ state: 'done', outcome: 'pass', summary, evidence: [summary] });
const database = `${profile}/openchamber.sqlite`;
function pools() {
  const db = new DatabaseSync(database, { readOnly: true, timeout: 5000 });
  try { return db.prepare('select body from pools').all().map(row => JSON.parse(row.body)); }
  finally { db.close(); }
}
const pool = id => pools().find(p => p.poolId === id.replace(/^squad_/, 'pool_'));
const managed = outcome => ({ outcome, authority: 'Select materials' });
const conclude = summary => report({ state: 'done', summary, result: { conclusion: 'met' }, evidence: [summary] });
const send = (squadId, text) => ['squad.message', { squadId, squad: { text } }];
const manager = p => p.tasks.find(t => t.key === 'coordinator');
const notes = async (id, marker) => (await session(`/${id}/message`)).filter(row =>
  row.type === 'synthetic' && row.text.includes(marker));

async function parking(owner) {
  const runs = [];
  worker = ({ raw, prompt, reply }) => {
    if (reply) return;
    const key = [...raw.matchAll(/Task (mail|review|build):/g)].at(-1)?.[1];
    if (!key) return;
    runs.push(key);
    if (key === 'build') return done('release-731');
    if (runs.filter(k => k === key).length > 1) {
      assert.ok(prompt.includes(key === 'mail' ? 'read-218' : 'release-731'), prompt.slice(-500));
      return done(`Finished ${key}`);
    }
    return report({ state: 'waiting', summary: `Waiting for ${key}`, ...key === 'review' && { waitingOn: ['build'] } });
  };
  const squadId = await create(owner, { goal: 'Deliver a sample', tasks: ['mail', 'review', 'build'].map(key =>
    ({ key, outcome: `Complete ${key}`, authority: 'Select sample' })) });
  await until('peer result', () => pool(squadId).tasks.find(t => t.key === 'review').state === 'done');
  assert.deepEqual(runs, ['mail', 'review', 'build', 'review']);
  await action(owner, 'message', { squadId, squad: { to: { task: 'mail' }, text: 'read-218' } });
  await until('message wake', () => pool(squadId).state === 'done');
  assert.deepEqual(runs, ['mail', 'review', 'build', 'review', 'mail']);
  assert.ok(pool(squadId).tasks.every(t => t.attempts === 1));
  console.log('PASS limit 1:', runs.join(' → '));
}

async function peers(owner) {
  const foreign = await lead('Independent owner');
  let recipient;
  let outsider;
  let sent = 0;
  let deliveries = 0;
  let arrived = false;
  let memberDenied = false;
  const gate = Promise.withResolvers();
  worker = async ({ raw, prompt, reply }) => {
    if (raw.includes('Task observer:')) {
      if (!reply) {
        assert.ok(prompt.includes('paint-NEW') && !prompt.includes('paint-OLD'));
        return send(recipient, 'member-denied');
      }
      if (reply.action === 'squad.message') {
        assert.equal(reply.ok, false);
        return ['squad.knowledge', { squad: { team: true, key: 'paint', knowledge: ['unauthorized'] } }];
      }
      if (reply.action === 'squad.knowledge') {
        assert.equal(reply.ok, false);
        memberDenied = true;
        return done('Member checked');
      }
      return;
    }
    if (!raw.includes('You coordinate this squad')) return;
    if (reply?.action === 'report.send') return;
    if (raw.includes('Outcome: Receive sample')) {
      if (!prompt.includes('parcel-925')) {
        arrived = true;
        await gate.promise;
        return report({ state: 'needs-decision', summary: 'Waiting', question: 'Which sample?' });
      }
      assert.equal(++deliveries, 1);
      assert.equal(prompt.split('parcel-925').length, 2);
      assert.ok(prompt.includes('paint-NEW') && !prompt.includes('paint-OLD'), prompt.slice(-900));
      return conclude('Accepted sample-925');
    }
    if (raw.includes('Outcome: Foreign sample')) {
      assert.ok(!raw.includes('paint-NEW') && !raw.includes('parcel-925'));
      return conclude('Other work complete');
    }
    if (!raw.includes('Outcome: Send sample')) return;
    if (!reply) return ['squad.knowledge', { squad: { team: true, key: 'paint', knowledge: ['paint-OLD'] } }];
    if (reply.action === 'squad.knowledge') assert.ok(reply.ok, JSON.stringify(reply));
    if (reply?.action === 'squad.message') {
      assert.equal(reply.ok, sent > 1, JSON.stringify(reply));
      if (sent === 3) return report({ state: 'done', summary: 'Sent sample', evidence: ['Receipt'],
        result: { conclusion: 'met' }, knowledge: [{ team: true, key: 'paint', text: 'paint-NEW' }] });
    }
    return ++sent === 1 ? send(outsider, 'denied-marker') : send(recipient, 'parcel-925');
  };
  recipient = await create(owner, managed('Receive sample'));
  await until('first recipient turn', () => arrived);
  await action(owner, 'pause', { squadId: recipient });
  gate.resolve();
  await until('paused coordinator', () => manager(pool(recipient)).state === 'blocked');
  await action(owner, 'answer', { squadId: recipient, squad: { answer: 'Use the next sample' } });
  outsider = await create(foreign, managed('Foreign sample'));
  await action(foreign, 'messages', { squadId: recipient }, false);
  const sender = await create(owner, managed('Send sample'));
  await until('sender complete', () => pool(sender).state === 'done');
  const member = await create(owner, { goal: 'Check the sample', tasks: [
    { key: 'observer', outcome: 'Check published paint', authority: 'Identify sample' },
  ] });
  const isolated = await create(foreign, managed('Foreign sample after publication'));
  await until('boundary checks', () => pool(member).state === 'done' && pool(isolated).state === 'done');
  assert.ok(memberDenied);
  assert.equal(sent, 3);
  assert.equal(deliveries, 0);
  assert.deepEqual(pool(recipient).messages.map(m => m.pending), [['coordinator']]);
  assert.equal(pool(outsider).messages.length, 0);
  await cleanup.pop()();
  // Pre-mailbox records had no messages array. A missing field must not break another squad's queue.
  const db = new DatabaseSync(database);
  try {
    assert.equal(db.prepare("update pools set body=json_remove(body,'$.messages') where id=?")
      .run(outsider.replace(/^squad_/, 'pool_')).changes, 1);
  } finally { db.close(); }
  await start();
  await action(foreign, 'status', { squadId: outsider });
  await action(owner, 'resume', { squadId: recipient });
  await until('recipient complete', () => pool(recipient).state === 'done');
  await until('lead wake', async () => (await notes(owner, 'Accepted sample-925')).length > 0);
  await cleanup.pop()();
  await start();
  const page = await action(owner, 'messages', { squadId: recipient });
  assert.deepEqual(page.messages.map(m => [m.text, m.peer.squadId, m.peer.incoming]), [['parcel-925', sender, true]]);
  assert.deepEqual(pool(recipient).messages[0].pending, []);
  assert.equal(deliveries, 1);
  assert.equal((await notes(owner, 'Accepted sample-925')).length, 1);
  assert.equal((await notes(foreign, 'Accepted sample-925')).length, 0);
  console.log('PASS peer retry, replaced team fact, foreign denial, legacy record, one delivery and wake across two restarts');
}

async function passes(owner) {
  let squadId;
  let planned = false;
  const changed = Promise.withResolvers();
  const counts = [];
  worker = async ({ raw, reply, prompt }) => {
    if (reply) return;
    if (raw.includes('Task ink:')) {
      const second = prompt.includes('change-189');
      return report({ state: 'waiting', summary: second ? 'Need paper-904' : 'Need ink-189' });
    }
    if (!raw.includes('Outcome: Compare materials')) return;
    if (!planned) {
      planned = true;
      return report({ state: 'done', summary: 'Plan', tasks: [{ key: 'ink', brief: 'Check the ink' }] });
    }
    const current = pool(squadId).requests[0];
    if (current.passPending) {
      counts.push(current.emptyPasses ?? 0);
      if (counts.length === 4) {
        await changed.promise;
      }
    }
    return report({ state: 'waiting', summary: 'Awaiting the ink check' });
  };
  squadId = await create(owner, managed('Compare materials'));
  await until('fourth pass', () => counts.length === 4);
  await action(owner, 'message', { squadId, squad: { to: { task: 'ink' }, text: 'change-189' } });
  await until('changed demand', () => pool(squadId).tasks.find(t => t.key === 'ink').attempt.updates.at(-1).summary === 'Need paper-904');
  changed.resolve();
  await until('six identical passes', () => manager(pool(squadId)).state === 'blocked');
  assert.deepEqual(counts, [0, 1, 2, 3, 0, 1, 2, 3, 4, 5]);
  assert.match(manager(pool(squadId)).question, /six times.*Need paper-904/s);
  await until('question', async () => (await notes(owner, 'Need paper-904')).length > 0);
  assert.equal((await notes(owner, 'Need paper-904')).length, 1);
  console.log('PASS changed demand during pass 4, six unchanged passes:', counts);
}

try {
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  const project = { id: `path_${Buffer.from(root).toString('base64url')}`, path: root, label: 'Test',
    defaultModel: 'fixture/local', addedAt: Date.now() };
  await writeFile(`${profile}/settings.json`, JSON.stringify({
    agentControlToolEnabled: true, projects: [project], activeProjectId: project.id, lastDirectory: root,
  }));
  await writeFile(`${root}/opencode.json`, JSON.stringify({ model: 'fixture/local', providers: { fixture: {
    name: 'Fixture', package: 'aisdk:@ai-sdk/openai-compatible',
    settings: { baseURL: `http://127.0.0.1:${provider.address().port}/v1`, apiKey: 'fixture' },
    models: { local: { modelID: 'local', name: 'Local' } },
  } } }));
  await start();
  const owner = await lead('Delivery owner');
  if (!selected || selected === 'park') await parking(owner);
  if (!selected || selected === 'peer') await peers(owner);
  if (!selected || selected === 'passes') await passes(owner);
  if (failure) throw failure;
} finally {
  for (const stop of cleanup.reverse()) await stop();
  provider.closeAllConnections();
  provider.close();
  for (const path of [profile, root, sibling]) await rm(path, { recursive: true, force: true });
}
