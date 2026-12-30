import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import '@/stores/useDirectoryStore';

test('planning reports beside the branch, and Move is absent when there is no plan', async () => {
  const browser = new Window({ url: 'http://localhost/' });
  let failPlan!: () => void;
  const planFailed = new Promise<void>((resolve) => { failPlan = resolve; });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator,
    Element: browser.Element, HTMLElement: browser.HTMLElement, Node: browser.Node,
    Event: browser.Event, CustomEvent: browser.CustomEvent, MutationObserver: browser.MutationObserver,
    localStorage: browser.localStorage,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string) => {
      if (new URL(input, browser.location.href).pathname.startsWith('/api/git/integrate/')) await planFailed;
      return Response.json({ error: 'unavailable' }, { status: 500 });
    },
  };
  const originals = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { IntegrateCommitsSection } = await import('./IntegrateCommitsSection');
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const move = () => [...host.querySelectorAll('button')].find((item) => item.textContent === 'Move');
  try {
    await act(async () => root.render(
      <I18nProvider>
        <IntegrateCommitsSection
          repoRoot="/repo"
          sourceBranch="feature"
          worktreeMetadata={{ path: '/repo-feature', projectDirectory: '/repo', branch: 'feature', label: 'feature' }}
          localBranches={['main', 'feature']}
          defaultTargetBranch="main"
          openConflicts={[]}
          onConflict={async () => {}}
        />
      </I18nProvider>,
    ));
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Checking…');
    expect(move()?.disabled).toBe(true);
    expect(move()?.getAttribute('aria-busy')).toBe('false');
    expect(move()?.querySelector('[data-spinner]')).toBeNull();

    const planningEnded = new Promise<void>((resolve) => {
      const status = host.querySelector('[role="status"]')!;
      new MutationObserver((_, observer) => {
        if (status.textContent !== '') return;
        observer.disconnect();
        resolve();
      }).observe(status, { childList: true, characterData: true, subtree: true });
    });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: false });
    failPlan();
    await planningEnded;
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    expect(host.querySelector('[role="status"]')?.textContent).toBe('');
    expect(move()).toBeUndefined();
  } finally {
    await act(async () => root.unmount());
    await browser.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
});
