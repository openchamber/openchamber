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

for (const scenario of [
  {
    name: 'several stashes are listed',
    stashes: [
      { ref: 'stash@{0}', hash: 'a'.repeat(40), message: 'On main: My stash', relativeTime: 'now' },
      { ref: 'stash@{1}', hash: 'b'.repeat(40), message: 'On other: Other stash', relativeTime: 'now' },
    ],
    hashActions: { available: false, reason: 'multiple-stashes' },
    note: 'Drop and Pop are unavailable while more than one stash is listed. Apply still restores the changes and keeps the stash.',
  },
  {
    name: 'Git is older than 2.33.1',
    stashes: [{ ref: 'stash@{0}', hash: 'a'.repeat(40), message: 'On main: My stash', relativeTime: 'now' }],
    hashActions: { available: false, reason: 'git-too-old', version: '2.33.0' },
    note: 'Drop and Pop need Git 2.33.1 or later; this Git is 2.33.0. Apply still restores the changes and keeps the stash.',
  },
  {
    name: 'the Git version cannot be read',
    stashes: [{ ref: 'stash@{0}', hash: 'a'.repeat(40), message: 'On main: My stash', relativeTime: 'now' }],
    hashActions: { available: false, reason: 'git-version-unknown' },
    note: 'Drop and Pop are unavailable because the Git version could not be read. Git 2.33.1 or later is needed; Apply still restores the changes and keeps the stash.',
  },
]) {
  test(`disables Pop and Drop with a reason when ${scenario.name}, while Apply stays available`, async () => {
    const restoreDom = installDom();
    const calls: string[] = [];
    const record = (kind: string) => async (_directory: string, { ref }: { ref: string }) => {
      calls.push(`${kind}:${ref}`);
      return { success: true, ref };
    };
    Object.defineProperty(window, '__OPENCHAMBER_RUNTIME_APIS__', {
      value: {
        git: {
          listGitStashes: async () => ({ stashes: scenario.stashes, hashActions: scenario.hashActions }),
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
      const note = document.querySelector('[role="note"]');
      expect(note?.textContent).toBe(scenario.note);
      const applyButtons = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Apply"]');
      const popButtons = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Pop"]');
      const dropButtons = document.querySelectorAll<HTMLButtonElement>('button[aria-label="Drop"]');
      expect(applyButtons).toHaveLength(scenario.stashes.length);
      expect(popButtons).toHaveLength(scenario.stashes.length);
      expect(dropButtons).toHaveLength(scenario.stashes.length);
      for (const button of [...popButtons, ...dropButtons]) {
        expect(button.disabled).toBe(true);
        await act(async () => { button.click(); });
      }
      for (const button of applyButtons) {
        expect(button.disabled).toBe(false);
        await act(async () => { button.click(); });
      }
      expect(calls).toEqual(scenario.stashes.map((stash) => `apply:${stash.hash}`));
      expect(confirmations).toEqual([]);
    } finally {
      await act(async () => root.unmount());
      await restoreDom();
    }
  });
}
