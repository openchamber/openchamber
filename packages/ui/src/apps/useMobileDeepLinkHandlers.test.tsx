import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';

test('"Open session" on a toast uncovers the chat, and keeps a workspace panel that sits beside it', async () => {
  const dom = installDom();
  const { useMobileDeepLinkHandlers } = await import('./useMobileDeepLinkHandlers');
  const { openSessionFromToast, setSessionOpener } = await import('@/sync/session-navigation');
  const root = createRoot(document.createElement('div'));
  const calls: string[] = [];
  const record = (name: string) => () => { calls.push(name); };
  function Shell({ workspaceAsPanel }: { workspaceAsPanel: boolean }) {
    useMobileDeepLinkHandlers({
      isTabletLayout: workspaceAsPanel,
      workspaceAsPanel,
      setSidebarOpen: record('sidebar'),
      setSessionsSheetOpen: (open) => { calls.push(`sessions sheet ${open}`); },
      setWorkspaceTab: record('workspace tab'),
      setWorkspaceOpen: record('workspace open'),
      setOpenReceivedPage: record('close received page'),
      openSurface: record('open surface'),
      openFilesSurface: record('open files'),
      openChangesSurface: record('open changes'),
      openSettingsSurface: record('open settings'),
      closeSurface: record('close surface'),
      closeGuestPage: record('close guest page'),
      closeWorkspace: record('close workspace'),
    });
    return null;
  }
  try {
    setSessionOpener((sessionId) => { calls.push(`open ${sessionId}`); });
    const covering = ['close received page', 'close surface', 'sessions sheet false', 'close guest page'];

    await act(async () => root.render(<Shell workspaceAsPanel={false} />));
    await act(async () => openSessionFromToast('ses_phone', '/project'));
    expect([...calls].sort()).toEqual([...covering, 'close workspace', 'open ses_phone'].sort());

    calls.length = 0;
    await act(async () => root.render(<Shell workspaceAsPanel />));
    await act(async () => openSessionFromToast('ses_tablet', '/project'));
    expect([...calls].sort()).toEqual([...covering, 'open ses_tablet'].sort());

    calls.length = 0;
    await act(async () => root.unmount());
    openSessionFromToast('ses_later', '/project');
    expect(calls).toEqual(['open ses_later']);
  } finally {
    setSessionOpener(null);
    await dom.restore();
  }
});
