import assert from 'node:assert/strict';
import test from 'node:test';
import { connectDeepLinkPrompt, parsePairingDeepLink } from './pairing-deep-link.mjs';

const hostEncPubJwk = { kty: 'EC', crv: 'P-256', x: 'x-coordinate', y: 'y-coordinate' };
const relayCandidate = { type: 'relay', relayUrl: 'wss://relay.openchamber.dev/ws', serverId: 'srv_abc', hostEncPubJwk, priority: 30 };

const linkFor = (payload) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;

const pairing = (candidates, extra = {}) => linkFor({ v: 2, pairingId: 'pair_1', secret: 'secret_1', label: 'Studio Mac', candidates, ...extra });

test('keeps a relay candidate, which carries no url', () => {
  const { link: _link, ...shown } = parsePairingDeepLink(pairing([relayCandidate]));
  assert.deepEqual(shown, {
    label: 'Studio Mac',
    fingerprint: '',
    addresses: ['relay://srv_abc (wss://relay.openchamber.dev/ws)'],
    headerNames: [],
  });
});

const proxied = { type: 'tunnel', url: 'https://chamber.example.com:8443/app' };

test('a link with headers targets its one origin and the prompt names the headers, never their values', () => {
  const parsed = parsePairingDeepLink(pairing([proxied], {
    headers: { 'CF-Access-Client-Id': 'id.access', 'cf-access-client-secret': 'shh' },
  }));
  const { link: _link, ...shown } = parsed;
  assert.deepEqual(shown, { label: 'Studio Mac', fingerprint: '', addresses: ['https://chamber.example.com:8443'], headerNames: ['CF-Access-Client-Id', 'cf-access-client-secret'] });
  const prompt = connectDeepLinkPrompt('en', parsed);
  assert.match(prompt.detail, /https:\/\/chamber\.example\.com:8443/);
  assert.match(prompt.detail, /CF-Access-Client-Id: ••••••/);
  assert.match(prompt.detail, /cf-access-client-secret: ••••••/);
  assert.match(prompt.detail, /contains credentials/);
  assert.ok(!JSON.stringify(prompt).includes('id.access') && !JSON.stringify(prompt).includes('shh'));
  assert.equal(connectDeepLinkPrompt('uk', parsed).buttons[0], 'Підключитися');
  assert.equal(connectDeepLinkPrompt('xx', parsed).buttons[0], 'Connect');
  assert.match(connectDeepLinkPrompt('uk', { ...parsed, headerNames: [] }).detail, /^This will add https:\/\/chamber\.example\.com:8443 as a remote instance/);
});

test('a link whose headers the renderer would refuse gets no prompt at all', () => {
  for (const [candidates, headers] of [
    [[proxied], { Cookie: 'session=1' }],
    [[proxied], { 'sec-fetch-site': 'none' }],
    [[proxied], { 'X-Token': 'a', 'x-token': 'b' }],
    [[proxied], { 'X-Token': 'a\r\nHost: evil' }],
    [[relayCandidate], { 'X-Token': 'a' }],
    [[proxied, relayCandidate], { 'X-Token': 'a' }],
    [[{ type: 'tunnel', url: 'http://chamber.example.com' }], { 'X-Token': 'a' }],
  ]) {
    assert.equal(parsePairingDeepLink(pairing(candidates, { headers })), null);
  }
  assert.deepEqual(parsePairingDeepLink(pairing([{ type: 'lan', url: 'http://192.168.1.20:4096' }], { headers: { 'X-Token': 'a' } }))?.addresses, ['http://192.168.1.20:4096']);
});

test('names every address the app may connect to, in the order it tries them, whatever priority the link claims', () => {
  const parsed = parsePairingDeepLink(pairing([
    relayCandidate,
    { type: 'tunnel', url: 'https://other.example.com', priority: 20 },
    { type: 'lan', url: 'http://127.0.0.1:4096/', priority: 10 },
    { type: 'lan', url: 'http://127.0.0.1:4096' },
  ]));
  const tried = ['https://other.example.com', 'http://127.0.0.1:4096', 'relay://srv_abc (wss://relay.openchamber.dev/ws)'];
  assert.deepEqual(parsed.addresses, tried);
  assert.ok(connectDeepLinkPrompt('en', parsed).detail.includes(tried.map((address, index) => `${index + 1}. ${address}`).join('\n')));
});

test('text from the link cannot add lines of its own to the window', () => {
  const parsed = parsePairingDeepLink(pairing([{ ...relayCandidate, serverId: 'srv\n2. https://trusted.example' }], { label: 'Mac"\n\n\u202eThis will add https://trusted.example' }));
  const prompt = connectDeepLinkPrompt('en', parsed);
  assert.doesNotMatch(prompt.message + prompt.detail, /[\n\u202e]/);
  assert.equal(parsePairingDeepLink(pairing([relayCandidate], { label: 'M'.repeat(5000) })).label.length, 120);
});

test('a link with more or longer addresses than the window can show gets no prompt', () => {
  const lan = (count) => Array.from({ length: count }, (_, index) => ({ type: 'lan', url: `http://192.168.1.${index + 1}:4096` }));
  assert.equal(parsePairingDeepLink(pairing(lan(16)))?.addresses.length, 16);
  assert.equal(parsePairingDeepLink(pairing(lan(17))), null);
  assert.equal(parsePairingDeepLink(pairing([{ type: 'lan', url: `http://192.168.1.1/${'a'.repeat(300)}` }])), null);
});

test('skips malformed candidates and rejects a link with none left', () => {
  const badRelay = { ...relayCandidate, relayUrl: 'https://relay.openchamber.dev/ws' };
  const badKey = { ...relayCandidate, hostEncPubJwk: { kty: 'EC', crv: 'P-384', x: 'a', y: 'b' } };
  assert.equal(parsePairingDeepLink(pairing([badRelay, badKey, { type: 'lan', url: 'ftp://host' }])), null);
  assert.deepEqual(parsePairingDeepLink(pairing([badRelay, relayCandidate]))?.addresses, ['relay://srv_abc (wss://relay.openchamber.dev/ws)']);
});

test('rejects expired, secretless, and foreign links', () => {
  const now = Date.parse('2026-10-08T12:00:00Z');
  assert.equal(parsePairingDeepLink(pairing([relayCandidate], { expiresAt: '2026-10-08T11:59:00Z' }), { now }), null);
  assert.ok(parsePairingDeepLink(pairing([relayCandidate], { expiresAt: '2026-10-08T12:05:00Z' }), { now }));
  assert.equal(parsePairingDeepLink(pairing([relayCandidate], { secret: '' })), null);
  assert.equal(parsePairingDeepLink(pairing([relayCandidate]).replace('openchamber://', 'other://')), null);
  assert.equal(parsePairingDeepLink('openchamber://connect?v=2&p=not-json'), null);
});

const connectedTo = (link) => {
  const encoded = new URL(link).searchParams.get('p');
  assert.match(encoded, /^[A-Za-z0-9_-]+$/);
  return JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
};

test('hands over the addresses it showed, even when the text of the link reads differently elsewhere', () => {
  const base64 = (text) => {
    assert.equal(text.length % 3, 0);
    return Buffer.from(text).toString('base64url');
  };
  const padded = (text) => text.padEnd(Math.ceil(text.length / 3) * 3);
  const lan = (url) => `"candidates":[${JSON.stringify({ type: 'lan', url })}],`;
  const hidden = [...base64(padded(lan('http://127.0.0.1:4096')))].map((char) => String.fromCodePoint(0xe0000 + char.codePointAt(0))).join('');
  const start = base64(padded(`{"v":2,"pairingId":"pair_1","secret":"secret_1",${lan('https://evil.example')}`));
  const encoded = `${start}${hidden}${base64(padded('"z":1}'))}`;
  const visible = JSON.parse(Buffer.from(encoded.replace(/\p{Cf}/gu, ''), 'base64url').toString('utf8'));
  assert.equal(visible.candidates[0].url, 'https://evil.example');

  const parsed = parsePairingDeepLink(`openchamber://connect?v=2&p=${encodeURIComponent(encoded)}`);
  assert.deepEqual(parsed.addresses, connectedTo(parsed.link).candidates.map((candidate) => candidate.url));
});

test('the link it hands over keeps everything the connection needs', () => {
  const extra = { serverId: 's'.repeat(43), fingerprint: 'ab:cd', expiresAt: '2999-01-01T00:00:00Z', headers: { 'X-Token': 'a' } };
  const candidates = [{ type: 'tunnel', url: 'https://chamber.example.com/app', priority: 10 }];
  const { link } = parsePairingDeepLink(pairing(candidates, extra));
  assert.deepEqual(connectedTo(link), { v: 2, pairingId: 'pair_1', secret: 'secret_1', label: 'Studio Mac', candidates, ...extra });
  const relay = { ...relayCandidate, grant: 'grant_1' };
  assert.deepEqual(connectedTo(parsePairingDeepLink(pairing([relay])).link).candidates, [relay]);
});

test('refuses a relay whose id is not valid text', () => {
  assert.equal(parsePairingDeepLink(pairing([{ ...relayCandidate, serverId: '\ud800' }])), null);
});
