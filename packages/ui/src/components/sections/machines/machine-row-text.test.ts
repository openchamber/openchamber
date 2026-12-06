import { expect, test } from 'bun:test';
import { browserCanOpen } from './machine-row-text';

test('offers a machine address to this browser only when the browser can reach it', () => {
  expect(browserCanOpen('https://studio.example.com', 'localhost')).toBe(true);
  expect(browserCanOpen('http://172.22.0.3:3000', 'localhost')).toBe(false);
  expect(browserCanOpen('http://127.0.0.1:3000', '127.0.0.1')).toBe(false);
  expect(browserCanOpen('http://192.168.1.20:3000', '192.168.1.5')).toBe(true);
  expect(browserCanOpen('http://192.168.1.20:3000', '10.0.0.5')).toBe(false);
});
