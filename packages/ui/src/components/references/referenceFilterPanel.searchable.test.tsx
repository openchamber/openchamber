import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import type { ReferenceFilterGroup } from './referenceFilterPanel';

const browser = new Window({ url: 'http://localhost/' });
const setGlobals = () => Object.assign(globalThis, {
  window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
  Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node, Text: browser.Text,
  HTMLInputElement: browser.HTMLInputElement, SVGElement: browser.SVGElement,
  Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent, MouseEvent: browser.MouseEvent,
  InputEvent: browser.InputEvent,
  MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser), requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser), IS_REACT_ACT_ENVIRONMENT: true,
});
setGlobals();

// react-dom decides whether native input events are supported when it loads, so
// it and the panel load after the happy-dom globals exist.
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { ReferenceFilterPanel } = await import('./referenceFilterPanel');

let root: Root;
let host: HTMLDivElement;

// happy-dom lays nothing out; the saved-filter list's virtualizer reads its viewport from this.
Object.defineProperty(browser.HTMLElement.prototype, 'clientHeight', { configurable: true, get: () => 192 });

beforeEach(() => {
  setGlobals();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.getElementById('mobile-overlay-root')?.remove();
});

const savedGroup = (names: string[], onSelect: (value: string) => void): ReferenceFilterGroup => ({
  label: 'Saved filters',
  value: '',
  options: [{ value: '', label: 'All' }, ...names.map((name, index) => ({ value: `f-${index + 1}`, label: name }))],
  onSelect,
  taken: false,
  searchable: true,
});

const openSheet = async (group: ReferenceFilterGroup) => {
  await act(async () => {
    root.render(
      <I18nProvider>
        <ReferenceFilterPanel title="Filter" summary="" groups={[group]} appearance="full" mobile />
      </I18nProvider>,
    );
  });
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-haspopup="dialog"]');
  if (!trigger) throw new Error('Missing filter trigger');
  await act(async () => { trigger.click(); });
};

const openMenu = async (group: ReferenceFilterGroup) => {
  await act(async () => {
    root.render(
      <I18nProvider>
        <ReferenceFilterPanel title="Filter" summary="" groups={[group]} appearance="full" />
      </I18nProvider>,
    );
  });
  const trigger = document.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
  if (!trigger) throw new Error('Missing filter trigger');
  await act(async () => { trigger.click(); });
};

const sheet = () => document.getElementById('mobile-overlay-root');
const buttons = (where: ParentNode | null) => [...(where?.querySelectorAll('button') ?? [])];
const search = (): HTMLInputElement => {
  const input = sheet()?.querySelector<HTMLInputElement>('input');
  if (!input) throw new Error('Missing saved-filter search');
  return input;
};

const typeSearch = async (input: HTMLInputElement, value: string) => {
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  await act(async () => {
    setValue?.call(input, value);
    input.dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
};

const press = (input: HTMLInputElement, key: string, init: KeyboardEventInit = {}) => act(async () => {
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
});

describe('the saved-filter group', () => {
  test('keeps All reachable before any name has loaded', async () => {
    const chosen: string[] = [];
    await openSheet(savedGroup([], (value) => chosen.push(value)));
    expect(search().getAttribute('aria-label')).toBe('Saved filters');
    expect(buttons(sheet()).map((button) => button.textContent?.trim())).toContain('All');
    const all = buttons(sheet()).find((button) => button.textContent?.trim() === 'All');
    if (!all) throw new Error('Missing All');
    await act(async () => { all.click(); });
    expect(chosen).toEqual(['']);
  });

  test('mounts only the rows near the viewport of a long list', async () => {
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openSheet(savedGroup(names, () => undefined));
    const mounted = buttons(sheet()?.querySelector('[data-saved-filter-list]') ?? null).length;
    expect(mounted).toBeGreaterThan(0);
    expect(mounted < names.length).toBe(true);
  });

  test('searches the names while All stays reachable', async () => {
    const chosen: string[] = [];
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openSheet(savedGroup(names, (value) => chosen.push(value)));
    const input = search();
    await typeSearch(input, 'Queue 17');
    const list = sheet()?.querySelector('[data-saved-filter-list]');
    const labels = buttons(list ?? null).map((button) => button.textContent?.trim());
    expect(labels).toEqual(['Queue 17']);
    expect(buttons(sheet()).map((button) => button.textContent?.trim())).toContain('All');
    const row = buttons(list ?? null)[0];
    if (!row) throw new Error('Missing saved filter row');
    await act(async () => { row.click(); });
    expect(chosen).toEqual(['f-17']);
  });
});

describe('the saved-filter group on desktop', () => {
  const menu = () => document.querySelector('[role="menu"]');
  const input = () => {
    const field = menu()?.querySelector<HTMLInputElement>('input[role="combobox"]');
    if (!field) throw new Error('Missing saved-filter search');
    return field;
  };
  const savedRows = () => [...(menu()?.querySelectorAll<HTMLElement>('[role="listbox"] [role="option"]') ?? [])];

  test('mounts only the rows near the viewport and keeps All reachable', async () => {
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openMenu(savedGroup(names, () => undefined));
    expect(savedRows().length > 0).toBe(true);
    expect(savedRows().length < names.length + 1).toBe(true);
    expect(menu()?.textContent).toContain('All');
  });

  test('labels its search as the group and wires the listbox to the active option', async () => {
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openMenu(savedGroup(names, () => undefined));
    const field = input();
    expect(field.getAttribute('aria-label')).toBe('Saved filters');
    const listbox = menu()?.querySelector('[role="listbox"]');
    expect(field.getAttribute('aria-controls')).toBe(listbox?.getAttribute('id') ?? '');
    expect(field.getAttribute('aria-activedescendant')).toBe(savedRows()[0]?.getAttribute('id') ?? '');
  });

  test('searches the names, keeps All reachable and chooses a row', async () => {
    const chosen: string[] = [];
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openMenu(savedGroup(names, (value) => chosen.push(value)));
    await typeSearch(input(), 'Queue 17');
    expect(savedRows().map((row) => row.textContent?.trim())).toEqual(['All', 'Queue 17']);
    expect(menu()?.textContent).toContain('All');
    const row = savedRows()[1];
    if (!row) throw new Error('Missing saved filter row');
    await act(async () => { row.click(); });
    expect(chosen).toEqual(['f-17']);
    expect(menu()).toBeNull();
  });

  test('chooses All even before any name has loaded', async () => {
    const chosen: string[] = [];
    await openMenu(savedGroup([], (value) => chosen.push(value)));
    const all = savedRows().find((row) => row.textContent?.trim() === 'All');
    if (!all) throw new Error('Missing All');
    await act(async () => { all.click(); });
    expect(chosen).toEqual(['']);
  });

  test('arrow keys reach past the first virtual window and Enter picks that row', async () => {
    const chosen: string[] = [];
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openMenu(savedGroup(names, (value) => chosen.push(value)));
    const field = input();
    for (let step = 0; step < 30; step += 1) await press(field, 'ArrowDown');
    await press(field, 'Enter');
    expect(chosen).toEqual(['f-30']);
  });

  test('Control+P and Control+N reach past the first virtual window too', async () => {
    const chosen: string[] = [];
    const names = Array.from({ length: 40 }, (_, index) => `Queue ${index + 1}`);
    await openMenu(savedGroup(names, (value) => chosen.push(value)));
    const field = input();
    for (let step = 0; step < 30; step += 1) await press(field, 'n', { ctrlKey: true });
    await press(field, 'p', { ctrlKey: true });
    await press(field, 'Enter');
    expect(chosen).toEqual(['f-29']);
  });

  test('All stays reachable by keyboard and the exact whitespace-wrapped ID is chosen', async () => {
    const chosen: string[] = [];
    const group: ReferenceFilterGroup = {
      ...savedGroup([], (value) => chosen.push(value)),
      options: [
        { value: '', label: 'All' },
        { value: 'f-1', label: 'Plain queue' },
        { value: ' f-1 ', label: 'Spaced queue' },
      ],
    };
    await openMenu(group);
    const field = input();
    const ids = savedRows().map((row) => row.getAttribute('id'));
    expect(new Set(ids).size).toBe(ids.length);
    await press(field, 'ArrowUp');
    await press(field, 'Enter');
    expect(chosen).toEqual(['']);

    await openMenu(group);
    const spaced = input();
    await press(spaced, 'ArrowDown');
    await press(spaced, 'ArrowDown');
    await press(spaced, 'Enter');
    expect(chosen).toEqual(['', ' f-1 ']);
  });
});
