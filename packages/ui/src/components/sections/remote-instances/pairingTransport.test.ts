import { expect, test } from 'bun:test';
import { hubPairingUrl, pairingTransportFor } from './pairingTransport';

test('hub pairing needs a network address and sends a direct-only candidate', () => {
  const opts = { localUrl: 'http://127.0.0.1:3000', lanUrl: null };
  expect(hubPairingUrl(opts, 'http://127.0.0.1:3000')).toBeNull();
  expect(hubPairingUrl(opts, 'https://workshop.example')).toBe('https://workshop.example');
  const lan = { ...opts, lanUrl: 'http://192.168.1.20:3000' };
  const url = hubPairingUrl(lan, 'http://127.0.0.1:3000');
  expect(pairingTransportFor(lan, 'relay', false, url)).toEqual({
    serverUrl: 'http://192.168.1.20:3000',
    includeRelay: false,
    includeDirect: true,
  });
  expect(pairingTransportFor(lan, 'relay', false, null)).toEqual({
    includeRelay: true,
    includeDirect: false,
  });
});
