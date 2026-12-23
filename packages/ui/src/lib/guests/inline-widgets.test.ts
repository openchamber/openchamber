import { describe, expect, test } from 'bun:test';

import { claimInlineWidgetLink, inlineWidgetClaimKey, filledInlineWidgetTemplate, guestInlineWidgetRulesOf, type GuestInlineWidgetRule } from './inline-widgets';
import { getRuntimeKey } from '@/lib/runtime-switch';
import type { InstalledGuest } from './types';

const urls = { origin: 'https://github.com', identifierPattern: '^\\d{1,16}$', patterns: [{ path: '^/[^/]{1,256}/[^/]{1,256}/pull/(\\d{1,16})(?:/|$)' }] };
const template = { parts: [{ icon: 'github' }, { text: '#{id}' }], action: { block: { name: 'PrCard', args: { url: '{url}' } } } };
const prStatus = { name: 'PrStatus', description: 'A pull request', args: ['url', 'id'], urls, widget: template, content: true };
const guest = (overrides: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id: 'prs', name: 'PRs', icon: 'git-pull-request',
  capabilities: { requested: ['inlineWidgets'], granted: ['inlineWidgets'] },
  inlineWidgets: [prStatus],
  ...overrides,
});
const rule: GuestInlineWidgetRule = { runtimeKey: getRuntimeKey(), guestId: 'prs', installation: {}, name: 'PrStatus', args: ['url', 'id'], urls, template, content: true };

describe('guestInlineWidgetRulesOf', () => {
  test('lists the widgets of an active extension with the inlineWidgets grant', () => {
    expect(guestInlineWidgetRulesOf([guest()])).toEqual([rule]);
    expect(guestInlineWidgetRulesOf([guest({ capabilities: { requested: ['inlineWidgets'], granted: [] } })])).toEqual([]);
    expect(guestInlineWidgetRulesOf([guest({ enabled: false })])).toEqual([]);
  });
});

describe('claimInlineWidgetLink', () => {
  test('a matching https link fills url with the kept link and id with the identifier', () => {
    const claim = claimInlineWidgetLink([rule], 'https://github.com/o/r/pull/4/files?token=x#top');
    expect(claim).toMatchObject({ args: { url: 'https://github.com/o/r/pull/4/files', id: '4' }, link: 'https://github.com/o/r/pull/4/files?token=x#top', label: '#4' });
  });

  test('refuses another scheme, credentials, another origin, a path no template matches and widgets without triggers', () => {
    for (const href of ['http://github.com/o/r/pull/4', 'https://user:pass@github.com/o/r/pull/4', 'https://github.com.evil.example/o/r/pull/4', 'https://github.com/o/r/issues/4', 'not a url']) {
      expect(claimInlineWidgetLink([rule], href)).toBeNull();
    }
    expect(claimInlineWidgetLink([{ ...rule, urls: null }], 'https://github.com/o/r/pull/4')).toBeNull();
  });

  test('a widget that takes only the identifier gets no url arg', () => {
    expect(claimInlineWidgetLink([{ ...rule, args: ['id'] }], 'https://github.com/o/r/pull/9')?.args).toEqual({ id: '9' });
  });
});

describe('inlineWidgetClaimKey', () => {
  test('a reinstall, an update, a changed folder and another computer each get a key of their own', () => {
    const keyOf = (overrides: Partial<InstalledGuest>) => {
      const claim = claimInlineWidgetLink(guestInlineWidgetRulesOf([guest(overrides)]), 'https://github.com/o/r/pull/4');
      if (!claim) throw new Error('No widget claims the link');
      return inlineWidgetClaimKey(claim);
    };
    const installed = { storageId: 'install-1', version: '1.0.0', revision: 1 };
    expect(keyOf(installed)).toBe(keyOf({ ...installed }));
    const keys = [installed, { ...installed, storageId: 'install-2' }, { ...installed, version: '1.0.1' }, { ...installed, revision: 2 }, { ...installed, id: 'node:a1b2c3d4e5f6:prs' }].map(keyOf);
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('filledInlineWidgetTemplate', () => {
  test('fills placeholders in texts and action args once', () => {
    const claim = claimInlineWidgetLink([rule], 'https://github.com/o/r/pull/4');
    expect(claim && filledInlineWidgetTemplate(claim)).toEqual({
      parts: [{ icon: 'github' }, { text: '#4' }],
      action: { block: { name: 'PrCard', args: { url: 'https://github.com/o/r/pull/4' } } },
    });
  });

  test('a value that pushes a text past its limit drops the template', () => {
    const claim = { rule: { ...rule, urls: null, args: ['id'], template: { parts: [{ text: '{id}{id}' }] } }, args: { id: 'x'.repeat(100) }, values: { id: 'x'.repeat(100) }, link: null, label: 'x' };
    expect(filledInlineWidgetTemplate(claim)).toBeNull();
  });
});
