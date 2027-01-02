import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import type { Machine } from './play.ts';
import type { Phone } from './core.ts';
import type { Chain } from './steps.ts';
import { ACCOUNT, all, board, held, mine, seed, settle, snippets, store, synced } from './steps.ts';

let member: Phone | null = null;

const memberPhone = () => {
  if (member === null) throw new Error('No phone has joined yet');
  return member;
};

export const sync = {
  'before there are keys': async (play) => {
    await play.signIn(play.a);
    await play.keysAre(play.a, 'needs-setup');
    await board(play, 'status', play.a);
    for (const [method, target, body] of all.filter(([, target]) => target.startsWith('/sync'))) await play.ask(`${method} ${target}`, play.a, method, target, { body: method === 'GET' ? undefined : body });
    await play.ask('sign-ins', play.a, 'GET', '/sign-ins');
    play.file('kinds', play.a, 'account-sync/kinds.json');
    play.file('devices', play.a, 'account-sync/devices.json');
  },
  'the first computer': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/long.md': 'A long line of text that repeats.\n'.repeat(900), 'commands/review.md': '---\ndescription: Review\n---\nReview this\n', 'agents/helper.md': '---\ndescription: Helps\nmode: subagent\n---\nHelp\n',
      'skills/one/SKILL.md': '---\nname: one\ndescription: First skill\n---\nDo it\n' });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    play.a.code.add('invented-login', { type: 'oauth', methodID: 'x', access: 'invented-access', refresh: 'invented-refresh', expires: 1 }, 'Login');
    await play.send(play.a, 'PUT', '/api/config/settings', { body: { themeVariant: 'dark', showReasoningTraces: true } });
    await play.setUp(play.a);
    await synced(play, play.a);
    await board(play, 'status', play.a);
    member = await play.core.phone(play.service);
    const code = (await member.runtime.startEnrolment('acc_first')).code;
    const shown = (await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(shown)?.pendingEnrolments[0]?.id}/approve`, { body: { code } });
    await member.runtime.refresh();
    await held(play, 'after', member);
    play.passed('after', (item) => item.path.startsWith('/v1/sync') && item.method === 'GET');
    play.files('after', play.a, 'account-sync');
    play.file('devices', play.a, 'account-sync/devices.json');
    await play.told('after', play.a, /account-sync-changed/);
  },
  'the second computer reads it': async (play) => {
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    await board(play, 'status', play.b);
    const read = (name: string) => { try { return readFileSync(path.join(play.b.server.dir, 'home/.config/opencode', name), 'utf8'); } catch { return '<missing>'; } };
    play.note('files', Object.fromEntries(['snippet/hello.md', 'snippet/long.md', 'commands/review.md', 'agents/helper.md', 'skills/one/SKILL.md'].map((name) => [name, read(name).slice(0, 80)])));
    play.note('provider keys', play.b.code.list.map(({ integrationID, label, active, value }) => ({ integrationID, label, active, value })));
    play.file('devices', play.b, 'account-sync/devices.json');
    await play.ask('sign-ins', play.b, 'GET', '/sign-ins');
    await held(play, 'after', memberPhone());
  },
  'a change goes across': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello again\n' });
    await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.wait(() => { try { return readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8') === 'Hello again\n'; } catch { return false; } }, 20);
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    rmSync(path.join(snippets(play.a), 'long.md'));
    await play.ask('now after a delete', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('deleted there', await Bun.file(path.join(snippets(play.b), 'long.md')).exists());
    await play.ask('everything', play.a, 'POST', '/sync/now');
    await play.ask('unknown kind', play.a, 'POST', '/sync/now', { body: { namespace: 'nothing' } });
    await play.ask('bad body', play.a, 'POST', '/sync/now', { body: { namespace: 5 } });
    await held(play, 'after', memberPhone());
  },
  'changes travel by themselves': async (play) => {
    const arrives = (at: Machine, name: string, text: string, seconds = 30) => play.wait(() => { try { return readFileSync(path.join(snippets(at), name), 'utf8') === text; } catch { return false; } }, seconds);
    await play.drained(play.a);
    await play.drained(play.b);
    seed(play.a, { 'snippet/alone.md': 'Nobody pressed anything\n' });
    play.note('a new file arrives', await arrives(play.b, 'alone.md', 'Nobody pressed anything\n'));
    seed(play.b, { 'snippet/alone.md': 'And back\n' });
    play.note('its change comes back', await arrives(play.a, 'alone.md', 'And back\n'));
    rmSync(path.join(snippets(play.a), 'alone.md'));
    play.note('its end arrives', await play.wait(() => !existsSync(path.join(snippets(play.b), 'alone.md')), 30));
    play.service.fail(/PUT \/v1\/sync\/snippets/, { status: 503, times: 2 });
    seed(play.a, { 'snippet/later.md': 'After two errors\n' });
    play.note('it is sent again after errors', await arrives(play.b, 'later.md', 'After two errors\n', 45));
    play.service.heal();
    play.a.code.add('invented-alone', { type: 'key', key: 'invented-key-alone' });
    play.a.server.stub.send([{ type: 'credential.updated', data: {} }, { type: 'integration.updated', data: {} }]);
    play.note('a provider key arrives', await play.wait(() => play.b.code.list.some((item) => item.integrationID === 'invented-alone'), 30));
    await settle(3000);
    await play.told('after', play.a, /account-sync-changed/);
    await play.told('after', play.b, /account-sync-changed/);
  },
  'both changed the same': async (play) => {
    await play.ask('pause there', play.b, 'PUT', '/sync/kinds', { body: { snippets: false } });
    seed(play.a, { 'snippet/hello.md': 'From the first\n' });
    seed(play.b, { 'snippet/hello.md': 'From the second\n' });
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('go on there', play.b, 'PUT', '/sync/kinds', { body: { snippets: true } });
    play.file('kinds', play.b, 'account-sync/kinds.json');
    const found = await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    const key = found.body?.status?.namespaces?.snippets?.conflicts?.[0]?.key ?? 'global/hello.md';
    const shown = await play.ask('conflict', play.b, 'GET', `/sync/conflict?namespace=snippets&key=${encodeURIComponent(key)}`);
    await play.ask('conflict of nothing', play.b, 'GET', '/sync/conflict?namespace=snippets&key=nothing');
    await play.ask('conflict without a name', play.b, 'GET', '/sync/conflict');
    await play.ask('conflict of secrets', play.b, 'GET', '/sync/conflict?namespace=secrets&key=x');
    await play.ask('resolve with another token', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: 'other' } });
    await play.ask('resolve without a body', play.b, 'POST', '/sync/resolve', { body: {} });
    await play.ask('resolved', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: shown.body?.token ?? '' } });
    await play.ask('resolved twice', play.b, 'POST', '/sync/resolve', { body: { namespace: 'snippets', key, token: shown.body?.token ?? '' } });
    await synced(play, play.b);
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('both now', [readFileSync(path.join(snippets(play.a), 'hello.md'), 'utf8'), readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8')]);
    await board(play, 'status', play.b);
  },
  'a provider key changes': async (play) => {
    const at = play.b.code.list.find((item) => item.integrationID === 'invented-provider');
    if (at) at.value = { type: 'key', key: 'invented-provider-key-two' };
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await play.ask('now here', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    play.note('here', play.a.code.list.map(({ integrationID, active, value }) => ({ integrationID, active, value })));
    await play.ask('secrets off', play.a, 'PUT', '/sync/kinds', { body: { secrets: false } });
    play.a.code.add('invented-other', { type: 'key', key: 'invented-other-key' });
    await play.ask('now while off', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await held(play, 'while off', memberPhone());
    await play.ask('secrets on', play.a, 'PUT', '/sync/kinds', { body: { secrets: true } });
    await play.ask('now while on', play.a, 'POST', '/sync/now', { body: { namespace: 'secrets' } });
    await held(play, 'while on', memberPhone());
  },
  'many deletes wait for a yes': async (play) => {
    seed(play.a, Object.fromEntries(Array.from({ length: 20 }, (_, n) => [`snippet/many-${n}.md`, `Number ${n}\n`])));
    await play.send(play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    for (let n = 0; n < 20; n += 1) rmSync(path.join(snippets(play.a), `many-${n}.md`));
    const asked = await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    const token = asked.body?.status?.namespaces?.snippets?.pendingDeletes?.token ?? '';
    await play.ask('a wrong yes', play.a, 'POST', '/sync/confirm-deletes', { body: { namespace: 'snippets', token: 'other' } });
    await play.ask('no body', play.a, 'POST', '/sync/confirm-deletes', { body: {} });
    await play.ask('yes', play.a, 'POST', '/sync/confirm-deletes', { body: { namespace: 'snippets', token } });
    await play.ask('now again', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await board(play, 'status', play.a);
  },
  'a kind leaves the account': async (play) => {
    for (const [name, body] of [['no body', {}], ['unknown', { namespace: 'nothing', retired: true }], ['commands', { namespace: 'commands', retired: true }], ['commands again', { namespace: 'commands', retired: true }]] as const) await play.ask(name, play.a, 'POST', '/sync/retire', { body });
    await play.ask('now', play.a, 'POST', '/sync/now');
    await play.ask('now there', play.b, 'POST', '/sync/now');
    await play.ask('off as well', play.a, 'PUT', '/sync/kinds', { body: { commands: false } });
    await play.ask('back', play.a, 'POST', '/sync/retire', { body: { namespace: 'commands', retired: false } });
    await play.ask('now after it', play.a, 'POST', '/sync/now');
    play.file('kinds', play.a, 'account-sync/kinds.json');
    play.service.fail(/PUT \/v1\/sync/, { status: 503, times: 9 });
    await play.ask('the service is down', play.a, 'POST', '/sync/retire', { body: { namespace: 'agents', retired: true } });
    play.service.heal();
    await held(play, 'after', memberPhone());
  },
  'bodies': async (play) => {
    for (const [name, options] of [['a list', { raw: '[]' }], ['broken', { raw: '{' }], ['text', { raw: 'x', headers: { 'content-type': 'text/plain' } }], ['not yes or no', { body: { snippets: 'yes' } }], ['empty', { body: {} }], ['a new name', { body: { invented: false } }], ['nothing', { raw: '' }]] as const) await play.ask(`kinds: ${name}`, play.a, 'PUT', '/sync/kinds', options);
    for (const body of [{}, { choice: 'both' }, { choice: 'account' }, { choice: 'local' }]) await play.ask(`first sync ${JSON.stringify(body)}`, play.a, 'POST', '/sync/first-sync', { body });
    for (const body of [{}, { key: 'x', token: 'y', local: 'z' }, { key: 'x', token: 'y', local: 'z', text: 'w' }]) await play.ask(`plan ${JSON.stringify(body)}`, play.a, 'POST', '/sync/plan-resolve', { body });
    await play.ask('a megabyte', play.a, 'PUT', '/sync/kinds', { body: { snippets: true, [`x${'y'.repeat(1_100_000)}`]: true } });
    await synced(play, play.a);
    await board(play, 'status', play.a);
  },
  'export': async (play) => {
    for (const [name, body] of [['without secrets', { includeSecrets: false }], ['with secrets', { includeSecrets: true }], ['as it is', undefined], ['bad', { includeSecrets: 'yes' }]] as const) {
      const reply = await play.ask(name, play.a, 'POST', '/sync/export', { body });
      if (reply.status !== 200) continue;
      const tar = Buffer.from(Bun.gunzipSync(Buffer.from(reply.text, 'latin1')));
      const files: { [name: string]: string } = {};
      for (let at = 0; at + 512 <= tar.length && tar[at];) { const field = (from: number, size: number) => tar.toString('utf8', at + from, at + from + size).replace(/\0.*$/s, ''); const size = Number.parseInt(field(124, 12), 8); files[`${field(345, 155) ? `${field(345, 155)}/` : ''}${field(0, 100)}`] = `${field(100, 8)} ${tar.toString('utf8', at + 512, at + 512 + Math.min(size, 3000))}`; at += 512 + Math.ceil(size / 512) * 512; }
      play.note(`${name}: files`, files);
    }
    play.service.fail(/GET \/v1\/sync/, { status: 503, times: 99 });
    await play.ask('the service is down', play.a, 'POST', '/sync/export', { body: {} });
    play.service.heal();
  },
  'the service fails in the middle': async (play) => {
    for (const [name, match, fault] of [['offline', /GET \/v1\/sync\/snippets/, { status: 503, times: 99 }], ['too often', /\/v1\/sync\/snippets/, { status: 429, times: 99, body: { error: 'rate_limited', retryAfter: 1 } }], ['not a member', /\/v1\/sync\/snippets/, { status: 403, times: 99, body: { error: 'not_enrolled' } }],
      ['nonsense', /GET \/v1\/sync\/snippets/, { status: 200, times: 99, body: { version: 'x' } }], ['no room', /PUT \/v1\/sync\/snippets/, { status: 413, times: 99, body: { error: 'quota_exceeded', used: 10, limit: 5 } }]] as const) {
      seed(play.a, { 'snippet/trouble.md': `${name}\n` });
      play.service.fail(match, fault);
      await play.ask(name, play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
      play.service.heal();
      await play.ask(`${name}: after`, play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    }
  },
  'a device is taken away while data is there': async (play) => {
    const before = play.service.keysOf('acc_first').generation;
    const extra = await play.core.phone(play.service);
    const code = (await extra.runtime.startEnrolment('acc_first')).code;
    const shown = (await play.until('', play.a, '/keys', (body) => Boolean(mine(body)?.pendingEnrolments[0]?.deviceName), 15)).body;
    await play.send(play.a, 'POST', `${ACCOUNT}/keys/enrolments/${mine(shown)?.pendingEnrolments[0]?.id}/approve`, { body: { code } });
    const changed = play.service.log.length;
    play.service.remove(extra.id);
    await play.wait(() => play.service.keysOf('acc_first').generation > before, 25);
    const anew = () => play.service.log.slice(changed).some((item) => item.method === 'PUT' && item.path.startsWith('/v1/sync/snippets') && item.status === 200);
    for (let i = 0; i < 20 && !anew(); i++) { await play.send(play.a, 'POST', '/sync/now'); if (!anew()) await settle(500); }
    seed(play.a, { 'snippet/hello.md': 'After the change of keys\n' });
    await play.ask('now', play.a, 'POST', '/sync/now');
    await play.ask('now there', play.b, 'POST', '/sync/now');
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    await memberPhone().runtime.refresh();
    await held(play, 'after', memberPhone(), false);
  },
  'started again': async (play) => {
    await play.again(play.a);
    await synced(play, play.a);
    await play.ask('keys', play.a, 'GET', '/keys');
    await board(play, 'status', play.a);
    play.file('kinds', play.a, 'account-sync/kinds.json');
  },
  'signed out': async (play) => {
    await play.ask('sign out', play.b, 'POST', `${ACCOUNT}/sign-out`);
    await settle();
    await board(play, 'status', play.b);
    play.files('signed out', play.b, 'account-sync');
    play.file('devices', play.b, 'account-sync/devices.json');
    play.note('files stay', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
  },
} satisfies Chain;

