import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { findExternalLinkTarget } from './externalLinkClicks';

const OWN_ORIGINS = ['https://app.test'];
let dom: Window;
let restore: Array<() => void> = [];

beforeEach(() => {
  dom = new Window({ url: 'https://app.test/' });
  const globals: Array<[string, unknown]> = [
    ['window', dom],
    ['document', dom.document],
    ['Element', dom.Element],
    ['HTMLAnchorElement', dom.HTMLAnchorElement],
    ['MouseEvent', dom.MouseEvent],
  ];
  restore = globals.map(([name, value]) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    return () => {
      if (previous) Object.defineProperty(globalThis, name, previous);
      else Reflect.deleteProperty(globalThis, name);
    };
  });
});

afterEach(() => {
  for (const undo of restore.reverse()) undo();
});

const anchor = (href: string, attributes: Record<string, string> = {}): HTMLAnchorElement => {
  const element = document.createElement('a');
  element.href = href;
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
  document.body.append(element);
  return element;
};

describe('findExternalLinkTarget', () => {
  test('finds an external web anchor through its child', () => {
    const link = anchor('https://example.test/page');
    const label = document.createElement('span');
    link.append(label);
    expect(findExternalLinkTarget(label, OWN_ORIGINS)).toBe(link);
  });

  test('leaves links to this app alone', () => {
    const link = anchor('https://app.test/session/1');
    expect(findExternalLinkTarget(link, OWN_ORIGINS)).toBeNull();
  });

  test('leaves downloads, file citations and explicit system links alone', () => {
    expect(findExternalLinkTarget(anchor('https://example.test/file', { download: '' }), OWN_ORIGINS)).toBeNull();
    expect(findExternalLinkTarget(anchor('https://example.test/file', { 'data-openchamber-file-link': 'true' }), OWN_ORIGINS)).toBeNull();
    expect(findExternalLinkTarget(anchor('https://example.test/sign-in', { 'data-openchamber-open-system': 'true' }), OWN_ORIGINS)).toBeNull();
  });

  test('ignores non-http and non-anchor targets', () => {
    expect(findExternalLinkTarget(anchor('mailto:user@example.test'), OWN_ORIGINS)).toBeNull();
    expect(findExternalLinkTarget(document.createElement('button'), OWN_ORIGINS)).toBeNull();
  });
});
