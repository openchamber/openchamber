import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

// React reads the DOM once when react-dom loads (input-event support among it),
// so the globals go in before react-dom and the components that import it.
const browser = new Window({ url: 'http://localhost' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  Node: browser.Node,
  Event: browser.Event,
  CustomEvent: browser.CustomEvent,
  MouseEvent: browser.MouseEvent,
  InputEvent: browser.InputEvent,
  KeyboardEvent: browser.KeyboardEvent,
  ResizeObserver: browser.ResizeObserver,
  MutationObserver: browser.MutationObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { value, configurable: true });
}
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { TooltipProvider } = await import('@/components/ui/tooltip');
const { SidebarHeader } = await import('./SidebarHeader');
const { closeSectionsManager, useSidebarSectionsUiStore } = await import('../sections/sectionActions');
const { useSessionDisplayStore } = await import('@/stores/useSessionDisplayStore');
const { applyNodeMarks, parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
const { useUIStore } = await import('@/stores/useUIStore');

type HeaderProps = React.ComponentProps<typeof SidebarHeader>;

const baseProps: HeaderProps = {
  hideDirectoryControls: false,
  showProjectDisplayControls: true,
  showSectionControls: true,
  showPagesSection: true,
  headerActionIconClass: 'h-4.5 w-4.5',
  headerActionButtonClass: 'inline-flex h-6 w-6',
  closeSessionSearch: () => undefined,
  sessionSearchInputRef: React.createRef<HTMLInputElement | null>(),
  sessionSearchQuery: '',
  setSessionSearchQuery: () => undefined,
  searchScope: 'everything',
  setSearchScope: () => undefined,
  searchStatus: { kind: 'idle' },
  searchMatchCount: null,
  collapseAll: () => undefined,
  expandAll: () => undefined,
};

function StatefulHeader({ initialQuery = '', ...props }: HeaderProps & { initialQuery?: string }) {
  const [query, setQuery] = React.useState(initialQuery);
  return <SidebarHeader {...props} sessionSearchQuery={query} setSessionSearchQuery={setQuery} />;
}

let host: HTMLDivElement;
let root: Root;

const render = (node: React.ReactNode) => act(async () => root.render(<I18nProvider><TooltipProvider>{node}</TooltipProvider></I18nProvider>));
const input = () => document.querySelector('input')!;
const buttonLabels = () => [...document.querySelectorAll('button')].map((button) => button.getAttribute('aria-label'));
const searchInTrigger = () => document.querySelector<HTMLButtonElement>('[data-search-in-trigger]');
const menuItems = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map((item) => item.textContent?.trim());
const type = async (text: string) => {
  const setValue = Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')!.set!;
  await act(async () => {
    setValue.call(input(), text);
    input().dispatchEvent(new InputEvent('input', { bubbles: true }));
  });
};
const press = (key: string) => act(async () => {
  input().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
});

beforeEach(() => {
  closeSectionsManager();
  useUIStore.setState({ messageSearchEnabled: true });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  useNodesStore.getState().resetForRuntimeSwitch();
  useSessionDisplayStore.setState({ showOtherMachines: true });
  host.remove();
});

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

describe('SidebarHeader', () => {
  test('the search field leads the row, then Customize sections and the display menu, with no shortcut hint', async () => {
    await render(<SidebarHeader {...baseProps} />);

    expect(document.querySelectorAll('input')).toHaveLength(1);
    expect(input().getAttribute('aria-label')).toBe('Search sessions');
    expect(buttonLabels()).toEqual(['Customize sections', 'Display mode']);
    const customize = document.querySelector('[aria-label="Customize sections"]');
    expect(customize ? Boolean(input().compareDocumentPosition(customize) & 4) : false).toBe(true);
    expect(document.querySelector('[data-session-search-input]')?.textContent).toBe('');
  });

  test('Customize sections opens the manager in one click, and is absent where the manager is', async () => {
    await render(<SidebarHeader {...baseProps} />);
    const customize = document.querySelector<HTMLButtonElement>('[aria-label="Customize sections"]');
    await act(async () => { customize?.click(); });
    expect(useSidebarSectionsUiStore.getState().managerOpen).toBe(true);
    closeSectionsManager();

    await render(<SidebarHeader {...baseProps} showSectionControls={false} />);
    expect(buttonLabels()).toEqual(['Display mode']);
  });

  test('the display menu holds the list controls, without the pages or Customize sections', async () => {
    await render(<SidebarHeader {...baseProps} />);
    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Display mode"]');
    await act(async () => { trigger?.click(); });
    const items = menuItems();
    expect(items[0]).toBe('Select sessions');
    expect(items).toContain('Collapse all');
    expect(items).toContain('Mark all as read');
    expect(items).not.toContain('Show other machines');
    for (const page of ['Issues and PRs', 'Scheduled tasks', 'Archive', 'Stats', 'Overview']) expect(items).not.toContain(page);
    expect(items.some((item) => item?.startsWith('Customize sections'))).toBe(false);
  });

  test('worktree sessions are grouped until the display menu ungroups them, and worktree naming stays a separate choice', async () => {
    const initial = useSessionDisplayStore.getState();
    const entry = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === label);
    try {
      expect(initial.groupWorktreeSessions).toBe(true);
      await render(<SidebarHeader {...baseProps} />);
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Display mode"]')?.click());
      await act(async () => entry('Group sessions in worktrees')?.click());
      expect(useSessionDisplayStore.getState()).toMatchObject({ groupWorktreeSessions: false, worktreeNameByBranch: initial.worktreeNameByBranch });
    } finally {
      await act(async () => useSessionDisplayStore.setState(initial));
    }
  });

  test('empty worktrees are shown until the display menu hides them, and grouping stays a separate choice', async () => {
    const initial = useSessionDisplayStore.getState();
    const entry = (label: string) => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === label);
    try {
      expect(initial.showEmptyWorktrees).toBe(true);
      await render(<SidebarHeader {...baseProps} />);
      await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Display mode"]')?.click());
      await act(async () => entry('Show empty worktrees')?.click());
      expect(useSessionDisplayStore.getState()).toMatchObject({ showEmptyWorktrees: false, groupWorktreeSessions: initial.groupWorktreeSessions });
    } finally {
      await act(async () => useSessionDisplayStore.setState(initial));
    }
  });

  test('When a hidden machine is offline then the display menu should still offer to show it', async () => {
    applyNodeMarks(parseNodeMarks([{ id: 'a1b2c3d4e5f6', state: 'stale', reach: 'unreachable' }]));
    useSessionDisplayStore.setState({ showOtherMachines: false });
    await render(<SidebarHeader {...baseProps} />);

    const trigger = document.querySelector<HTMLButtonElement>('[aria-label="Display mode"]');
    await act(async () => { trigger?.click(); });

    expect(menuItems()).toContain('Show other machines');
    expect(menuItems()).toContain('Separate by machine');
  });

  test('the field shows its own controls only while there is text', async () => {
    await render(<SidebarHeader {...baseProps} searchStatus={{ kind: 'loading' }} />);
    expect(searchInTrigger()).toBeNull();
    expect(document.querySelector('[data-search-status]')).toBeNull();
    expect(document.querySelector('[aria-label="Clear search"]')).toBeNull();

    await render(<SidebarHeader {...baseProps} sessionSearchQuery="token" searchStatus={{ kind: 'loading' }} />);
    expect(searchInTrigger()).not.toBeNull();
    // A search under way shows no mark: it would only flicker while typing.
    expect(document.querySelector('[data-search-status]')).toBeNull();
    expect(document.querySelector('[aria-label="Clear search"]')).not.toBeNull();
    // The field's own controls sit inside it; the list controls follow the field.
    expect(buttonLabels().slice(-2)).toEqual(['Customize sections', 'Display mode']);
    expect(document.querySelector('[data-session-search-input]')?.contains(searchInTrigger())).toBe(true);

    await render(<SidebarHeader {...baseProps} searchStatus={{ kind: 'loading' }} />);
    expect(searchInTrigger()).toBeNull();
    expect(document.querySelector('[data-search-status]')).toBeNull();
  });

  test('a search that went fine shows no status mark, a failed one shows the error', async () => {
    await render(<SidebarHeader {...baseProps} sessionSearchQuery="token" searchStatus={{ kind: 'ready', indexing: null, lifecycleComplete: true, hasMore: false }} />);
    expect(document.querySelector('[data-search-status]')).toBeNull();

    await render(<SidebarHeader {...baseProps} sessionSearchQuery="token" searchStatus={{ kind: 'failed' }} />);
    expect(document.querySelector('[data-search-status]')?.getAttribute('data-search-status')).toBe('error');
  });

  test('the menu in the field names where the search looks and picks another place', async () => {
    const picked: string[] = [];
    await render(<SidebarHeader {...baseProps} sessionSearchQuery="token" searchScope="titles" setSearchScope={(scope) => picked.push(scope)} />);
    expect(searchInTrigger()?.getAttribute('aria-label')).toContain('Titles');

    await act(async () => searchInTrigger()!.click());
    const options = [...document.querySelectorAll<HTMLElement>('[data-search-in-option]')];
    expect(options.map((option) => option.getAttribute('data-search-in-option'))).toEqual(['everything', 'titles', 'user', 'assistant']);
    await act(async () => options[2]!.click());
    expect(picked).toEqual(['user']);
  });

  for (const query of ['token', 'another topic']) test(`save as section seeds the search words from ${query}`, async () => {
    let closed = 0;
    await render(<SidebarHeader {...baseProps} sessionSearchQuery={query} closeSessionSearch={() => { closed += 1; }} />);
    expect(input().value).toBe(query);
    const savedSections = useSessionDisplayStore.getState().sections;
    await act(async () => searchInTrigger()!.click());
    const save = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) => item.textContent?.trim() === 'Save as section');
    expect(save).toBeDefined();
    await act(async () => {
      save!.click();
      const editor = useSidebarSectionsUiStore.getState();
      expect(editor.managerOpen).toBe(true);
      expect(editor.draftIsNew).toBe(true);
      expect(editor.draft?.name).toBe(query);
      expect(editor.draft?.filter.text).toEqual([query]);
      expect(useSessionDisplayStore.getState().sections).toBe(savedSections);
      closeSectionsManager();
    });
    expect(closed).toBe(1);
  });

  test('an id lookup cannot seed a section', async () => {
    await render(<SidebarHeader {...baseProps} sessionSearchQuery="ses_123" />);
    await act(async () => searchInTrigger()!.click());
    expect(document.querySelectorAll('[data-search-in-option]').length).toBeGreaterThan(0);
    expect(menuItems()).not.toContain('Save as section');
    expect(useSidebarSectionsUiStore.getState().draft).toBeNull();
  });

  test('with only titles to search the menu is the search actions, and gone when there are none', async () => {
    useUIStore.setState({ messageSearchEnabled: false });
    await render(<SidebarHeader {...baseProps} sessionSearchQuery="token" />);
    await act(async () => searchInTrigger()!.click());
    expect(document.querySelectorAll('[data-search-in-option]')).toHaveLength(0);
    expect(menuItems()).toEqual(['Save as section']);

    await render(<SidebarHeader {...baseProps} sessionSearchQuery="ses_123" />);
    expect(searchInTrigger()).toBeNull();
  });

  test('the clear button and Escape empty the field; Escape on an empty field drops the search', async () => {
    let closed = 0;
    await render(<StatefulHeader {...baseProps} initialQuery="draft" closeSessionSearch={() => { closed += 1; }} />);
    expect(input().value).toBe('draft');

    await act(async () => document.querySelector<HTMLButtonElement>('[aria-label="Clear search"]')!.click());
    expect(input().value).toBe('');
    expect(searchInTrigger()).toBeNull();

    await type('again');
    await press('Enter');
    expect(searchInTrigger()).not.toBeNull();
    await press('Escape');
    expect(input().value).toBe('');
    expect(closed).toBe(0);

    await press('Escape');
    expect(closed).toBe(1);
  });

  test('the compact header is the search field alone, with the match count inside it', async () => {
    await render(<SidebarHeader {...baseProps} hideDirectoryControls />);
    expect(document.querySelectorAll('input')).toHaveLength(1);
    expect(input().getAttribute('placeholder')).toBe('Search sessions...');
    expect(buttonLabels()).toEqual([]);

    const field = () => document.querySelector('[data-session-search-input]')!;
    for (const [count, label] of [[0, '0 matches'], [1, '1 match'], [3, '3 matches']] as const) {
      await render(<SidebarHeader {...baseProps} hideDirectoryControls sessionSearchQuery="token" searchMatchCount={count} />);
      expect(field().querySelector(`[aria-label="${label}"]`)?.textContent).toBe(String(count));
    }
    // A total not known yet shows no number.
    await render(<SidebarHeader {...baseProps} hideDirectoryControls sessionSearchQuery="token" searchMatchCount={null} />);
    expect(field().querySelector('[aria-label$="matches"]')).toBeNull();
    expect(searchInTrigger()).not.toBeNull();
  });
});
