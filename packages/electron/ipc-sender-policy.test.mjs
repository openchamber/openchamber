import { describe, expect, test } from 'bun:test';
import { isLocalSenderUrl, senderUrlOf } from './ipc-sender-policy.mjs';

const state = {
  localOrigin: 'http://127.0.0.1:3000',
  sidecarUrl: 'http://127.0.0.1:3100',
  isDev: false,
  hmrUiOrigin: 'http://127.0.0.1:5173',
};

describe('isLocalSenderUrl', () => {
  test('accepts the packaged UI and the local runtime origins', () => {
    expect(isLocalSenderUrl('openchamber-ui://app/index.html', state)).toBe(true);
    expect(isLocalSenderUrl('http://127.0.0.1:3000/chat/1', state)).toBe(true);
    expect(isLocalSenderUrl('http://127.0.0.1:3100/api/sessions', state)).toBe(true);
  });

  test('refuses remote pages, subframes, other schemes and malformed input', () => {
    for (const raw of [
      'https://remote.example/session',
      'http://127.0.0.1:3001/',
      'openchamber-ui://other/index.html',
      'file:///tmp/page.html',
      'javascript:alert(1)',
      'about:blank',
      '',
      null,
      undefined,
    ]) expect(isLocalSenderUrl(raw, state)).toBe(false);
  });

  test('accepts the HMR UI only in dev builds', () => {
    expect(isLocalSenderUrl('http://127.0.0.1:5173/', state)).toBe(false);
    expect(isLocalSenderUrl('http://127.0.0.1:5173/', { ...state, isDev: true })).toBe(true);
    expect(isLocalSenderUrl('http://127.0.0.1:5174/', { ...state, isDev: true })).toBe(false);
  });

  test('reads a frame URL before a window URL', () => {
    expect(senderUrlOf({ url: 'https://frame.example/', getURL: () => 'http://127.0.0.1:3000/' })).toBe('https://frame.example/');
    expect(senderUrlOf({ getURL: () => 'http://127.0.0.1:3000/' })).toBe('http://127.0.0.1:3000/');
    expect(senderUrlOf(null)).toBe('');
  });
});
