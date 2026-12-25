import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createPortal } from 'react-dom';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import { SettingsCheckboxRow, SettingsRadioGroup, SettingsRadioOption } from './SettingsSection';

let dom: Window;
let root: Root;
let host: HTMLElement;
const globals = new Map<string, PropertyDescriptor | undefined>();

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost/' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, HTMLInputElement: dom.HTMLInputElement,
    DocumentFragment: dom.DocumentFragment, MutationObserver: dom.MutationObserver,
    Event: dom.Event, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [key, value] of Object.entries(values)) {
    globals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  host = document.createElement('div');
  document.body.append(host);
  // React decides at import time whether it can read input events.
  const { createRoot } = await import('react-dom/client');
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await dom.happyDOM.close();
  for (const [key, value] of globals) {
    if (value) Object.defineProperty(globalThis, key, value);
    else Reflect.deleteProperty(globalThis, key);
  }
  globals.clear();
});

const render = (node: React.ReactNode) => act(async () => root.render(<I18nProvider>{node}</I18nProvider>));
const byText = (text: string) => [...host.querySelectorAll<HTMLElement>('span,a,button')].reverse().find((node) => node.textContent === text)!;
const click = (node: HTMLElement) => act(async () => node.click());

for (const control of ['switch', 'checkbox'] as const) {
  test(`a ${control} row has one control, and its words toggle it once`, async () => {
    const changes: boolean[] = [];
    await render(
      <SettingsCheckboxRow
        control={control}
        checked={false}
        onChange={(next) => changes.push(next)}
        label="Keep the server running"
        description={<>Works in the background. <a href="#docs">Docs</a></>}
        labelAccessory={<button type="button">Reset</button>}
      />,
    );
    expect(host.querySelectorAll('[role="switch"],[role="checkbox"]')).toHaveLength(1);
    expect(host.querySelector(`[role="${control}"]`)?.getAttribute('aria-checked')).toBe('false');
    expect(host.querySelector('[role="button"]')).toBeNull();

    await click(host.querySelector<HTMLElement>(`[role="${control}"]`)!);
    await click(byText('Keep the server running'));
    expect(changes).toEqual([true, true]);

    await click(byText('Docs'));
    await click(byText('Reset'));
    expect(changes).toEqual([true, true]);
  });
}

for (const control of ['switch', 'checkbox'] as const) {
  test(`a ${control} row takes its name and description from rich text and toggles from its gaps`, async () => {
    const changes: boolean[] = [];
    const PopupItem = () => createPortal(<span>Popup item</span>, document.body);
    await render(
      // A dialog around the row is focusable itself and must not swallow presses.
      <div tabIndex={-1}>
        <SettingsCheckboxRow
          control={control}
          checked={false}
          onChange={(next) => changes.push(next)}
          label={<b>Sync <i>plans</i></b>}
          description={<>Across devices</>}
          labelAccessory={<PopupItem />}
          className="row"
        />
      </div>,
    );
    const box = host.querySelector<HTMLElement>(`[role="${control}"]`)!;
    const text = (attribute: string) => document.getElementById(box.getAttribute(attribute) ?? '')?.textContent;
    expect(text('aria-labelledby')).toBe('Sync plans');
    expect(text('aria-describedby')).toBe('Across devices');

    await click(host.querySelector<HTMLElement>('.row')!);
    expect(changes).toEqual([true]);
    await click([...document.body.querySelectorAll('span')].find((node) => node.textContent === 'Popup item')!);
    expect(changes).toEqual([true]);
  });
}

test('a radio option takes its name and description from rich text and selects once from its gaps', async () => {
  let picks = 0;
  await render(
    <SettingsRadioOption selected={false} onSelect={() => { picks += 1; }} label={<b>Dark</b>} description={<>Easy on the eyes</>} />,
  );
  const radio = host.querySelector<HTMLElement>('[role="radio"]')!;
  expect(document.getElementById(radio.getAttribute('aria-labelledby') ?? '')?.textContent).toBe('Dark');
  expect(document.getElementById(radio.getAttribute('aria-describedby') ?? '')?.textContent).toBe('Easy on the eyes');
  // SAFETY: the option renders its row as the only child of this host.
  await click(host.firstElementChild as HTMLElement);
  expect(picks).toBe(1);
  await click(radio);
  expect(picks).toBe(2);
});

test('a disabled row ignores its control and its words', async () => {
  const changes: boolean[] = [];
  await render(<SettingsCheckboxRow checked disabled onChange={(next) => changes.push(next)} label="Managed" />);
  await click(host.querySelector<HTMLElement>('[role="switch"]')!);
  await click(byText('Managed'));
  expect(changes).toEqual([]);
});

test('a radio option exposes one radio, selects from its label and ignores a second press', async () => {
  let picks = 0;
  const option = (selected: boolean) => (
    <SettingsRadioGroup aria-label="Theme">
      <SettingsRadioOption selected={selected} onSelect={() => { picks += 1; }} label="Dark" />
    </SettingsRadioGroup>
  );
  await render(option(false));
  expect(host.querySelectorAll('[role="radio"],[role="button"]')).toHaveLength(1);
  await click(byText('Dark'));
  expect(picks).toBe(1);
  await render(option(true));
  await click(byText('Dark'));
  expect(picks).toBe(1);
});
