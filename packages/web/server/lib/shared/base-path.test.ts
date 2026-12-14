import { describe, expect, it } from 'vitest';

import { normalizeBasePath, resolveBasePath, stripBasePath, stripBasePathFromRequestUrl, withBasePath } from './base-path.js';

describe('base path', () => {
  it('treats empty and root values as the origin root', () => {
    expect(normalizeBasePath(undefined)).toBe('');
    expect(normalizeBasePath('')).toBe('');
    expect(normalizeBasePath('   ')).toBe('');
    expect(normalizeBasePath('/')).toBe('');
    expect(normalizeBasePath('//')).toBe('');
  });

  it('normalizes a prefix to a leading slash without a trailing one', () => {
    expect(normalizeBasePath('/openchamber')).toBe('/openchamber');
    expect(normalizeBasePath('/openchamber/')).toBe('/openchamber');
    expect(normalizeBasePath('openchamber')).toBe('/openchamber');
    expect(normalizeBasePath(' /apps/openchamber/ ')).toBe('/apps/openchamber');
  });

  it('rejects values that cannot be a URL path prefix', () => {
    for (const value of ['/open chamber', '/openchamber?x=1', '/openchamber#top', 'https://host/app', '/a//b', '/a/../b', '/a/./b', '/app%20x']) {
      expect(() => normalizeBasePath(value), value).toThrow(/OPENCHAMBER_BASE_PATH/);
    }
  });

  it('rejects prefixes that would hide a server route', () => {
    for (const value of ['/api', '/api/', '/auth', '/health', '/assets', '/manifest.webmanifest', '/sw.js']) {
      expect(() => normalizeBasePath(value), value).toThrow(/server route/);
    }
  });

  it('reads the configured environment value', () => {
    expect(resolveBasePath({})).toBe('');
    expect(resolveBasePath({ OPENCHAMBER_BASE_PATH: '/openchamber' })).toBe('/openchamber');
    expect(() => resolveBasePath({ OPENCHAMBER_BASE_PATH: '/api' })).toThrow(/server route/);
  });

  it('joins root-relative paths onto the prefix', () => {
    expect(withBasePath('', '/api/version')).toBe('/api/version');
    expect(withBasePath('/openchamber', '/api/version')).toBe('/openchamber/api/version');
    expect(withBasePath('/openchamber', '/')).toBe('/openchamber/');
    expect(withBasePath('/openchamber', 'api/version')).toBe('/openchamber/api/version');
  });

  it('strips only a whole prefix from request URLs', () => {
    expect(stripBasePath('/openchamber/api/version', '/openchamber')).toBe('/api/version');
    expect(stripBasePath('/openchamber', '/openchamber')).toBe('/');
    expect(stripBasePath('/openchamber?session=1', '/openchamber')).toBe('/?session=1');
    expect(stripBasePath('/openchamber#top', '/openchamber')).toBe('/#top');
    expect(stripBasePath('/openchamberx/api', '/openchamber')).toBe('/openchamberx/api');
    expect(stripBasePath('/api/version', '/openchamber')).toBe('/api/version');
    expect(stripBasePath('/api/version', '')).toBe('/api/version');
  });

  it('strips from absolute-form request targets without losing the scheme and host', () => {
    expect(stripBasePathFromRequestUrl('http://host.example/openchamber/api/version', '/openchamber')).toBe('http://host.example/api/version');
    expect(stripBasePathFromRequestUrl('https://host.example/openchamber?session=1', '/openchamber')).toBe('https://host.example/?session=1');
    expect(stripBasePathFromRequestUrl('http://host.example/api/version', '/openchamber')).toBe('http://host.example/api/version');
    expect(stripBasePathFromRequestUrl('/openchamber/api/version', '/openchamber')).toBe('/api/version');
  });
});
