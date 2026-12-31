import assert from 'node:assert/strict';
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:https';

const hash = data => createHash('sha256').update(data).digest('base64url');

export async function pinRelay(cert, cleanup) {
  const links = new Map();
  const relay = createServer({ cert: await readFile(`${cert}/cert`), key: await readFile(`${cert}/key`) }, async (req, res) => {
    const body = Buffer.concat(await Array.fromAsync(req));
    const [, route, id, action] = req.url.split('/');
    const link = links.get(id);
    const reply = (code, data) => res.writeHead(code, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    assert.equal(route, 'p');
    if (action === 'status' && req.method === 'GET') {
      return reply(200, { status: link.closed ? 'cancelled' : link.answer ? 'answered' : 'open', kind: link.kind, wantsAnswer: link.wantsAnswer, expiresAt: link.expiresAt });
    }
    assert.equal(req.method, 'POST');
    assert.equal(req.headers.cookie, undefined);
    if (action === 'open' || action === 'answer') {
      if (link.closed) return reply(410, { status: 'cancelled' });
      if (hash(Buffer.from(JSON.parse(body).auth, 'base64url')) !== link.authHash) {
        return reply(403, { status: 'open', error: 'wrong-pin', attemptsLeft: 4 });
      }
      if (action === 'answer') {
        if (!link.wantsAnswer || link.answer) return reply(409, { status: 'answered' });
        const { answer } = JSON.parse(body);
        const sealed = Buffer.from(answer, 'base64url');
        assert.ok(sealed.length > 29 && sealed[0] === 1 && !sealed.includes('Private reply'));
        link.answer = answer;
        link.answeredAt = Date.now();
        return reply(200, { status: 'answered', answeredAt: link.answeredAt });
      }
      return res.end(link.blob);
    }
    const pk = Buffer.from(req.headers['x-openchamber-pk'], 'base64url');
    const meta = req.headers['x-openchamber-share'] ?? '';
    const signed = [req.headers['x-openchamber-ts'], 'share', hash(pk), 'POST', req.url, hash(body), meta].join('.');
    assert.ok(verify('sha256', Buffer.from(signed), {
      key: createPublicKey({ format: 'jwk', key: JSON.parse(pk) }), dsaEncoding: 'ieee-p1363',
    }, Buffer.from(req.headers['x-openchamber-sig'], 'base64url')));
    if (req.url === '/p/states') {
      return reply(200, { states: JSON.parse(body).ids.map(id => {
        const item = links.get(id);
        assert.equal(item.owner, hash(pk));
        return { id, status: item.closed ? 'cancelled' : item.answer ? 'answered' : 'open',
          answer: item.answer, answeredAt: item.answeredAt };
      }) });
    }
    if (action === 'close') {
      assert.equal(link.owner, hash(pk));
      link.closed = true;
      return reply(200, { id, status: 'cancelled', closed: true });
    }
    assert.equal(req.url, '/p');
    const info = JSON.parse(Buffer.from(meta, 'base64url'));
    assert.deepEqual(Object.keys(info).sort(), ['authHash', 'expiresAt', 'kind', 'wantsAnswer']);
    assert.equal(typeof info.wantsAnswer, 'boolean');
    assert.equal(info.kind, info.wantsAnswer ? 'questionnaire' : 'page');
    assert.equal(body[0], 1);
    assert.ok(!body.includes('Private fixture'));
    const name = randomBytes(16).toString('base64url');
    links.set(name, { ...info, owner: hash(pk), blob: body });
    reply(200, { id: name, url: `${base}/p/${name}` });
  });
  relay.listen(0, '127.0.0.1');
  await once(relay, 'listening');
  cleanup.push(() => relay.close());
  const base = `https://127.0.0.1:${relay.address().port}`;
  const env = { OPENCHAMBER_RELAY_URL: base.replace('https:', 'wss:') + '/ws' };
  async function reader(launch) {
    const profile = await mkdtemp('/tmp/opencode/oc-profile-pin-reader-');
    cleanup.push(() => rm(profile, { recursive: true, force: true }));
    const home = `${profile}/home`;
    await mkdir(home);
    await writeFile(`${profile}/settings.json`, '{}');
    const token = randomUUID();
    const api = await launch(process.argv[2], ['--port', '0'], {
      ...env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home, XDG_DATA_HOME: home,
      OPENCHAMBER_LOCAL_DIRECTORY: await mkdtemp('/tmp/opencode/oc-pin-root-').then(path => {
        cleanup.push(() => rm(path, { recursive: true, force: true }));
        return path;
      }),
      OPENCHAMBER_LOCAL_PROFILE: profile, OPENCHAMBER_LOCAL_TOKEN: token,
    });
    assert.equal((await fetch(`${api}/api/openchamber/received-pages/config`)).status, 401);
    return async (path, body, status = 200) => {
      const res = await fetch(`${api}/api/openchamber/received-pages${path}`, {
        method: body ? 'POST' : 'GET', body: JSON.stringify(body),
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      });
      assert.equal(res.status, status, path);
      return res.json();
    };
  }
  async function check(launch, request, session, render) {
    assert.equal(render.results.length, 1);
    assert.ok(JSON.parse(render.results[0]).data?.shared);
    const path = `/api/openchamber/sessions/${session}/share-pages/${render.steps[0]}`;
    const group = await request(path, 200);
    assert.equal(group.sessionId, session);
    assert.equal(group.callId, render.steps[0]);
    const ready = group.documentState === 'ready' ? group : await request(`${path}/document`, 200, {
      html: '<p>Private fixture</p>' + ' '.repeat(40000), title: 'Private page',
    });
    const [recipient] = ready.recipients;
    assert.equal(recipient.status, 'open');
    assert.ok(/^\d{6}$/.test(recipient.pin) && recipient.link.startsWith(base + '/p/'));
    assert.ok(!render.results[0].includes(recipient.pin) && !render.results[0].includes(recipient.link));
    assert.equal(links.size, 1);
    const client = await reader(launch);
    assert.ok((await client('/config')).bases.includes(base));
    await client('', { url: recipient.link.replace(base, 'https://other.invalid') }, 400);
    const url = recipient.link;
    const item = '/' + (await client('', { url })).receivedId;
    assert.equal((await client(`${item}/status`, {})).kind, 'page');
    await client(`${item}/open`, {}, 400);
    const wrong = recipient.pin === '000000' ? '000001' : '000000';
    assert.equal((await client(`${item}/open`, { pin: wrong })).pinRejected, true);
    await client(`${item}/document`, undefined, 404);
    assert.equal((await client(`${item}/open`, { pin: recipient.pin })).opened, true);
    const preview = await request(`${path}/preview`, 200);
    assert.ok(preview.html.length > 32768);
    assert.ok((await client(`${item}/document`)).html === preview.html);
    const cancel = `${path}/recipients/${recipient.recipientId}/cancel`;
    for (let i = 0; i < 2; i++) assert.equal((await request(cancel, 200, {})).recipients[0].status, 'cancelled');
    const fresh = await reader(launch);
    const next = '/' + (await fresh('', { url })).receivedId;
    const closed = await fresh(`${next}/open`, { pin: recipient.pin });
    assert.equal(closed.status, 'cancelled');
    assert.equal(closed.opened, false);
    assert.equal((await client(`${item}/status`, {})).status, 'cancelled');
    await fresh(`${next}/document`, undefined, 404);
    assert.ok((await client(`${item}/document`)).html === preview.html);
    console.log('Private page: render, encrypted upload, allowed base, wrong PIN, reader, cancel twice, fresh reader denied, local copy retained');
  }
  return { env, check };
}
