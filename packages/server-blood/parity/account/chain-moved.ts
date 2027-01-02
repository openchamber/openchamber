import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Chain } from './steps.ts';
import { board, seed, snippets, synced, text } from './steps.ts';

export const moved = {
  'made by one server, opened by the other': async (play) => {
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/stays.md': 'This stays\n' });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    await play.signIn(play.a);
    await play.signIn(play.b);
    await play.setUp(play.a);
    await synced(play, play.a);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    await board(play, 'b', play.b);
    const own = play.read(play.a, 'openchamber-account.json')?.accounts?.[0];
    play.passed('before', (item) => !/since=[1-9]/.test(item.path));
    const [first, second] = [play.a.kind, play.b.kind];
    await play.again(play.a, second);
    await synced(play, play.a);
    await play.ask('status', play.a, 'GET', '/status');
    await play.ask('keys', play.a, 'GET', '/keys');
    await board(play, 'sync', play.a);
    play.note('the same sign-in', [own?.token, own?.deviceId].every((value, i) => value === [play.read(play.a, 'openchamber-account.json')?.accounts?.[0]?.token, play.read(play.a, 'openchamber-account.json')?.accounts?.[0]?.deviceId][i]));
    play.passed('first look', (item) => item.method !== 'GET' && !/heartbeat|claim/.test(item.path));
    seed(play.a, { 'snippet/hello.md': 'Changed after the move\n' });
    await play.ask('now', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('there', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    await play.again(play.a, first);
    await synced(play, play.a);
    await play.ask('keys back', play.a, 'GET', '/keys');
    await board(play, 'sync back', play.a);
    seed(play.a, { 'snippet/hello.md': 'Changed after moving back\n' });
    await play.ask('now back', play.a, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    await play.ask('now there again', play.b, 'POST', '/sync/now', { body: { namespace: 'snippets' } });
    play.note('there again', readFileSync(path.join(snippets(play.b), 'hello.md'), 'utf8'));
    play.note('keys there', play.b.code.list.map(({ integrationID, value }) => ({ integrationID, value })));
  },
} satisfies Chain;

export const outside = {
  'the service is behind the proxy': async (play) => {
    await play.ask('without the proxy', play.a, 'POST', '/sign-in', { body: {} });
    for (const at of [play.a, play.b]) await play.send(at, 'PUT', '/api/config/settings', { body: { outboundProxyUrl: play.outside.url } });
    await play.ask('a sign-in begins', play.a, 'POST', '/sign-in', { body: {} });
    await play.send(play.a, 'DELETE', '/sign-in');
    Object.assign(play.service.accounts.acc_first, { avatarUrl: 'https://pictures.test/one.png' });
    await play.signIn(play.a);
    await play.setUp(play.a);
    seed(play.a, { 'snippet/hello.md': 'Hello there\n', 'snippet/long.md': 'A long line of text that repeats.\n'.repeat(9000) });
    play.a.code.add('invented-provider', { type: 'key', key: 'invented-provider-key-one' });
    await synced(play, play.a);
    await play.signIn(play.b);
    await play.join(play.b, play.a);
    await synced(play, play.b);
    play.note('the file there', text(path.join(snippets(play.b), 'hello.md')));
    play.note('the key there', play.b.code.list.map(({ integrationID, value }) => ({ integrationID, value })));
    await play.ask('machines', play.b, 'GET', `${ACCOUNT}/machines`);
    seed(play.a, { 'snippet/hello.md': 'Told over the channel\n' });
    play.note('a change is told over the channel', await play.wait(() => text(path.join(snippets(play.b), 'hello.md')) === 'Told over the channel\n', 30));
    play.passed('after', (item) => !item.path.startsWith('/v1/sync'));
    play.note('hosts', [...new Set(play.outside.connected)].sort());
    await play.ask('status', play.a, 'GET', '/status');
    for (const at of [play.a, play.b]) await play.send(at, 'PUT', '/api/config/settings', { body: { outboundProxyUrl: '' } });
    await play.ask('the proxy is gone', play.a, 'POST', '/refresh');
  },
} satisfies Chain;

