import { describe, expect, it } from 'vitest';
import { PREVIEW_COOKIE, previewAppCookies, previewHost } from './preview-origin.js';

describe('hosted dev app state', () => {
  it('keeps the same origin on a second launch, but never across machines or ports', () => {
    const domain = new URL('https://preview.example.net:8443');
    const first = previewHost(domain, 'a', 5173);
    expect(previewHost(domain, 'a', 5173)).toBe(first);
    expect(previewHost(domain, 'a', 5174)).not.toBe(first);
    expect(previewHost(domain, 'b', 5173)).not.toBe(first);
    expect(first).toMatch(/\.preview\.example\.net:8443$/);
  });

  it('keeps session, path and deletion attributes inside the preview, protecting the grant cookie', () => {
    expect(previewAppCookies([
      'sid=value; HttpOnly; Domain=.example.net; Path=/app; SameSite=Lax',
      'logout=; Max-Age=0; Path=/',
      `${PREVIEW_COOKIE}=replacement; Path=/`,
    ])).toEqual([
      'sid=value; HttpOnly; Path=/app; Secure; SameSite=None; Partitioned',
      'logout=; Max-Age=0; Path=/; Secure; SameSite=None; Partitioned',
    ]);
  });
});
