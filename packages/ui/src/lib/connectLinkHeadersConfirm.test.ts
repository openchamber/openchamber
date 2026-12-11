import { describe, expect, test } from 'bun:test';
import { connectLinkHeadersI18n } from '@/lib/i18n/messages/connect-link-headers.i18n';
import type { I18nKey } from '@/lib/i18n';
import { computerConnectLinkRefusalKey, confirmConnectLinkHeaders, invalidConnectLinkKey, mobileConnectLinkRefusalKey } from './connectLinkHeadersConfirm';
import type { PairingConnectionPayload } from './connectionPayload';

const english = new Map<string, string>(Object.entries(connectLinkHeadersI18n.en));
const t = (key: I18nKey, params: Record<string, string> = {}): string => {
  const template = english.get(key) ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => params[name] ?? '');
};

const payload = (headers?: Record<string, string>): PairingConnectionPayload => {
  const value: PairingConnectionPayload = { v: 2, pairingId: 'pair_1', secret: 's', candidates: [{ type: 'tunnel', url: 'https://chamber.example.com:8443' }] };
  if (headers) value.headers = headers;
  return value;
};

describe('confirmConnectLinkHeaders', () => {
  test('a link without headers connects without asking', async () => {
    const asked: unknown[] = [];
    expect(await confirmConnectLinkHeaders(payload(), async (request) => { asked.push(request); return false; }, t)).toBe(true);
    expect(asked).toEqual([]);
  });

  test('asks with the exact origin and masked header names, and Cancel stops the import', async () => {
    const messages: string[] = [];
    const answer = await confirmConnectLinkHeaders(payload({ 'X-Proxy-Token': 'tok-secret' }), async (request) => { messages.push(request.message); return false; }, t);
    expect(answer).toBe(false);
    expect(messages[0]).toContain('https://chamber.example.com:8443');
    expect(messages[0]).toContain('X-Proxy-Token: ••••••');
    expect(messages[0]).toContain('contains credentials');
    expect(messages[0]).not.toContain('tok-secret');
  });
});

test('a link refused for its headers names the rule it broke', () => {
  const link = `openchamber://connect?v=2&p=${Buffer.from(JSON.stringify({ v: 2, pairingId: 'p', secret: 's', candidates: [{ type: 'tunnel', url: 'http://chamber.example.com' }], headers: { 'X-Token': 'v' } })).toString('base64url')}`;
  expect(invalidConnectLinkKey(link)).toBe('connectLink.headers.error.insecure-origin');
  expect(invalidConnectLinkKey('openchamber://connect?v=2&p=garbage')).toBe('settings.remoteInstances.direct.error.invalidConnectLink');
});

test('the phone refuses a link with request headers instead of connecting without them', () => {
  expect(mobileConnectLinkRefusalKey(payload({ 'X-Proxy-Token': 'tok' }))).toBe('connectLink.headers.mobileUnsupported');
  expect(mobileConnectLinkRefusalKey(payload())).toBeNull();
});

test('adding a computer refuses a link with request headers instead of enrolling without them', () => {
  expect(computerConnectLinkRefusalKey(payload({ 'X-Proxy-Token': 'tok' }))).toBe('connectLink.headers.computerUnsupported');
  expect(computerConnectLinkRefusalKey(payload())).toBeNull();
});
