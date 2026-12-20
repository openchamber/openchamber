import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { classifyMarkdownHref } from './markdownLinkActions';

const reveal = (path: string) => { void path; };

describe('a folder link in a chat', () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, 'window', { value: { location: new URL('http://localhost/') }, configurable: true, writable: true });
  });
  afterEach(() => {
    Reflect.deleteProperty(globalThis, 'window');
  });

  test("is revealed on this computer only for a session on this computer, never for one on another machine's disk", () => {
    const href = 'file:///home/me/app/src';
    expect(classifyMarkdownHref(href, { directory: '/home/me/app', fileNavigation: true }, reveal).folder).toBe('/home/me/app/src');
    expect(classifyMarkdownHref(href, { directory: '/nodes/f0f00f5875a1/home/me/app', fileNavigation: true }, reveal).folder).toBeNull();
  });
});
