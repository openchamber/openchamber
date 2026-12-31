import './profile-guard.mjs';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { createInterface } from 'node:readline';

assert.ok(Object.values(networkInterfaces()).flat().every(link => link.internal));
const root = mkdtempSync('/tmp/opencode/oc-agent-');
const profile = mkdtempSync('/tmp/opencode/oc-profile-');
const home = `${root}/home`, user = `${home}/.config/opencode`, project = `${root}/.opencode`;
const local = `${root}/opencode.jsonc`, original = `${user}/agents/review.md`;
const userJson = `${user}/opencode.jsonc`;
const shadow = `${project}/agent/nested/alias.md`, prompt = `${user}/prompt.txt`;
const text = path => readFileSync(path, 'utf8');
const stamp = path => [statSync(path).ino, text(path)];
const hash = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const token = randomUUID();
async function serve(test, fault = false) {
  const child = spawn(process.argv[2], [], { env: {
    HOME: home, PATH: '', OPENCHAMBER_LOCAL_DIRECTORY: root,
    LD_PRELOAD: fault ? process.argv[3] : undefined,
    OPENCHAMBER_LOCAL_TOKEN: token, OPENCHAMBER_LOCAL_PROFILE: profile,
  } });
  const exit = once(child, 'exit');
  try {
    const line = await createInterface({ input: child.stderr })[Symbol.asyncIterator]().next();
    const origin = /^Listening on (http:\/\/127\.0\.0\.1:\d+)$/.exec(line.value)?.[1];
    assert.ok(origin);
    await test(async (name, method = 'GET', body, status = 200, suffix = method === 'GET' ? '/config' : '', located = true) => {
      const url = `${origin}/api/config/agents/${encodeURIComponent(name)}${suffix}${located ? `?directory=${encodeURIComponent(root)}` : ''}`;
      const headers = { 'content-type': 'application/json' };
      if (status !== 401) headers.authorization = `Bearer ${token}`;
      const res = await fetch(url, { method, headers, body: JSON.stringify(body) });
      assert.equal(res.status, status, `${method} ${name}${suffix} returned ${res.status}`);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      return res.json();
    });
  } finally {
    child.kill('SIGTERM');
    assert.equal((await exit)[0], 0);
  }
}
try {
  mkdirSync(user, { recursive: true });
  mkdirSync(`${project}/agent/nested`, { recursive: true });
  writeFileSync(prompt, 'original');
  writeFileSync(userJson, '{"agents":{"ref":{"system":"{file:./prompt.txt}"}}}');
  writeFileSync(local, `{ // preserve this
    "agents":{"stored":{"description":"before","request":{"future":{"keep":true}},"future":42},
      "sibling":{"hidden":true}},
    "unrelated":{"keep":true},
  }`);
  const parse = () => JSON.parse(text(local).replace('// preserve this', '').replace(/,\s*}/g, '}'));
  let revision, saved;
  await serve(async ask => {
    await ask('review', 'POST', { scope: 'user' }, 401);
    assert.ok(!existsSync(original));
    await ask('review', 'POST', { scope: 'user', system: 'user prompt' }, 200, '', false);
    saved = stamp(original);
    await ask('review', 'POST', { scope: 'project' }, 500);
    assert.ok(!existsSync(`${project}/agents/review.md`));
    writeFileSync(shadow, '---\nname: review\ndescription: project\n---\nold');
    const detail = await ask('review', 'GET', undefined, 200, '');
    assert.equal(detail.sources.projectMd.path, shadow);
    const first = await ask('review');
    assert.equal(first.scope, 'project');
    assert.equal(first.revision, hash(['md', shadow, text(shadow)]));
    const permissions = [{ action: 'shell', resource: 'git *', effect: 'deny' }];
    const update = await ask('review', 'PATCH', { prompt: 'new', permissions, overrideRevision: first.revision });
    const rules = await ask('review', 'GET', undefined, 200, '/permissions');
    revision = hash(['md', shadow, text(shadow)]);
    assert.equal(update.revision, revision);
    assert.equal(rules.revision, revision);
    assert.deepEqual(rules.agent, permissions);
    assert.deepEqual(stamp(original), saved);
    const json = await ask('stored');
    const changed = await ask('stored', 'PATCH', { system: 'new', description: null, permissions, overrideRevision: json.revision });
    const doc = parse();
    assert.ok(text(local).includes('// preserve this'));
    assert.equal(changed.revision, hash(['json', local, doc.agents.stored]));
    const after = await ask('stored');
    assert.equal(after.revision, changed.revision);
    assert.equal(after.config.system, 'new');
    assert.ok(!('description' in after.config) && !('description' in doc.agents.stored));
    assert.equal(doc.agents.stored.future, 42);
    assert.ok(doc.agents.stored.request.future.keep && doc.unrelated.keep && doc.agents.sibling.hidden);
    await ask('build', 'PATCH', { disabled: true });
    const disabled = await ask('build');
    const guard = stamp(disabled.path);
    const remove = { disabled: null, removeIfEmpty: true };
    await ask('build', 'PATCH', { ...remove, overrideRevision: 'stale' }, 409);
    assert.deepEqual(stamp(disabled.path), guard);
    await ask('build', 'PATCH', { ...remove, overrideRevision: disabled.revision });
    assert.equal((await ask('build')).source, 'none');
    const before = stamp(userJson);
    chmodSync(prompt, 0o400);
    await ask('ref', 'PATCH', { prompt: 'denied', description: 'denied' }, 403);
    assert.deepEqual(stamp(userJson), before);
    assert.equal(text(prompt), 'original');
    unlinkSync(prompt);
    symlinkSync(original, prompt);
    await ask('ref', 'PATCH', { prompt: 'denied' }, 403);
    assert.deepEqual(stamp(original), saved);
    assert.deepEqual(stamp(userJson), before);
    unlinkSync(prompt);
    writeFileSync(prompt, 'original');
    await ask('ref', 'PATCH', { prompt: 'updated', description: 'updated' });
    assert.equal(text(prompt), 'updated');
    assert.equal(JSON.parse(text(userJson)).agents.ref.system, '{file:./prompt.txt}');
    assert.equal(JSON.parse(text(userJson)).agents.ref.description, 'updated');
  });
  if (process.argv[3]) await serve(async ask => {
    const configStamp = stamp(userJson);
    const promptStamp = stamp(prompt);
    await ask('ref', 'PATCH', { prompt: 'rollback', description: 'rollback' }, 500);
    assert.deepEqual(stamp(userJson), configStamp);
    assert.notEqual(statSync(prompt).ino, promptStamp[0]);
    assert.equal(text(prompt), promptStamp[1]);
    console.log('AGENT: failed config rename after prompt replacement restored original prompt');
  }, true);
  writeFileSync(`${root}/opencode.json`, '{"plugins":["./untrusted-plugin"]}');
  const files = [original, shadow, local, prompt];
  const frozen = files.map(stamp);
  await serve(async ask => {
    for (const verb of ['POST', 'PATCH', 'DELETE']) {
      const denied = await ask(verb === 'POST' ? 'missing' : 'review', verb, { scope: 'project' }, 403);
      assert.equal(denied.code, 'opencode_trust_required');
    }
    assert.deepEqual(files.map(stamp), frozen);
  });
  unlinkSync(`${root}/opencode.json`);
  await serve(async ask => {
    assert.equal((await ask('review')).revision, revision);
    const stored = parse().agents.stored;
    assert.equal((await ask('stored')).revision, hash(['json', local, stored]));
    assert.ok(stored.future === 42 && stored.request.future.keep && !('description' in stored));
    await ask('review', 'DELETE', { scope: 'project' });
    assert.ok(!existsSync(shadow));
    assert.equal((await ask('review')).config.system, 'user prompt');
    assert.deepEqual(stamp(original), saved);
  });
  console.log('AGENT: six routes, Markdown shadow, JSONC extensions, revision reload, trust and prompt-file refusals, user fallback');
} finally {
  for (const path of [root, profile]) rmSync(path, { recursive: true, force: true });
}
