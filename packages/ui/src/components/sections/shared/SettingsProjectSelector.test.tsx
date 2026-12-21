import React, { act } from 'react';
import { Window } from 'happy-dom';
import { expect, test } from 'bun:test';
import { createRoot } from 'react-dom/client';
import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { I18nProvider } from '@/lib/i18n';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SettingsProjectSelector } from './SettingsProjectSelector';
import { selectSettingsTarget, settingsTarget, SettingsTargetSelection } from '@/lib/settings/machine-target';

test('mobile picker lists every project in the sidebar order and changes only the Settings directory', async () => {
  const win = new Window({ url: 'http://localhost' });
  const values = { window: win, document: win.document, Event: win.Event, CustomEvent: win.CustomEvent, navigator: win.navigator, localStorage: win.localStorage, requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), ResizeObserver: win.ResizeObserver, MutationObserver: win.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(values).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const [key, value] of Object.entries(values)) Object.defineProperty(globalThis, key, { configurable: true, value });
  const projects = Array.from({ length: 55 }, (_, index) => ({ id: `project-${index}`, path: `/projects/${index}`, label: `Project ${String(index).padStart(2, '0')}` }));
  const initialProjects = useProjectsStore.getState();
  const initialUI = useUIStore.getState();
  const initialDisplay = useSessionDisplayStore.getState();
  const initialTarget = settingsTarget('opencode');
  // The sidebar sorts A to Z, so the reversed stored order must come out ascending.
  useSessionDisplayStore.setState({ sidebarViewMode: 'projects', projectSortOrder: 'a-z' });
  useProjectsStore.setState({ projects: [...projects].reverse(), activeProjectId: projects[0].id });
  useUIStore.setState({ isMobile: true, settingsProjectPath: null });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <ThemeSystemProvider><I18nProvider>
        <SettingsTargetSelection.Provider value={selectSettingsTarget}><SettingsProjectSelector /></SettingsTargetSelection.Provider>
      </I18nProvider></ThemeSystemProvider>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('[aria-label="Switch project"]');
    expect(trigger).not.toBeNull();
    expect(trigger?.textContent).toBe('Project 00');
    await act(async () => trigger?.click());
    const dialog = document.querySelector('[role="dialog"]');
    const rows = Array.from(dialog?.querySelectorAll<HTMLButtonElement>('button') ?? []).filter((row) => row.textContent?.startsWith('Project '));
    expect(rows).toHaveLength(55);
    expect(rows[0].textContent).toBe('Project 00');
    expect(rows[54].textContent).toBe('Project 54');
    await act(async () => rows[54].click());
    expect(settingsTarget('opencode').directory).toBe('/projects/54');
    expect(useProjectsStore.getState().activeProjectId).toBe('project-0');
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(trigger?.textContent).toBe('Project 54');
    await act(async () => {
      selectSettingsTarget('opencode', null, null);
      useProjectsStore.setState({ projects: [] });
    });
    expect(container.textContent).toBe('');
  } finally {
    await act(async () => root.unmount());
    useProjectsStore.setState(initialProjects);
    selectSettingsTarget('opencode', initialTarget.machine, initialTarget.directory);
    useUIStore.setState(initialUI);
    useSessionDisplayStore.setState(initialDisplay);
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    await win.happyDOM.close();
  }
});

test('a paired-machine session starts on its checkout for Settings and leaves Usage local', () => {
  const previousNodes = useNodesStore.getState();
  const previousSession = useSessionUIStore.getState();
  const machine = '123456abcdef';
  const directory = `/nodes/${machine}/repo`;
  const worktree = `/nodes/${machine}/worktrees/feature`;
  const marks = parseNodeMarks([{
    id: machine, state: 'complete', conflicts: 0, reach: 'online',
    projects: [{ directory, path: '/repo', worktrees: [worktree] }],
  }]);
  if (!marks?.length) throw new Error('Machine fixture is invalid');
  try {
    previousNodes.applyMarks(marks);
    useSessionUIStore.setState({ currentSessionDirectory: worktree });
    expect(settingsTarget('library')).toMatchObject({ machine, directory, routeDirectory: directory, available: true });
    expect(settingsTarget('usage')).toMatchObject({ machine: null, directory: null });
    selectSettingsTarget('library', machine, null);
    expect(settingsTarget('library')).toMatchObject({ machine, directory: null, routeDirectory: `/nodes/${machine}@settings` });
  } finally {
    selectSettingsTarget('library', null, null);
    useSessionUIStore.setState(previousSession);
    useNodesStore.setState(previousNodes);
  }
});
