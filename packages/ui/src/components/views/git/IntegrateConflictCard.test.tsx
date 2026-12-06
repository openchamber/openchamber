import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import '@/stores/useDirectoryStore';
import type { IntegrateConflict } from '@/lib/git/integrateWorktreeCommits';

test('opens a draft on the machine with machine-local paths in the conflict prompt', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  const repoRoot = '/nodes/0123456789ab/home/dev/project';
  const tempWorktreePath = '/nodes/0123456789ab/home/dev/integrate';
  const conflict: IntegrateConflict = {
    kind: 'conflict',
    state: {
      repoRoot, tempWorktreePath, revision: 1, sourceBranch: 'feature', targetBranch: 'main',
      targetSha: 'target', pickBase: 'base', commits: ['commit'], skippedCommits: [],
      remainingCommits: ['commit'], currentCommit: 'commit',
    },
    details: { unmergedFiles: ['src/index.ts'], statusPorcelain: '', diff: '', currentPatchMeta: '', currentPatch: '' },
  };
  const routedDirectories: Array<string | null> = [];
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator,
    Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node,
    Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver,
    localStorage: browser.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string) => {
      const url = new URL(input, browser.location.href);
      if (url.pathname === '/api/git/integrate/conflicts') {
        routedDirectories.push(url.searchParams.get('directory'));
        return Response.json([conflict]);
      }
      if (url.pathname === '/api/magic-prompts') {
        routedDirectories.push(url.searchParams.get('sessionDirectory'));
        return Response.json({ version: 1, overrides: {} });
      }
      return Response.json({}, { status: 404 });
    },
  };
  const originals = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { IntegrateConflictCard } = await import('./IntegrateConflictCard');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(
      <I18nProvider>
        <IntegrateConflictCard conflict={conflict} directory={repoRoot} onActed={async () => {}} onSettled={() => {}} />
      </I18nProvider>,
    ));
    const button = [...host.querySelectorAll('button')].find((item) => item.textContent === 'New session');
    if (!button) throw new Error('Missing new session button');
    await act(async () => button.click());

    const draft = useSessionUIStore.getState().newSessionDraft;
    expect(routedDirectories).toEqual([repoRoot, repoRoot]);
    expect(draft.directoryOverride).toBe(tempWorktreePath);
    const [instructions, context] = draft.syntheticParts ?? [];
    expect(instructions?.text).toContain('Repo root: /home/dev/project');
    expect(instructions?.text).toContain('Temp target worktree: /home/dev/integrate');
    expect(context?.text).toContain('"repoRoot": "/home/dev/project"');
    expect(context?.text).toContain('"tempWorktreePath": "/home/dev/integrate"');
    expect(instructions?.text).not.toContain('/nodes/');
  } finally {
    await act(async () => root.unmount());
    browser.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
