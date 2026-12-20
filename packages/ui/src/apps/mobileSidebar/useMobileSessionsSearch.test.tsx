import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { focusSidebarSection, useSidebarSectionsUiStore } from '@/components/session/sidebar/sections/sectionActions';
import { useMobileSessionsSearch } from './useMobileSessionsSearch';

let win: Window;
let root: Root;
let host: HTMLElement;
let search: ReturnType<typeof useMobileSessionsSearch>;
let editingOrder = false;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

const stopEditingOrder = () => {
  editingOrder = false;
};

const Probe = () => {
  search = useMobileSessionsSearch(stopEditingOrder);
  return null;
};

beforeEach(async () => {
  useSidebarSectionsUiStore.setState({ focus: null });
  editingOrder = false;
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
    Event: win.Event, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => root.render(<Probe />));
});

afterEach(async () => {
  await act(async () => root.unmount());
  useSidebarSectionsUiStore.setState({ focus: null });
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('the attention link on an open list with a search typed and the project order in edit shows the focused list', async () => {
  await act(async () => {
    search.setSearchOpen(true);
    search.setSearchText('deploy');
  });
  editingOrder = true;

  await act(async () => focusSidebarSection('attention'));

  expect(search.searchText).toBe('');
  expect(search.searchOpen).toBe(false);
  expect(editingOrder).toBe(false);
  expect(useSidebarSectionsUiStore.getState().focus?.filter).toBe('attention');
});

test('the attention link again on an already focused list still clears a search typed since', async () => {
  await act(async () => focusSidebarSection('attention'));
  await act(async () => search.setSearchOpen(true));
  await act(async () => focusSidebarSection('attention'));
  expect(search.searchOpen).toBe(false);
});

test('a search started on a focused list drops the focus and its chip', async () => {
  await act(async () => focusSidebarSection('attention'));
  await act(async () => search.setSearchText('d'));
  expect(useSidebarSectionsUiStore.getState().focus).toBeNull();
  expect(search.searchText).toBe('d');
});

test('clearing an empty search leaves the focus alone', async () => {
  await act(async () => focusSidebarSection('attention'));
  await act(async () => search.clearSearchText());
  expect(useSidebarSectionsUiStore.getState().focus).not.toBeNull();
});
