import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Part } from '@/lib/opencode/model';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { useUIStore } from '@/stores/useUIStore';
import { ChatColumnSessionContext } from '../chatColumnSession';

// React DOM probes for a DOM when first imported; give the probe a document,
// then restore the caller's globals (same shim as TimelineDialog.test.tsx).
const importWindow = new Window();
const importGlobals = ['window', 'document'] as const;
const previousImportGlobals = importGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: importWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: importWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
const { PromptNavigatorRail } = await import('./PromptNavigatorRail');
for (const [name, descriptor] of previousImportGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
void importWindow.happyDOM.close();

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'HTMLInputElement', 'Event', 'KeyboardEvent', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, HTMLInputElement: win.HTMLInputElement, Event: win.Event, KeyboardEvent: win.KeyboardEvent,
    localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  return { container, restore: () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    void win.happyDOM.close();
  } };
};

const directory = '/repo';
const sessionId = 'session-1';

type Turn = { turnId: string; text: string };

const makeTurns = (count: number): Turn[] => Array.from({ length: count }, (_, index) => ({
  turnId: `t${index}`,
  text: index === 5 ? 'the needle prompt' : `Prompt ${index}`,
}));

const previewsOf = (turns: Turn[]): Map<string, Part[]> => new Map(turns.map((turn) => {
  const part: Part = { id: `p-${turn.turnId}`, sessionID: sessionId, messageID: turn.turnId, type: 'text', text: turn.text };
  return [turn.turnId, [part]];
}));

describe('PromptNavigatorRail search', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;
  const sdk = OpenCode.make({ baseUrl: 'http://prompt-rail.test', fetch: () => new Promise<Response>(() => undefined) });

  const renderRail = async (turns: Turn[], onSelectTurn: (turnId: string) => void) => {
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={directory}>
        <I18nProvider>
          <ChatColumnSessionContext.Provider value={{ sessionId, directory: null }}>
            <PromptNavigatorRail
              sessionId={sessionId}
              turnIds={turns.map((turn) => turn.turnId)}
              previewsByTurnId={previewsOf(turns)}
              activeTurnId={turns[turns.length - 1]?.turnId ?? null}
              onSelectTurn={onSelectTurn}
              canLoadEarlier={false}
              isLoadingOlder={false}
              onLoadEarlier={() => undefined}
            />
          </ChatColumnSessionContext.Provider>
        </I18nProvider>
      </SyncProvider>,
    ));
  };

  const input = () => dom.container.querySelector('input');
  const options = () => Array.from(dom.container.querySelectorAll('[role="option"]'));
  const optionTexts = () => options().map((option) => option.textContent?.trim());
  const listbox = () => dom.container.querySelector('[role="listbox"]');
  const activeDescendant = () => listbox()?.getAttribute('aria-activedescendant');

  const openFromKeyboard = async () => {
    await act(async () => useUIStore.getState().setPromptNavigatorPanelOpen(true));
  };

  const type = async (text: string) => {
    const field = input();
    if (!field) throw new Error('Expected the search input');
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
    if (!setter) throw new Error('Expected the native value setter');
    await act(async () => {
      setter.call(field, text);
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  };

  const press = async (target: Element, key: string, init: KeyboardEventInit = {}) => {
    await act(async () => {
      target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
    });
  };

  beforeEach(() => {
    dom = installDom();
    root = createRoot(dom.container);
    useUIStore.getState().setPromptNavigatorPanelOpen(false);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useUIStore.getState().setPromptNavigatorPanelOpen(false);
    dom.restore();
  });

  test('more than 20 prompts shows a focused search input and filters the list', async () => {
    const turns = makeTurns(21);
    await renderRail(turns, () => undefined);
    await openFromKeyboard();

    const field = input();
    expect(field).not.toBeNull();
    expect(field?.getAttribute('placeholder')).toBe('Search prompts...');
    expect(document.activeElement).toBe(field);
    expect(options()).toHaveLength(21);

    await type('needle');

    expect(optionTexts()).toEqual(['the needle prompt']);
    expect(dom.container.textContent).not.toContain('No matching prompts');
  });

  test('20 or fewer prompts renders no search input', async () => {
    const turns = makeTurns(20);
    await renderRail(turns, () => undefined);
    await openFromKeyboard();

    expect(input()).toBeNull();
    expect(options()).toHaveLength(20);
    expect(document.activeElement).toBe(listbox());
  });

  test('keyboard flow moves the highlight over filtered rows, Enter selects, and closing resets the query', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    await renderRail(turns, (turnId) => selected.push(turnId));
    await openFromKeyboard();

    const field = input();
    if (!field) throw new Error('Expected the search input');
    expect(field.getAttribute('role')).toBe('combobox');
    expect(field.getAttribute('aria-expanded')).toBe('true');
    expect(field.getAttribute('aria-autocomplete')).toBe('list');
    expect(field.getAttribute('aria-controls')).toBe(listbox()?.id);

    await type('prompt');
    expect(options()).toHaveLength(21);
    expect(activeDescendant()).toBe('prompt-navigator-row-t0');
    expect(field.getAttribute('aria-activedescendant')).toBe('prompt-navigator-row-t0');

    await press(field, 'ArrowDown');
    expect(activeDescendant()).toBe('prompt-navigator-row-t1');
    expect(field.getAttribute('aria-activedescendant')).toBe('prompt-navigator-row-t1');
    expect(field.value).toBe('prompt');

    await press(field, 'ArrowUp');
    await press(field, 'ArrowUp');
    expect(activeDescendant()).toBe('prompt-navigator-row-t0');

    await type('');
    expect(options()).toHaveLength(21);
    expect(activeDescendant()).toBeNull();

    await press(field, 'ArrowUp');
    expect(activeDescendant()).toBe('prompt-navigator-row-t19');
    expect(document.getElementById('prompt-navigator-row-t19')?.getAttribute('role')).toBe('option');

    await type('needle');
    await press(field, 'Enter');
    expect(selected).toEqual(['t5']);
    expect(useUIStore.getState().isPromptNavigatorPanelOpen).toBe(false);
    expect(input()).toBeNull();

    await openFromKeyboard();
    expect(options()).toHaveLength(21);
    expect(input()?.value).toBe('');
  });

  test('closing through the store resets the query and highlight for the next open', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    await renderRail(turns, (turnId) => selected.push(turnId));
    await openFromKeyboard();

    await type('needle');
    expect(options()).toHaveLength(1);
    expect(activeDescendant()).toBe('prompt-navigator-row-t5');

    await act(async () => useUIStore.getState().setPromptNavigatorPanelOpen(false));
    await openFromKeyboard();
    expect(options()).toHaveLength(21);
    expect(input()?.value).toBe('');
    expect(activeDescendant()).toBe('prompt-navigator-row-t20');

    const field = input();
    if (!field) throw new Error('Expected the search input');
    await press(field, 'Enter');
    expect(selected).toEqual(['t20']);
  });

  test('hover-open does not focus the input and the list still handles keys', async () => {
    const turns = makeTurns(21);
    await renderRail(turns, () => undefined);

    const indicator = dom.container.querySelector('button[aria-haspopup="listbox"]');
    if (!(indicator instanceof HTMLElement)) throw new Error('Expected the tick indicator');
    await act(async () => {
      indicator.click();
    });

    const field = input();
    expect(field).not.toBeNull();
    expect(document.activeElement).not.toBe(field);
    expect(activeDescendant()).toBeNull();

    const list = listbox();
    if (!list) throw new Error('Expected the listbox');
    await press(list, 'ArrowUp');
    expect(activeDescendant()).toBe('prompt-navigator-row-t19');
  });

  test('a query with no matches shows the empty row and keys do nothing', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    await renderRail(turns, (turnId) => selected.push(turnId));
    await openFromKeyboard();

    await type('zzz-no-match');
    expect(dom.container.textContent).toContain('No matching prompts');
    expect(options()).toHaveLength(0);

    const field = input();
    if (!field) throw new Error('Expected the search input');
    await press(field, 'ArrowDown');
    await press(field, 'Enter');
    expect(selected).toEqual([]);
    expect(useUIStore.getState().isPromptNavigatorPanelOpen).toBe(true);

    await press(field, 'Escape');
    expect(useUIStore.getState().isPromptNavigatorPanelOpen).toBe(false);

    await openFromKeyboard();
    expect(options()).toHaveLength(21);
  });

  test('Ctrl+N and Ctrl+P in the search field move the highlight one row per press', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    await renderRail(turns, (turnId) => selected.push(turnId));
    await openFromKeyboard();

    const field = input();
    if (!field) throw new Error('Expected the search input');
    await type('prompt');
    expect(activeDescendant()).toBe('prompt-navigator-row-t0');

    await press(field, 'n', { ctrlKey: true, code: 'KeyN' });
    expect(activeDescendant()).toBe('prompt-navigator-row-t1');
    expect(document.getElementById('prompt-navigator-row-t1')).not.toBeNull();
    await press(field, 'n', { ctrlKey: true, code: 'KeyN' });
    expect(activeDescendant()).toBe('prompt-navigator-row-t2');
    await press(field, 'p', { ctrlKey: true, code: 'KeyP' });
    expect(activeDescendant()).toBe('prompt-navigator-row-t1');
    expect(field.value).toBe('prompt');
    expect(document.activeElement).toBe(field);

    await press(field, 'Enter');
    expect(selected).toEqual(['t1']);
  });

  test('Enter that confirms IME composition in the search field selects nothing', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    await renderRail(turns, (turnId) => selected.push(turnId));
    await openFromKeyboard();

    const field = input();
    if (!field) throw new Error('Expected the search input');
    await type('needle');
    await press(field, 'Enter', { isComposing: true });
    await press(field, 'Enter', { keyCode: 229 });
    expect(selected).toEqual([]);
    expect(useUIStore.getState().isPromptNavigatorPanelOpen).toBe(true);

    await press(field, 'Enter');
    expect(selected).toEqual(['t5']);
  });

  test('loading earlier prompts during a search keeps the highlighted prompt', async () => {
    const turns = makeTurns(21);
    const selected: string[] = [];
    const onSelect = (turnId: string) => selected.push(turnId);
    await renderRail(turns, onSelect);
    await openFromKeyboard();

    const field = input();
    if (!field) throw new Error('Expected the search input');
    await type('prompt');
    await press(field, 'ArrowDown');
    await press(field, 'ArrowDown');
    expect(activeDescendant()).toBe('prompt-navigator-row-t2');

    const earlier: Turn[] = [{ turnId: 'e0', text: 'an earlier prompt' }, { turnId: 'e1', text: 'unrelated' }];
    await renderRail([...earlier, ...turns], onSelect);
    expect(optionTexts()[0]).toBe('an earlier prompt');
    expect(activeDescendant()).toBe('prompt-navigator-row-t2');

    await press(field, 'Enter');
    expect(selected).toEqual(['t2']);
  });
});
