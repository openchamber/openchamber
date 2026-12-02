import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const installDom = () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent,
    ResizeObserver: dom.ResizeObserver, MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  return async () => {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  };
};

// A position such as stash@{0} moves when another worktree stashes while the
// dialog is open, so every action has to name the listed commit.
test('apply, pop and drop name the listed stash by its commit hash', async () => {
  const restoreDom = installDom();
  const hash = 'a'.repeat(40);
  const calls: string[] = [];
  const record = (kind: string) => async (_directory: string, { ref }: { ref: string }) => {
    calls.push(`${kind}:${ref}`);
    return { success: true, ref };
  };
  Object.defineProperty(window, '__OPENCHAMBER_RUNTIME_APIS__', {
    value: {
      git: {
        listGitStashes: async () => ({ stashes: [
          { ref: 'stash@{0}', hash, message: 'On main: My stash', relativeTime: 'now' },
          { ref: 'stash@{1}', hash: '', message: 'On main: Broken row', relativeTime: 'now' },
        ] }),
        countGitStashFiles: async () => ({ counts: {} }),
        applyGitStash: record('apply'),
        popGitStash: record('pop'),
        dropGitStash: record('drop'),
      },
    },
  });
  const confirmations: string[] = [];
  Object.defineProperty(window, 'confirm', { configurable: true, value: (text: string) => { confirmations.push(text); return true; } });
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { StashesDialog } = await import('./StashesDialog');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  try {
    await act(async () => root.render(
      <I18nProvider>
        <StashesDialog open onOpenChange={() => {}} directory="/repo" hasUncommittedChanges={false} uncommittedFileCount={0} />
      </I18nProvider>
    ));
    for (const label of ['Apply', 'Pop', 'Drop']) {
      const [listed, broken] = document.querySelectorAll<HTMLButtonElement>(`button[aria-label="${label}"]`);
      if (!listed || !broken) throw new Error(`Missing ${label} buttons`);
      // A row without a commit hash has nothing safe to name, so it sends nothing.
      expect(broken.disabled).toBe(true);
      await act(async () => { listed.click(); });
    }
    expect(calls).toEqual([`apply:${hash}`, `pop:${hash}`, `drop:${hash}`]);
    expect(confirmations).toEqual(['Drop On main: My stash?']);
  } finally {
    await act(async () => root.unmount());
    await restoreDom();
  }
});
