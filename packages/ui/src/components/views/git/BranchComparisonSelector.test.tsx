import React, { act, useState } from 'react';
import { test, expect } from 'bun:test';
import { Window } from 'happy-dom';

const checkBranchSelection = async (mobile: boolean, tablet = false) => {
  const dom = new Window({ url: 'http://localhost' });
  if (mobile && !tablet) dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    location: dom.location,
    Element: dom.Element,
    HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement,
    Node: dom.Node,
    Event: dom.Event,
    KeyboardEvent: dom.KeyboardEvent,
    MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver,
    ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { BranchComparisonSelector } = await import('./BranchComparisonSelector');
  const { I18nProvider } = await import('@/lib/i18n');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const choices: string[] = [];
  function Harness() {
    const [base, setBase] = useState<string | null>(null);
    return <BranchComparisonSelector
      mobile={mobile}
      branches={['feature', 'main', 'parent', 'remotes/origin/feature', 'remotes/origin/main']}
      currentBranch="feature"
      base={base}
      onSelect={(ref) => { choices.push(ref); setBase(ref); }}
    />;
  }
  const trigger = () => {
    const button = container.querySelector('button');
    if (!button) throw new Error('Missing branch trigger');
    return button;
  };
  const selectedRef = () => document.querySelector('[cmdk-item][data-selected="true"]')?.getAttribute('data-value');
  const press = async (key: string, ctrlKey = false) => {
    const input = document.querySelector('input');
    if (!input) throw new Error('Missing branch search');
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
    });
  };
  try {
    await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
    await act(async () => trigger().click());
    if (mobile) {
      if (tablet) expect(document.querySelector('[role="dialog"]')).toBeNull();
      else expect(document.querySelector('[role="dialog"]')).not.toBeNull();
      if (!tablet) expect(document.activeElement).not.toBe(document.querySelector('input'));
    }
    expect(document.querySelector('[data-value="refs/heads/feature"]')).toBeNull();
    expect(document.querySelector('[data-value="refs/remotes/origin/feature"]')).not.toBeNull();
    await press('ArrowDown');
    const afterDown = selectedRef();
    expect(afterDown).toBe('refs/heads/parent');
    await press('ArrowUp');
    await press('n', true);
    expect(selectedRef()).toBe(afterDown);
    await press('p', true);
    await press('Enter');
    expect(choices).toHaveLength(1);
    expect(trigger().textContent).toContain('main');

    await act(async () => trigger().click());
    const input = document.querySelector('input');
    if (!input) throw new Error('Missing branch search');
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'parent');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(document.querySelectorAll('[cmdk-item]')).toHaveLength(1);
    await press('Enter');
    expect(choices).toEqual(['refs/heads/main', 'refs/heads/parent']);
    expect(trigger().textContent).toContain('parent');
    await act(async () => trigger().click());
    expect(document.querySelector('input')?.value).toBe('');
    const remote = document.querySelector<HTMLElement>('[data-value="refs/remotes/origin/main"]');
    if (!remote) throw new Error('Missing remote branch');
    await act(async () => remote.click());
    expect(choices.at(-1)).toBe('refs/remotes/origin/main');
    expect(trigger().textContent).toContain('origin/main');
    await act(async () => {
      trigger().dispatchEvent(new KeyboardEvent('keydown', { key: 'n', ctrlKey: true, bubbles: true }));
    });
    expect(document.querySelector('input')).toBeNull();
    await act(async () => trigger().click());
    await press('Escape');
    expect(document.querySelector('input')).toBeNull();
    expect(choices).toHaveLength(3);
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

for (const mobile of [false, true]) {
  test(`allows repeated base selection with search and keyboard navigation (mobile=${mobile})`, () => checkBranchSelection(mobile));
}
test('keeps the mobile branch picker anchored on tablets', () => checkBranchSelection(true, true));

const defaultOrderCases: Array<{ name: string; primaryRemote: string | undefined; expected: string[] }> = [
  { name: 'lifts the bound remote default and leaves another remote default in place', primaryRemote: 'origin', expected: ['refs/remotes/origin/main', 'refs/heads/alpha', 'refs/remotes/upstream/main'] },
  { name: 'lifts only the bound remote default when it is not the first remote', primaryRemote: 'upstream', expected: ['refs/remotes/upstream/main', 'refs/heads/alpha', 'refs/remotes/origin/main'] },
  { name: 'lifts no remote default while the binding is loading', primaryRemote: undefined, expected: ['refs/heads/alpha', 'refs/remotes/origin/main', 'refs/remotes/upstream/main'] },
];
for (const mobile of [false, true]) for (const { name, primaryRemote, expected } of defaultOrderCases) test(`${name} (mobile=${mobile})`, async () => {
  const dom = new Window({ url: 'http://localhost' });
  if (mobile) dom.happyDOM.setWindowSize({ width: 390, height: 844 });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    Event: dom.Event, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { BranchComparisonSelector } = await import('./BranchComparisonSelector');
  const { I18nProvider } = await import('@/lib/i18n');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const choices: string[] = [];
  try {
    await act(async () => root.render(<I18nProvider><BranchComparisonSelector
      mobile={mobile}
      branches={['feature', 'alpha', 'remotes/origin/main', 'remotes/upstream/main']}
      defaultBranches={{ origin: 'main', upstream: 'main', missing: 'main' }}
      primaryRemote={primaryRemote}
      currentBranch="feature"
      base="refs/heads/alpha"
      onSelect={(ref) => choices.push(ref)}
    /></I18nProvider>));
    await act(async () => container.querySelector('button')?.click());
    const values = Array.from(document.querySelectorAll('[cmdk-item]'), (item) => item.getAttribute('data-value'));
    expect(values).toEqual(expected);
    const first = document.querySelector<HTMLElement>(`[data-value="${expected[0]}"]`);
    await act(async () => first?.click());
    expect(choices).toEqual([expected[0]]);
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('shows the inferred chain with source labels above the branch list', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    Event: dom.Event, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { BranchComparisonSelector } = await import('./BranchComparisonSelector');
  const { I18nProvider } = await import('@/lib/i18n');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  let chainOpened = 0;
  const choices: string[] = [];
  try {
    await act(async () => root.render(<I18nProvider><BranchComparisonSelector
      branches={['feature', 'parent', 'middle', 'alpha', 'remotes/origin/main', 'remotes/origin/parent']}
      defaultBranches={{ origin: 'main' }}
      primaryRemote="origin"
      currentBranch="feature"
      base="origin/middle"
      chain={[
        { ref: 'origin/main', source: 'default' },
        { ref: 'origin/middle', source: 'pull-request' },
        { ref: 'origin/parent', source: 'recorded-parent' },
      ]}
      onOpenChain={() => { chainOpened += 1; }}
      onSelect={(ref) => choices.push(ref)}
    /></I18nProvider>));
    await act(async () => container.querySelector('button')?.click());
    expect(chainOpened).toBe(1);
    const headings = Array.from(document.querySelectorAll('[cmdk-group-heading]'), (heading) => heading.textContent);
    expect(headings).toEqual(['Inferred base']);
    const values = Array.from(document.querySelectorAll('[cmdk-item]'), (item) => item.getAttribute('data-value'));
    expect(values).toEqual([
      'refs/remotes/origin/middle',
      'refs/remotes/origin/parent',
      'refs/remotes/origin/main',
      'refs/heads/alpha',
      'refs/heads/middle',
      'refs/heads/parent',
    ]);
    expect(document.querySelector('[data-value="refs/remotes/origin/middle"]')?.textContent).toContain('Pull request base');
    expect(document.querySelector('[data-value="refs/remotes/origin/parent"]')?.textContent).toContain('Created from');
    expect(document.querySelector('[data-value="refs/remotes/origin/middle"] svg')).not.toBeNull();
    await act(async () => document.querySelector<HTMLElement>('[data-value="refs/remotes/origin/parent"]')?.click());
    expect(choices).toEqual(['refs/remotes/origin/parent']);
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});

test('offers going back to the detected base once one was chosen', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    Element: dom.Element, HTMLElement: dom.HTMLElement, HTMLInputElement: dom.HTMLInputElement, Node: dom.Node,
    Event: dom.Event, KeyboardEvent: dom.KeyboardEvent, MouseEvent: dom.MouseEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { BranchComparisonSelector } = await import('./BranchComparisonSelector');
  const { I18nProvider } = await import('@/lib/i18n');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  function Harness() {
    const [chosen, setChosen] = useState<string | null>(null);
    return <BranchComparisonSelector
      branches={['feature', 'main', 'remotes/origin/main']}
      currentBranch="feature"
      base={chosen ?? 'origin/main'}
      automatic={chosen === null}
      onSelect={setChosen}
      onSelectAutomatic={() => setChosen(null)}
    />;
  }
  const trigger = () => {
    const button = container.querySelector('button');
    if (!button) throw new Error('Missing branch trigger');
    return button;
  };
  const item = (value: string) => {
    const element = document.querySelector<HTMLElement>(`[cmdk-item][data-value="${value}"]`);
    if (!element) throw new Error(`Missing ${value}`);
    return element;
  };
  const checked = (value: string) => Boolean(item(value).querySelector('[data-icon="check"], svg'));
  try {
    await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
    expect(trigger().textContent).toContain('origin/main');
    await act(async () => trigger().click());
    expect(item('automatic').textContent).toContain('Automatic');
    expect(checked('automatic')).toBe(true);
    expect(checked('refs/remotes/origin/main')).toBe(false);

    await act(async () => item('refs/heads/main').click());
    expect(trigger().textContent).toContain('main');
    await act(async () => trigger().click());
    expect(checked('automatic')).toBe(false);
    expect(checked('refs/heads/main')).toBe(true);

    await act(async () => item('automatic').click());
    expect(trigger().textContent).toContain('origin/main');
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
