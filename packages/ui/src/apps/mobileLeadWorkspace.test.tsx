import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';

test('Open overview in compact mobile chat uses the same drawer as Workflows', async () => {
  const dom = installDom(async () => Response.json([]));
  const { ParityProviders } = await import('@/components/chat/engine/native/testing/ParityProviders');
  const { LeadDigestRow } = await import('@/components/chat/column/LeadDigestRow');
  const { MobileWorkspaceDrawer } = await import('./MobileWorkspaceDrawer');
  const { useMobileWorkspaceTab } = await import('./useMobileWorkspaceTab');
  const { connectMobileWorkspaceOpener, MobileWorkspaceContext } = await import('@/lib/mobileWorkspaceTabs');
  const { useUIStore } = await import('@/stores/useUIStore');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { getSyncChildStores } = await import('@/sync/sync-refs');
  const { useProjectsStore } = await import('@/stores/useProjectsStore');
  const previousUi = useUIStore.getState();
  const previousSession = useSessionUIStore.getState();
  const directory = '/mobile-lead';
  const sessionId = 'ses_mobile_lead';
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  function Shell() {
    const [open, setOpen] = React.useState(false);
    const { workspaceTab: tab, setWorkspaceTab: setTab, lead } = useMobileWorkspaceTab(setOpen);
    React.useEffect(() => connectMobileWorkspaceOpener((request) => {
      setTab(request.tab);
      setOpen(true);
    }), [setTab]);
    return (
      <MobileWorkspaceContext.Provider value={open ? tab : null}>
        <LeadDigestRow compact sessionId={sessionId} directory={directory} />
        {open ? <MobileWorkspaceDrawer open lead={lead} tab={tab} onTabChange={setTab} onClose={() => setOpen(false)}
          registerPreviewBackHandler={() => {}} pendingChangesDiff={null} pendingChangesCommit={null}
          onOpenPlan={() => {}} onOpenReceivedPage={() => {}} /> : null}
      </MobileWorkspaceContext.Provider>
    );
  }
  try {
    useUIStore.setState({ isMobile: true, agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useProjectsStore.setState({ projects: [{ id: 'mobile', path: directory }] });
    useSessionUIStore.setState({ currentSessionId: sessionId, currentSessionDirectory: directory });
    await act(async () => root.render(<ParityProviders sessionId={sessionId} directory={directory}><Shell /></ParityProviders>));
    const store = getSyncChildStores().ensureChild(directory, { bootstrap: false });
    await act(async () => store.setState({ session: [{
      id: sessionId, directory, projectID: 'mobile', title: 'Release', time: { created: 1, updated: 1 },
      metadata: { openchamber: { lead: { at: 1 } } },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }] }));
    const click = async (selector: string) => {
      const button = document.querySelector<HTMLButtonElement>(selector);
      if (!button) throw new Error(`Missing ${selector}`);
      await act(async () => button.click());
    };
    await click('[data-lead-digest]');
    expect(document.querySelector('[data-slot="dialog-content"]')).toBeNull();
    expect(document.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toContain('Overview');
    await click('[role="tab"][aria-label="Workflows"]');
    expect(document.querySelector('[data-workflows-panel]')).not.toBeNull();
    await click('[role="tab"][aria-label="Overview"]');
    expect(document.querySelector('[data-lead-settings]')).not.toBeNull();
    expect(document.querySelector('[data-lead-digest]')?.getAttribute('aria-expanded')).toBe('true');
  } finally {
    await act(async () => root.unmount());
    useUIStore.setState(previousUi);
    useSessionUIStore.setState(previousSession);
    await dom.restore();
  }
});
