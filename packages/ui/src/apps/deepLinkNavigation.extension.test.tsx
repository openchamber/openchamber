import { afterEach, beforeEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';

import { cancelGuestPageLeave, clearGuestPageDirty, confirmGuestPageLeave, runAfterGuestPageLeave, setGuestPageDirty, useGuestPageDirtyStore } from '@/lib/guests/page-dirty';
import { useGuestsStore } from '@/lib/guests/store';
import type { InstalledGuest } from '@/lib/guests/types';
import { connectMobileWorkspaceOpener, type MobileWorkspaceTab } from '@/lib/mobileWorkspaceTabs';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { useUIStore } from '@/stores/useUIStore';

import { openDeepLinkUrl, useDeepLinkSource } from './deepLinkNavigation';
import { useMobileDeepLinkHandlers } from './useMobileDeepLinkHandlers';

const ignore = () => {};
const pageMounts: string[] = [];

const Page: React.FC<{ id: string }> = ({ id }) => {
  React.useEffect(() => { pageMounts.push(id); }, [id]);
  return <p data-page={id} />;
};

const Shell = () => {
  const [settings, setSettings] = React.useState(true);
  const [workspace, setWorkspace] = React.useState<MobileWorkspaceTab | null>(null);
  const [tab, setWorkspaceTab] = React.useState<MobileWorkspaceTab>('status');
  const setWorkspaceOpen = React.useCallback((open: boolean) => setWorkspace(open ? tab : null), [tab]);
  const closeWorkspace = React.useCallback(() => setWorkspace(null), []);
  const closeSurface = React.useCallback(() => setSettings(false), []);
  const closeGuestPage = React.useCallback(() => useUIStore.getState().setOpenGuestPage(null), []);
  const pageId = useUIStore((state) => state.openGuestPageId);
  React.useEffect(() => connectMobileWorkspaceOpener((request, revalidate) => runAfterGuestPageLeave(() => {
    closeGuestPage();
    setWorkspace(request.tab);
    return true;
  }, revalidate)), [closeGuestPage]);
  useMobileDeepLinkHandlers({
    isTabletLayout: false, workspaceAsPanel: false, setSidebarOpen: ignore, setSessionsSheetOpen: ignore, setWorkspaceTab, setWorkspaceOpen,
    setOpenReceivedPage: ignore, openSurface: ignore, openFilesSurface: ignore, openChangesSurface: ignore,
    openSettingsSurface: ignore, closeSurface, closeGuestPage, closeWorkspace,
  });
  useDeepLinkSource('initialized');
  return <main data-settings={settings} data-workspace={workspace}>{pageId ? <Page key={pageId} id={pageId} /> : null}</main>;
};

const guest = (id: string, fields: Partial<InstalledGuest> = {}): InstalledGuest => ({
  id, name: id, icon: 'notification-3', enabled: true, pageEntry: 'page/index.html', pageMobile: true,
  capabilities: { requested: ['notify'], granted: ['notify'] }, ...fields,
});

const originals = new Map<string, PropertyDescriptor | undefined>();
const token = Symbol('dirty');
let dom: Window;
let root: Root;
let host: HTMLElement;

beforeEach(async () => {
  dom = new Window({ url: 'http://localhost/mobile.html' });
  for (const [key, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, Event: dom.Event, CustomEvent: dom.CustomEvent,
    Element: dom.Element, HTMLElement: dom.HTMLElement, KeyboardEvent: dom.KeyboardEvent, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, value });
  }
  window.__OPENCHAMBER_SURFACE__ = 'mobile';
  const runtimeKey = getRuntimeKey();
  useGuestsStore.getState().resetForRuntimeSwitch(runtimeKey);
  useGuestsStore.getState().replaceCatalog([
    guest('dirty-page'), guest('other-page'), guest('paused', { enabled: false }), guest('scoped', { folders: ['/elsewhere'] }),
    guest('desktop-only', { pageMobile: undefined }), guest('panel-only', { pageEntry: undefined, entry: 'panel/index.html', entryMobile: true }),
  ], runtimeKey);
  useUIStore.setState({ openGuestPageId: 'dirty-page' });
  setGuestPageDirty(token, { guestId: 'dirty-page', runtimeKey, dirty: true });
  pageMounts.length = 0;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<Shell />));
});

afterEach(async () => {
  cancelGuestPageLeave();
  clearGuestPageDirty(token);
  await act(async () => root.unmount());
  useUIStore.setState({ openGuestPageId: null });
  useGuestsStore.getState().resetForRuntimeSwitch(getRuntimeKey());
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
  originals.clear();
  await dom.happyDOM.close();
});

const tap = (id: string) => act(async () => { openDeepLinkUrl(`openchamber://extension/${id}`); });
const screen = () => {
  const main = host.querySelector('main');
  return { settings: main?.getAttribute('data-settings'), workspace: main?.getAttribute('data-workspace'), page: useUIStore.getState().openGuestPageId };
};
const untouched = { settings: 'true', workspace: null, page: 'dirty-page' };

test('a tap for an extension that cannot open on this phone leaves the unsaved page and Settings alone', async () => {
  for (const id of ['removed', 'paused', 'scoped', 'desktop-only']) {
    await tap(id);
    expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
    expect(screen()).toEqual(untouched);
  }
});

test('a tap for the page already open uncovers it without asking or loading it again', async () => {
  await tap('dirty-page');
  expect(useGuestPageDirtyStore.getState().pendingLeave).toBeNull();
  expect(screen()).toEqual({ ...untouched, settings: 'false' });
  expect(pageMounts).toEqual(['dirty-page']);
});

test('a tap for another extension closes Settings and the page only after Leave', async () => {
  await tap('other-page');
  expect(screen()).toEqual(untouched);
  await act(async () => cancelGuestPageLeave());
  expect(screen()).toEqual(untouched);

  await tap('other-page');
  await act(async () => confirmGuestPageLeave());
  expect(screen()).toEqual({ settings: 'false', workspace: null, page: 'other-page' });
});

test('an extension removed while the user decides keeps the page after Leave', async () => {
  await tap('other-page');
  await act(async () => useGuestsStore.getState().replaceCatalog([guest('dirty-page')], getRuntimeKey()));
  await act(async () => confirmGuestPageLeave());
  expect(screen()).toEqual(untouched);
});

test('a tap for a panel extension opens its workspace tab after Leave', async () => {
  await tap('panel-only');
  expect(screen()).toEqual(untouched);
  await act(async () => confirmGuestPageLeave());
  expect(screen()).toEqual({ settings: 'false', workspace: 'plugin:panel-only', page: null });
});
