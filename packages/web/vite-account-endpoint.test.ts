import { expect, test } from 'vitest';

import * as server from './server/lib/openchamber-account/endpoint';
import * as ui from '../ui/browser/vite-account-endpoint';

const addresses = [
  undefined, '', '  ', 'nonsense', 'ftp://api.example.test', 'https://api.openchamber.dev', ' https://api.example.test/path?q=1 ',
  'https://user@api.example.test', 'https://:secret@api.example.test', 'http://api.example.test', 'http://localhost:8787',
  'http://127.0.0.1:9', 'http://[::1]:9', 'http://app.localhost:9', 'http://localhost.example.test',
];
const relays = [undefined, '', 'https://relay.example.test/x', 'http://relay.example.test', 'https://user@relay.example.test', 'nonsense'];

test('the UI build resolves account addresses as the web server does', () => {
  expect(ui.PRODUCTION_ACCOUNT_API_URL).toBe(server.PRODUCTION_ACCOUNT_API_URL);
  for (const api of addresses) {
    for (const relay of relays) {
      const env = { OPENCHAMBER_ACCOUNT_API_URL: api, OPENCHAMBER_ACCOUNT_RELAY_URL: relay };
      const resolved = ui.resolveAccountApiUrl(env);
      expect(resolved, JSON.stringify(env)).toBe(server.resolveAccountApiUrl(env));
      for (const url of [resolved, ui.PRODUCTION_ACCOUNT_API_URL, 'https://other.example.test']) {
        if (url) expect(ui.resolveAccountRelayUrl(url, env), JSON.stringify([url, env])).toBe(server.resolveAccountRelayUrl(url, env));
      }
    }
  }
});
