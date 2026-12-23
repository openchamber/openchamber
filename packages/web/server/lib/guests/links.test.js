import { describe, expect, test } from 'bun:test';

import { rebuildPublicInlineWidget, rebuildPublicLinks, toPublicInlineWidgets, toPublicLinks } from './links.js';

describe('toPublicLinks', () => {
  test('serves literal keys and compiled link patterns, never a template it cannot fill', () => {
    const row = toPublicLinks({
      action: 'open',
      identifier: { keys: ['DEMO'] },
      urls: { origin: 'https://tasks.example.com', identifier: 'key-number', item: ['/{segments+}/c/{id}', '/tasks/{id}', '/browse?selectedIssue={id}'] },
    });
    expect(row.action).toBe('open');
    expect(row.keys).toEqual(['DEMO']);
    expect(row.urls.origin).toBe('https://tasks.example.com');
    expect(row.urls.identifierPattern).toBe('^[A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16}$');
    expect(row.urls.patterns).toEqual([
      { path: '^/[^/]{1,256}(?:/[^/]{1,256}){0,19}/c/([A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16})(?:/|$)' },
      { path: '^/tasks/([A-Za-z][A-Za-z0-9_]{0,31}-\\d{1,16})(?:/|$)' },
      { path: '^/browse(?:/|$)', query: { name: 'selectedIssue' } },
    ]);
    expect(row.urls.itemTemplate).toBe('/tasks/{id}');
  });

  test('a package with keys only has no urls, and one with segment templates only or a wildcard origin has no item template', () => {
    expect(toPublicLinks({ action: 'open', identifier: { keys: ['DEMO'] } })).toEqual({ action: 'open', keys: ['DEMO'], urls: null });
    expect(toPublicLinks({ action: 'open', urls: { origin: 'https://x.example.com', identifier: 'number', item: ['/{segment}/{id}'] } }).urls.itemTemplate).toBeNull();
    const wildcard = toPublicLinks({ action: 'open', urls: { origin: 'https://*.example.com', identifier: 'key-number', item: ['/tasks/{id}'] } });
    expect(wildcard.urls).toMatchObject({ origin: 'https://*.example.com', itemTemplate: null });
  });

  test('throws on a template the compiler refuses, which the catalog turns into no links for that row', () => {
    expect(() => toPublicLinks({ action: 'open', urls: { origin: 'https://x.example.com', identifier: 'number', item: ['/(.*)'] } })).toThrow();
  });
});

describe('rebuildPublicLinks', () => {
  test.each(['key-number', 'number', 'short-code'])('gives another computer\'s %s links back as they were', (identifier) => {
    const links = toPublicLinks({
      action: 'open',
      identifier: { keys: ['DEMO', 'SHOP_2'] },
      urls: { origin: 'https://tasks.example.com', identifier, item: ['/v1.2/{segments+}/c/{id}', '/{segment}/{id}', '/tasks/{id}', '/browse?selectedIssue={id}', '/?id={id}', '/a.b_c~d-e/{segment}/{id}'] },
    });
    expect(rebuildPublicLinks(JSON.parse(JSON.stringify(links)))).toEqual(links);
    const keysOnly = toPublicLinks({ action: 'open', identifier: { keys: ['DEMO'] } });
    expect(rebuildPublicLinks(keysOnly)).toEqual(keysOnly);
  });

  test.each([
    { identifierPattern: '^(a+)+$', patterns: [{ path: '^/tasks/(\\d{1,16})(?:/|$)' }] },
    { identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/((a+)+)+$' }] },
    { identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/(a|a)*/(\\d{1,16})(?:/|$)' }] },
    { identifierPattern: '^\\d{1,16}$', patterns: [] },
  ])('takes no expression the compiler would not write: $identifierPattern $patterns', (urls) => {
    expect(rebuildPublicLinks({ action: 'open', keys: ['DEMO'], urls: { origin: 'https://tasks.example.com', ...urls } })).toBeNull();
  });
});

describe('inline widgets', () => {
  const urls = { origin: 'https://github.com', identifier: 'number', item: ['/{segment}/{segment}/pull/{id}'] };
  const widget = { name: 'PrStatus', description: 'A pull request', args: ['url'], triggers: { urls }, widget: { parts: [{ icon: 'github' }, { text: '#{id}' }] }, content: { path: '/widgets/pr' } };

  test('serve compiled link patterns, the template, and whether a service answers, never the service path', () => {
    expect(toPublicInlineWidgets([widget])).toEqual([{
      name: 'PrStatus',
      description: 'A pull request',
      args: ['url'],
      urls: { origin: 'https://github.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/[^/]{1,256}/[^/]{1,256}/pull/(\\d{1,16})(?:/|$)' }] },
      widget: widget.widget,
      content: true,
    }]);
    expect(toPublicInlineWidgets([{ ...widget, triggers: undefined, args: ['name'], widget: undefined }])[0]).toMatchObject({ urls: null, widget: null, content: true });
  });

  test('another computer\'s widget comes back as it was, and one no manifest could declare does not', () => {
    const [row] = toPublicInlineWidgets([widget]);
    expect(rebuildPublicInlineWidget(JSON.parse(JSON.stringify(row)))).toEqual(row);
    const [plain] = toPublicInlineWidgets([{ ...widget, content: undefined }]);
    expect(rebuildPublicInlineWidget(JSON.parse(JSON.stringify(plain)))).toEqual(plain);
    expect(rebuildPublicInlineWidget({ ...row, urls: null })).toBeNull();
    expect(rebuildPublicInlineWidget({ ...row, urls: { ...row.urls, patterns: [{ path: '^/((a+)+)+$' }] } })).toBeNull();
    expect(rebuildPublicInlineWidget({ ...row, name: 'not a name' })).toBeNull();
    expect(rebuildPublicInlineWidget({ ...row, widget: { parts: [{ text: '<script>', onclick: 'x' }] } })).toBeNull();
  });
});
