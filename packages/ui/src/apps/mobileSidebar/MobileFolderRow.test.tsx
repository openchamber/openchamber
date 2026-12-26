import { afterEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { I18nProvider } from '@/lib/i18n';
import { applyGlobalSessionStatusEvent, replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import type { SessionNode } from '@/components/session/sidebar/types';
import { MOBILE_TREE_GEOMETRY } from './mobileSidebarGeometry';

const { MobileFolderRow } = await import('./MobileSectionRows');

const descriptors = new Map<string, PropertyDescriptor | undefined>();

afterEach(() => {
  replaceGlobalSessionStatusById(new Map());
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('a folded folder shows that a session inside it is running', async () => {
  const win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  const node: SessionNode = {
    session: {
      id: 'ses_filed', projectID: 'project-a', title: 'ses_filed', directory: '/trees/app', cost: 0,
      tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
      time: { created: 1, updated: 1 },
    },
    children: [],
    worktree: null,
  };
  const row: React.ComponentProps<typeof MobileFolderRow>['row'] = {
    kind: 'folder-header', key: 'folder', estimateSize: 40, depth: 0,
    group: { id: 'group', label: 'group', branch: null, description: null, isMain: false, worktree: null, directory: '/trees/app', sessions: [node] },
    folder: { id: 'folder-a', name: 'Later', sessionIds: ['ses_filed'], createdAt: 1 },
    displayName: 'Later', scopeKey: '/trees/app', scopeDirectory: '/trees/app', ownerKey: null,
    nodes: [node], activityNodes: [node], projectId: 'project-a', archived: false, collapsed: true, empty: false,
    deleteSessions: [], subFolderCount: 0, memberCount: 1, dropEnabled: false, mixed: false,
  };
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  await act(async () => root.render(<I18nProvider><MobileFolderRow row={row} geometry={MOBILE_TREE_GEOMETRY} /></I18nProvider>));
  const running = () => host.querySelector('[data-session-activity-indicator="running"]');
  expect(running()).toBeNull();

  await act(async () => applyGlobalSessionStatusEvent('/trees/app', {
    type: 'session.status',
    properties: { sessionID: 'ses_filed', status: { type: 'busy' } },
  }));
  expect(running()).not.toBeNull();

  await act(async () => root.unmount());
  await win.happyDOM.close();
});
