import assert from 'node:assert/strict';
import test from 'node:test';
import { connectDeepLinkPrompt, parsePairingDeepLink } from './pairing-deep-link.mjs';

const hostEncPubJwk = { kty: 'EC', crv: 'P-256', x: 'x-coordinate', y: 'y-coordinate' };
const relayCandidate = { type: 'relay', relayUrl: 'wss://relay.openchamber.dev/ws', serverId: 'srv_abc', hostEncPubJwk, priority: 30 };

const linkFor = (payload) => `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify(payload)).toString('base64url')}`;

const pairing = (candidates, extra = {}) => linkFor({ v: 2, pairingId: 'pair_1', secret: 'secret_1', label: 'Studio Mac', candidates, ...extra });

test('keeps a relay candidate, which carries no url', () => {
  assert.deepEqual(parsePairingDeepLink(pairing([relayCandidate])), {
    label: 'Studio Mac',
    fingerprint: '',
    target: 'relay://srv_abc',
    headerNames: [],
  });
});

const proxied = { type: 'tunnel', url: 'https://chamber.example.com:8443/app' };

test('a link with headers targets its one origin and the prompt names the headers, never their values', () => {
  const parsed = parsePairingDeepLink(pairing([proxied], {
    headers: { 'CF-Access-Client-Id': 'id.access', 'cf-access-client-secret': 'shh' },
  }));
  assert.deepEqual(parsed, { label: 'Studio Mac', fingerprint: '', target: 'https://chamber.example.com:8443', headerNames: ['CF-Access-Client-Id', 'cf-access-client-secret'] });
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
  assert.equal(parsePairingDeepLink(pairing([{ type: 'lan', url: 'http://192.168.1.20:4096' }], { headers: { 'X-Token': 'a' } }))?.target, 'http://192.168.1.20:4096');
});

test('names the first direct address by priority when the link has one', () => {
  const parsed = parsePairingDeepLink(pairing([
    relayCandidate,
    { type: 'lan', url: 'http://127.0.0.1:4096/', priority: 10 },
    { type: 'tunnel', url: 'https://studio.example.com', priority: 20 },
  ]));
  assert.equal(parsed?.target, 'http://127.0.0.1:4096');
});

test('skips malformed candidates and rejects a link with none left', () => {
  const badRelay = { ...relayCandidate, relayUrl: 'https://relay.openchamber.dev/ws' };
  const badKey = { ...relayCandidate, hostEncPubJwk: { kty: 'EC', crv: 'P-384', x: 'a', y: 'b' } };
  assert.equal(parsePairingDeepLink(pairing([badRelay, badKey, { type: 'lan', url: 'ftp://host' }])), null);
  assert.equal(parsePairingDeepLink(pairing([badRelay, relayCandidate]))?.target, 'relay://srv_abc');
});

test('rejects expired, secretless, and foreign links', () => {
  const now = Date.parse('2026-10-08T12:00:00Z');
  assert.equal(parsePairingDeepLink(pairing([relayCandidate], { expiresAt: '2026-10-08T11:59:00Z' }), { now }), null);
  assert.ok(parsePairingDeepLink(pairing([relayCandidate], { expiresAt: '2026-10-08T12:05:00Z' }), { now }));
  assert.equal(parsePairingDeepLink(pairing([relayCandidate], { secret: '' })), null);
  assert.equal(parsePairingDeepLink(pairing([relayCandidate]).replace('openchamber://', 'other://')), null);
  assert.equal(parsePairingDeepLink('openchamber://connect?v=2&p=not-json'), null);
});
