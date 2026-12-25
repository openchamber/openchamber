import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { Window } from '../../../ui/node_modules/happy-dom/lib/index.js';

import { mountBanner } from './banner.ts';
import { mountButton } from './button.ts';
import { mountMenu } from './menu.ts';
import { mountTabs } from './tabs.ts';

const GLOBALS = ['window', 'document', 'Node', 'HTMLElement', 'HTMLInputElement', 'HTMLStyleElement', 'CSS', 'ResizeObserver'] as const;
const originals = GLOBALS.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
let page: Window;
let root: Element;

beforeEach(() => {
  page = new Window();
  for (const name of GLOBALS) Object.defineProperty(globalThis, name, { value: name === 'window' ? page : page[name], configurable: true, writable: true });
  root = document.createElement('div');
  document.body.append(root);
});

afterEach(async () => {
  jest.useRealTimers();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor); else Reflect.deleteProperty(globalThis, name);
  }
  await page.happyDOM.close();
});

const button = (): HTMLButtonElement => {
  const node = root.querySelector('button');
  if (!node) throw new Error('Missing button');
  return node;
};

describe('button feedback', () => {
  test('pending and success stand in for a label that stays in the button', () => {
    let clicks = 0;
    const copy = mountButton(root, { label: 'Copy hash', onClick: () => { clicks += 1; } });
    copy.update({ loading: true });
    expect(button().textContent).toBe('Copy hash');
    expect(button().getAttribute('aria-busy')).toBe('true');
    expect(button().querySelector('.oc-sdk-spinner-ring')).not.toBeNull();
    button().click();
    expect(clicks).toBe(0);

    copy.update({ loading: false, success: 'Copied' });
    expect(button().textContent).toBe('Copy hash');
    expect(button().dataset.feedback).toBe('success');
    expect(button().querySelector('.oc-sdk-spinner-ring')).toBeNull();
    expect(button().querySelector('svg')).not.toBeNull();

    copy.update({ success: null });
    expect(button().dataset.feedback).toBeUndefined();
    expect(button().children).toHaveLength(1);
  });

  test('a success is announced outside the button, again when it repeats', () => {
    jest.useFakeTimers();
    const copy = mountButton(root, { label: 'Copy', onClick: () => {} });
    for (let round = 0; round < 2; round += 1) {
      copy.update({ success: 'Copied' });
      const region = document.querySelector('[role="status"]');
      expect(region?.textContent).toBe('');
      jest.advanceTimersByTime(50);
      expect(region?.textContent).toBe('Copied');
      copy.update({ success: null });
    }
    expect(document.querySelectorAll('[role="status"]')).toHaveLength(1);
  });
});

describe('tabs', () => {
  const items = [{ id: 'a', label: 'One' }, { id: 'b', label: 'Two', count: 2 }];
  const tab = (id: string): HTMLButtonElement => {
    const node = root.querySelector<HTMLButtonElement>(`[data-id="${id}"]`);
    if (!node) throw new Error(`Missing tab ${id}`);
    return node;
  };

  test('selecting a tab keeps its node and its focus', () => {
    const tabs = mountTabs(root, { items, activeId: 'a', trackBackground: true, onChange: (id) => tabs.update({ activeId: id }) });
    const second = tab('b');
    second.focus();
    second.click();
    expect(tab('b')).toBe(second);
    expect(document.activeElement).toBe(second);
    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(tab('a').tabIndex).toBe(-1);
  });

  test('the raised fill is measured before it appears, so it does not slide in from the corner', () => {
    const shownWhileMeasured: boolean[] = [];
    const indicator = (): HTMLElement | null => root.querySelector('.oc-sdk-tabs-indicator');
    Object.defineProperty(page.HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get: () => { shownWhileMeasured.push(indicator()?.hidden === false); return 40; },
    });
    Object.defineProperty(page.HTMLElement.prototype, 'offsetLeft', { configurable: true, get: () => 44 });
    mountTabs(root, { items, activeId: 'b', trackBackground: true, onChange: () => {} });
    expect(shownWhileMeasured.length).toBeGreaterThan(0);
    expect(shownWhileMeasured).not.toContain(true);
    expect(indicator()?.hidden).toBe(false);
    expect(indicator()?.style.transform).toBe('translate(44px, 0px)');
  });

  test('labels, counts and a new set of tabs reach the page', () => {
    const chosen: string[] = [];
    const tabs = mountTabs(root, { items, activeId: 'a', onChange: (id) => { chosen.push(id); } });
    tabs.update({ items: [{ id: 'a', label: 'First', count: 1 }, { id: 'b', label: 'Two' }] });
    expect(root.textContent).toBe('First1Two');
    tabs.update({ items: [{ id: 'c', label: 'Three' }, { id: 'a', label: 'First' }] });
    expect(root.textContent).toBe('ThreeFirst');
    tab('c').click();
    expect(chosen).toEqual(['c']);
  });
});

test('a banner carries one icon, replaced with its tone', () => {
  const banner = mountBanner(root, { tone: 'info', title: 'Ready' });
  const before = root.querySelector('svg');
  banner.update({ title: 'Still ready' });
  expect(root.querySelector('svg')).toBe(before);
  banner.update({ tone: 'error' });
  expect(root.querySelectorAll('svg')).toHaveLength(1);
  expect(root.querySelector('svg')).not.toBe(before);
});

test('a menu trigger is quiet unless the guest asks for the main action', () => {
  const menu = mountMenu(root, { label: 'More', items: [], onSelect: () => {} });
  expect(button().dataset.variant).toBe('secondary');
  menu.update({ label: 'Actions' });
  expect(button().dataset.variant).toBe('secondary');
  menu.update({ variant: 'default' });
  expect(button().dataset.variant).toBe('default');
});
