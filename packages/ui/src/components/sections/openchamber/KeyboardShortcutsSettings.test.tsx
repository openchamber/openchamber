import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { Window } from 'happy-dom';
import type { InstalledGuest } from '@/lib/guests/types';

const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser, document: browser.document, CustomEvent: browser.CustomEvent, navigator: browser.navigator,
  localStorage: browser.localStorage, Element: browser.Element, HTMLElement: browser.HTMLElement,
  Node: browser.Node, Text: browser.Text, Document: browser.Document, DocumentFragment: browser.DocumentFragment,
  ShadowRoot: browser.ShadowRoot, MutationObserver: browser.MutationObserver, SVGElement: browser.SVGElement,
  Event: browser.Event, KeyboardEvent: browser.KeyboardEvent,
  ResizeObserver: browser.ResizeObserver, getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser), cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
const originalFetch = globalThis.fetch;
// Returning a 200 JSON body for settings writes makes applyServerSettings reset
// omitted instance fields (such as overviewFeatureAvailable) after the 200ms debounce.
globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes('/api/config/settings') || init?.method === 'PUT') {
    return new Response(null, { status: 204 });
  }
  return Response.json({ data: [], project: { directory: '/project' } });
}, originalFetch);
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { getEffectiveShortcutCombo, shortcutRegistry, ShortcutDispatcher, UNASSIGNED_SHORTCUT } = await import('@/lib/shortcuts');
const { isMacOS } = await import('@/lib/utils');
const { useUIStore } = await import('@/stores/useUIStore');
const { useGuestsStore } = await import('@/lib/guests/store');
const { KeyboardShortcutsSettings } = await import('./KeyboardShortcutsSettings');

type KeyOptions = { key: string; code?: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean };

const mod = isMacOS() ? { metaKey: true } : { ctrlKey: true };
const letter = (key: string) => ({ key, code: `Key${key.toUpperCase()}` });
const digit = (key: string) => ({ key, code: `Digit${key}` });
const backspace = { key: 'Backspace', code: 'Backspace' };

let root: ReturnType<typeof createRoot>;
let dispatcher: InstanceType<typeof ShortcutDispatcher>;

// The dispatcher's second-key route in window capture (useKeyboardShortcuts).
const dispatchActivePrefix = (event: KeyboardEvent) => {
  if (!dispatcher.hasActivePrefix()) return;
  if (dispatcher.dispatchActivePrefix(event)) event.stopPropagation();
};

const searchInput = () => {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Search"]');
  if (!input) throw new Error('Search input missing');
  return input;
};
const button = (label: string) => {
  const found = document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
  if (!found) throw new Error(`${label} button missing`);
  return found;
};
const click = (element: HTMLElement) => act(async () => element.click());
const press = (options: KeyOptions) => act(async () => {
  searchInput().dispatchEvent(new KeyboardEvent('keydown', { ...options, bubbles: true, cancelable: true }));
});
const visibleRows = () => [...document.querySelectorAll<HTMLElement>('[data-settings-item^="shortcuts.action."]')]
  .map((row) => row.dataset.settingsItem?.replace('shortcuts.action.', ''));
const renderPage = () => act(async () => root.render(<I18nProvider><KeyboardShortcutsSettings /></I18nProvider>));
const shortcutButton = (action: string, label: string) => {
  const target = [...document.querySelectorAll<HTMLButtonElement>(`[data-settings-item="shortcuts.action.${action}"] button`)]
    .find((candidate) => candidate.textContent?.trim() === label);
  if (!target) throw new Error(`${label} button missing for ${action}`);
  return target;
};
// Base UI mounts the dialog's portal after the click's render, so a loaded machine can end the act first.
const dialogMounted = () => new Promise<void>((resolve) => {
  const mounted = () => Boolean(document.querySelector('[role="dialog"]'));
  if (mounted()) return resolve();
  const observer = new MutationObserver(() => {
    if (!mounted()) return;
    observer.disconnect();
    resolve();
  });
  observer.observe(document.body, { childList: true, subtree: true });
});
const openRecorder = async (action: string) => {
  await click(shortcutButton(action, 'Edit'));
  await act(dialogMounted);
};

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  dispatcher = new ShortcutDispatcher({ registry: shortcutRegistry, getBinding: (actionId) => getEffectiveShortcutCombo(actionId) });
  window.addEventListener('keydown', dispatchActivePrefix, true);
});
afterEach(async () => {
  window.removeEventListener('keydown', dispatchActivePrefix, true);
  await act(async () => root.unmount());
  document.body.replaceChildren();
});
afterAll(async () => {
  globalThis.fetch = originalFetch;
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const findByKeyCases: Array<[string, KeyOptions[], string]> = [
  ['a sequence ending in Backspace', [{ ...letter('k'), ...mod }, backspace], 'archive_current_session'],
  ['a sequence ending in Backspace with the leader modifier held', [{ ...letter('k'), ...mod }, { ...backspace, ...mod }], 'archive_current_session'],
  ['a modified Backspace', [{ ...backspace, ...mod }], 'sessions_bulk_delete'],
  ['an Alt Backspace', [{ ...backspace, altKey: true }], 'permission_deny'],
  ['a session tab digit', [{ ...digit('3'), ...mod }], 'switch_session_tab'],
  ['a context surface digit', [{ ...digit('3'), ...mod, altKey: true }], 'switch_context_surface'],
  ['a one-chord binding', [{ ...letter('v'), ...mod, altKey: true }], 'toggle_dictation'],
  ['a two-chord binding', [{ ...letter('k'), ...mod }, letter('n')], 'toggle_prompt_navigator'],
];
for (const [name, keys, actionId] of findByKeyCases) {
  test(`Find by key finds ${name}`, async () => {
    await renderPage();
    await click(button('Find by key'));
    for (const key of keys) await press(key);
    expect(visibleRows()).toEqual([actionId]);
  });
}

test('Backspace stays recorded and the clear control empties the filter', async () => {
  await renderPage();
  const allRows = visibleRows().length;
  await click(button('Find by key'));
  await press({ ...backspace, ...mod });
  await press(backspace);
  expect(visibleRows()).toEqual([]);
  expect(document.body.textContent).toContain('Nothing matches');
  expect(document.body.textContent).not.toContain('Nothing matches “”');
  await click(button('Clear search'));
  expect(visibleRows()).toHaveLength(allRows);
});

test('Backspace right after a chord removes it in a digit-prefix recorder', async () => {
  await renderPage();
  await openRecorder('switch_session_tab');
  const recorder = document.querySelector<HTMLElement>('[role="dialog"] [tabindex="0"]');
  if (!recorder) throw new Error('Recorder missing');
  const recordKey = (options: KeyOptions) => act(async () => {
    recorder.dispatchEvent(new KeyboardEvent('keydown', { ...options, bubbles: true, cancelable: true }));
  });
  const recorded = () => [...recorder.querySelectorAll('kbd')].map((chord) => chord.textContent);
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Press one key combination');

  await recordKey({ ...letter('u'), ...mod });
  const prefix = recorded();
  expect(prefix).toHaveLength(1);
  // Trying the whole gesture, prefix plus a digit, keeps the prefix.
  await recordKey({ ...digit('1'), ...mod });
  expect(recorded()).toEqual(prefix);
  await recordKey(backspace);
  expect(recorded()).toEqual([]);
});

test('text search does not match the unassigned marker', async () => {
  await renderPage();
  const input = searchInput();
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Input value setter missing');
  await act(async () => {
    setValue.call(input, 'signed');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(visibleRows()).toEqual([]);
});

test('disabling Overview closes its recorder without discarding its saved shortcut', async () => {
  const { overviewFeatureAvailable, shortcutOverrides, setOverviewFeatureAvailable } = useUIStore.getState();
  try {
    useUIStore.setState({ overviewFeatureAvailable: true, shortcutOverrides: { open_overview: 'f8' } });
    await renderPage();
    await openRecorder('open_overview');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Edit Overview');

    await act(async () => setOverviewFeatureAvailable(false));
    expect(Boolean(document.querySelector('[role="dialog"]'))).toBe(false);
    expect(visibleRows()).not.toContain('open_overview');

    await act(async () => setOverviewFeatureAvailable(true));
    expect(Boolean(document.querySelector('[role="dialog"]'))).toBe(false);
    expect(document.querySelector('[data-settings-item="shortcuts.action.open_overview"] kbd')?.textContent).toBe('F8');
  } finally {
    await act(async () => useUIStore.setState({ overviewFeatureAvailable, shortcutOverrides }));
  }
});

test('confirming a chord reveals that it would replace a hidden Overview binding before saving', async () => {
  const { overviewFeatureAvailable, shortcutOverrides } = useUIStore.getState();
  try {
    useUIStore.setState({ overviewFeatureAvailable: false, shortcutOverrides: { open_overview: 'f8' } });
    await renderPage();
    await openRecorder('new_chat');
    const recorder = document.querySelector('[role="dialog"] [tabindex="0"]');
    const confirm = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((candidate) => candidate.textContent?.trim() === 'Confirm');
    if (!recorder || !confirm) throw new Error('Shortcut recorder missing');
    await act(async () => {
      recorder.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', code: 'F8', bubbles: true, cancelable: true }));
    });
    expect(confirm.disabled).toBe(false);
    await click(confirm);

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('Overview');
    expect(useUIStore.getState().shortcutOverrides.open_overview).toBe('f8');
    expect(useUIStore.getState().shortcutOverrides.new_chat).toBeUndefined();
  } finally {
    await act(async () => useUIStore.setState({ overviewFeatureAvailable, shortcutOverrides }));
  }
});

test('a prefix of a hidden Overview sequence replaces it on Save and leaves it on Cancel', async () => {
  const { overviewFeatureAvailable, shortcutOverrides } = useUIStore.getState();
  const record = async (actionId: string) => {
    await openRecorder(actionId);
    const recorder = document.querySelector('[role="dialog"] [tabindex="0"]');
    if (!recorder) throw new Error('Shortcut recorder missing');
    await act(async () => {
      recorder.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', code: 'F8', bubbles: true, cancelable: true }));
    });
    const dialogButton = (label: string) => {
      const found = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
        .find((candidate) => candidate.textContent?.trim() === label);
      if (!found) throw new Error(`${label} button missing`);
      return found;
    };
    await click(dialogButton('Confirm'));
    return dialogButton;
  };
  try {
    useUIStore.setState({ overviewFeatureAvailable: false, shortcutOverrides: { open_overview: 'f8 x' } });
    await renderPage();

    let dialogButton = await record('new_chat');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('already used by Overview');
    await click(dialogButton('Cancel'));
    expect(useUIStore.getState().shortcutOverrides).toEqual({ open_overview: 'f8 x' });

    dialogButton = await record('new_chat');
    expect(dialogButton('Confirm').disabled).toBe(false);
    await click(dialogButton('Confirm'));
    expect(useUIStore.getState().shortcutOverrides.new_chat).toBe('f8');
    expect(useUIStore.getState().shortcutOverrides.open_overview).toBe(UNASSIGNED_SHORTCUT);

    await act(async () => useUIStore.setState({ overviewFeatureAvailable: true, shortcutOverrides: { open_overview: 'f8 x' } }));
    dialogButton = await record('new_chat');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('conflicts with the sequence used by Overview');
    expect(dialogButton('Confirm').disabled).toBe(true);
  } finally {
    await act(async () => useUIStore.setState({ overviewFeatureAvailable, shortcutOverrides }));
  }
});

test('an extension tab gets a row by its name, and its key stays reserved after the extension is turned off', async () => {
  const { shortcutOverrides } = useUIStore.getState();
  const previousGuests = useGuestsStore.getState();
  const incidents: InstalledGuest = {
    id: 'incidents', name: 'Incidents', icon: 'apps', entry: 'panel/index.html', capabilities: { requested: [], granted: [] },
  };
  const row = (action: string) => document.querySelector(`[data-settings-item="shortcuts.action.${action}"]`);
  const confirm = () => {
    const found = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')]
      .find((candidate) => candidate.textContent?.trim() === 'Confirm');
    if (!found) throw new Error('Confirm button missing');
    return found;
  };
  const record = async (actionId: string) => {
    await openRecorder(actionId);
    await act(async () => {
      document.querySelector('[role="dialog"] [tabindex="0"]')
        ?.dispatchEvent(new KeyboardEvent('keydown', { key: 'F8', code: 'F8', bubbles: true, cancelable: true }));
    });
    await click(confirm());
  };
  try {
    useUIStore.setState({ shortcutOverrides: {} });
    useGuestsStore.setState({ guests: [incidents] });
    await renderPage();
    expect(row('panel_tab:plugin:incidents')?.textContent).toContain('IncidentsUnassigned');
    expect(row('panel_tab:editor')?.textContent).toContain('FilesUnassigned');
    expect(row('open_notes')?.textContent).toContain('Project knowledge: Notes');
    expect(visibleRows().filter((id) => id === 'toggle_terminal')).toHaveLength(1);
    expect(visibleRows()).not.toContain('panel_tab:terminal');

    await record('panel_tab:plugin:incidents');
    expect(useUIStore.getState().shortcutOverrides).toEqual({ 'panel_tab:plugin:incidents': 'f8' });

    await act(async () => useGuestsStore.setState({ guests: [{ ...incidents, enabled: false }] }));
    expect(visibleRows()).not.toContain('panel_tab:plugin:incidents');
    await record('panel_tab:editor');
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('already used by Incidents');
    expect(useUIStore.getState().shortcutOverrides).toEqual({ 'panel_tab:plugin:incidents': 'f8' });
    await click(confirm());
    expect(useUIStore.getState().shortcutOverrides)
      .toEqual({ 'panel_tab:editor': 'f8', 'panel_tab:plugin:incidents': UNASSIGNED_SHORTCUT });
  } finally {
    await act(async () => {
      useUIStore.setState({ shortcutOverrides });
      useGuestsStore.setState(previousGuests, true);
    });
  }
});

test('toolbar keeps its empty-state margin and uses section spacing for results', async () => {
  await renderPage();
  const input = searchInput();
  const toolbar = input.parentElement?.parentElement;
  if (!toolbar) throw new Error('Search toolbar missing');
  expect(visibleRows().length).toBeGreaterThan(0);
  expect(toolbar.classList.contains('mb-10')).toBe(true);
  expect(toolbar.classList.contains('mb-6')).toBe(false);

  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set;
  if (!setValue) throw new Error('Input value setter missing');
  await act(async () => {
    setValue.call(input, 'no matching shortcut xyz');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(visibleRows()).toEqual([]);
  expect(toolbar.classList.contains('mb-6')).toBe(true);
  expect(toolbar.classList.contains('mb-10')).toBe(false);

  await click(button('Clear search'));
  expect(visibleRows().length).toBeGreaterThan(0);
  expect(toolbar.classList.contains('mb-10')).toBe(true);
  expect(toolbar.classList.contains('mb-6')).toBe(false);
});

test('a sequence armed before recording does not run a command while the field records', async () => {
  let opened = 0;
  const unregister = shortcutRegistry.register('open_timeline_dialog', () => { opened += 1; });
  try {
    await renderPage();
    const arm = () => dispatcher.dispatch(new KeyboardEvent('keydown', { ...letter('k'), ...mod, cancelable: true }));

    expect(arm()).toBe(true);
    await press({ ...letter('t'), ...mod });
    expect(opened).toBe(1);

    expect(arm()).toBe(true);
    await click(button('Find by key'));
    await press({ ...letter('t'), ...mod });
    expect(opened).toBe(1);
  } finally {
    unregister();
  }
});

test('shortcuts resume on blur, mode exit and unmount', async () => {
  await renderPage();
  await click(button('Find by key'));
  expect(shortcutRegistry.isSuspended()).toBe(true);

  await act(async () => searchInput().blur());
  expect(shortcutRegistry.isSuspended()).toBe(false);
  await act(async () => searchInput().focus());
  expect(shortcutRegistry.isSuspended()).toBe(true);

  await click(button('Find by key'));
  expect(shortcutRegistry.isSuspended()).toBe(false);

  await click(button('Find by key'));
  expect(shortcutRegistry.isSuspended()).toBe(true);
  await act(async () => root.unmount());
  expect(shortcutRegistry.isSuspended()).toBe(false);
  root = createRoot(document.createElement('div'));
});
