import { afterEach, describe, expect, test } from 'bun:test';

import { useProjectsStore } from '@/stores/useProjectsStore';
import { useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { contextWindowRuntimeKey } from '@/lib/contextWindow/runtime';
import { useContextWindowStore } from '@/lib/contextWindow/store';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { guestPanelInstallationKey, guestPanelItemOwner, useGuestItemStore } from './item-store';
import { openDetachedGuestSurface, openGuestSurface } from './open-surface';
import { useGuestsStore } from './store';
import type { InstalledGuest } from './types';

describe('openGuestSurface', () => {
  afterEach(() => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: false, agentWorkflowToolEnabled: false, contextPanelByDirectory: {} });
  });

  test('cannot open Workflows on a runtime without workflows', () => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: false, agentWorkflowToolEnabled: true });
    expect(openGuestSurface({ mode: 'workflows', directory: '/repo', supported: true })).toEqual({
      ok: false,
      code: 'UNSUPPORTED',
      message: 'That surface cannot open here.',
    });
    expect(useUIStore.getState().contextPanelByDirectory['/repo']).toBeUndefined();
  });

  for (const agentWorkflowToolEnabled of [true, false]) {
    test(`opens the available Workflows panel with the tool ${agentWorkflowToolEnabled ? 'on' : 'off'}`, () => {
      useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled });
      expect(openGuestSurface({ mode: 'workflows', directory: '/repo', supported: true })).toEqual({ ok: true });
      expect(useUIStore.getState().contextPanelByDirectory['/repo']?.tabs.some((tab) => tab.mode === 'workflows')).toBe(true);
    });
  }

  test('closes an open Workflows tab when the workflow tool is turned off', () => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    expect(openGuestSurface({ mode: 'workflows', directory: '/repo', supported: true })).toEqual({ ok: true });
    useUIStore.getState().setAgentWorkflowToolEnabled(false);
    expect(useUIStore.getState().contextPanelByDirectory['/repo']?.tabs.some((tab) => tab.mode === 'workflows')).toBe(false);
  });

  test('selects the requested Project Knowledge tab on an already open panel', () => {
    const previous = useUIStore.getState().projectContextTab;
    const { projects, activeProjectId } = useProjectsStore.getState();
    const sessionDirectory = useSessionUIStore.getState().currentSessionDirectory;
    useProjectsStore.setState({ projects: [{ id: 'project', path: '/repo' }], activeProjectId: 'project' });
    useSessionUIStore.setState({ currentSessionDirectory: '/repo' });
    const request = { mode: 'notes', directory: '/repo', supported: true } as const;
    try {
      expect(openGuestSurface({ ...request, options: { tab: 'todos' } })).toEqual({ ok: true });
      expect(useUIStore.getState().projectContextTab).toBe('todos');

      expect(openGuestSurface({ ...request, options: { tab: 'plans' } })).toEqual({ ok: true });
      expect(openGuestSurface(request)).toEqual({ ok: true });
      expect(useUIStore.getState().projectContextTab).toBe('plans');
    } finally {
      useUIStore.setState({ projectContextTab: previous });
      useProjectsStore.setState({ projects, activeProjectId });
      useSessionUIStore.setState({ currentSessionDirectory: sessionDirectory });
    }
  });

  test('a detached panel waits for its catalog before delivering to the matching installation', async () => {
    const guest: InstalledGuest = {
      id: 'tasks', name: 'Tasks', icon: 'window', entry: 'panel.html', source: 'path',
      storageId: 'current-installation', capabilities: { requested: [], granted: [] },
    };
    const catalog = useGuestsStore.getState();
    useGuestsStore.setState({ status: 'loading', runtimeKey: getRuntimeKey(), guests: [] });
    const request = {
      kind: 'guest-open-surface', requestId: 'request', ownerId: 'window',
      directory: '/repo', runtimeKey: contextWindowRuntimeKey(), expiresAt: Date.now() + 1000,
      destination: {
        guestId: guest.id, installationKey: guestPanelInstallationKey(guest), item: { kind: 'link', identifier: 'DEMO-1' },
      },
    } as const;
    try {
      useContextWindowStore.setState({ followedDirectory: '/other' });
      expect(await openDetachedGuestSurface(request)).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
      useContextWindowStore.setState({ followedDirectory: '/repo' });
      const oldInstallation = openDetachedGuestSurface({
        ...request, destination: { ...request.destination, installationKey: guestPanelInstallationKey({ ...guest, storageId: 'old-installation' }) },
      });
      const activeInstallation = openDetachedGuestSurface(request);
      expect(useUIStore.getState().contextPanelByDirectory['/repo']).toBeUndefined();
      useGuestsStore.getState().replaceCatalog([guest], getRuntimeKey());
      expect(await oldInstallation).toMatchObject({ ok: false, code: 'UNSUPPORTED' });
      const pending = useGuestItemStore.getState().pendingItemByGuest[guest.id];
      expect(pending).toMatchObject({ item: { kind: 'link', identifier: 'DEMO-1' }, owner: guestPanelItemOwner(guest, '/repo') });
      pending.finish?.('delivered');
      expect(await activeInstallation).toEqual({ ok: true });

      // A newer item for the same panel replaces a waiting one: the replaced request says so, apart from a failure.
      const replaced = openDetachedGuestSurface(request);
      const replacing = openDetachedGuestSurface({ ...request, destination: { ...request.destination, item: { kind: 'link', identifier: 'DEMO-2' } } });
      expect(await replaced).toMatchObject({ ok: false, superseded: true });
      useGuestItemStore.getState().pendingItemByGuest[guest.id]?.finish?.('failed');
      const failed = await replacing;
      expect(failed).toMatchObject({ ok: false, code: 'HOST_UNAVAILABLE' });
      expect(failed).not.toHaveProperty('superseded');
    } finally {
      useContextWindowStore.setState({ followedDirectory: null });
      useGuestsStore.setState(catalog);
      useGuestItemStore.setState({ pendingItemByGuest: {} });
    }
  });
});
