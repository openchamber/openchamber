import { expect, test } from 'bun:test';
import { browserCanOpen } from './machine-row-text';

test('offers LAN addresses without assuming where the browser can route', () => {
  expect(browserCanOpen('https://studio.example.com', 'localhost')).toBe(true);
  expect(browserCanOpen('http://buildbox.local:3000', 'hub.local')).toBe(true);
  expect(browserCanOpen('http://192.168.1.20:3000', 'localhost')).toBe(true);
  expect(browserCanOpen('http://172.22.0.3:3000', 'localhost')).toBe(true);
  expect(browserCanOpen('http://127.0.0.2:3000', 'localhost')).toBe(true);
  expect(browserCanOpen('http://[::1]:3000', '127.0.0.1')).toBe(true);
  expect(browserCanOpen('http://127.0.0.2:3000', 'hub.local')).toBe(false);
  expect(browserCanOpen('http://localhost:3000', 'hub.local')).toBe(false);
  expect(browserCanOpen('http://[::1]:3000', 'hub.local')).toBe(false);
  expect(browserCanOpen('http://169.254.1.20:3000', 'localhost')).toBe(false);
  expect(browserCanOpen('http://[febf::1]:3000', 'localhost')).toBe(false);

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { location: new URL('capacitor://localhost') },
    });
    expect(browserCanOpen('http://127.0.0.1:3000', 'localhost')).toBe(false);
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        location: new URL('openchamber-ui://app'),
        __OPENCHAMBER_ELECTRON__: { runtime: 'electron' },
        __OPENCHAMBER_LOCAL_ORIGIN__: 'http://127.0.0.1:3001',
        __OPENCHAMBER_API_BASE_URL__: 'http://127.0.0.1:3001',
      },
    });
    expect(browserCanOpen('http://127.0.0.1:3000', 'app')).toBe(true);
  } finally {
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
  }
});
