import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { GitDirectoriesEntry } from '@/lib/gitDirectories';

test('the repository picker nests repositories under their holder, marks each kind and orders siblings by recent activity', async () => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, location: dom.location,
    Element: dom.Element, HTMLElement: dom.HTMLElement, SVGElement: dom.SVGElement, Node: dom.Node,
    Event: dom.Event, MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent, PointerEvent: dom.PointerEvent,
    MutationObserver: dom.MutationObserver, ResizeObserver: dom.ResizeObserver, DOMRect: dom.DOMRect,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { NestedRepoPicker } = await import('./NestedRepoPicker');
  const { TooltipProvider } = await import('@/components/ui/tooltip');
  const entries = new Map<string, GitDirectoriesEntry>([
    ['/work', { path: '/work', kind: 'repository', lastActivity: 50 }],
    ['/work/apps/web', { path: '/work/apps/web', kind: 'nested', lastActivity: 40 }],
    ['/work/apps/api', { path: '/work/apps/api', kind: 'nested', lastActivity: 60 }],
    ['/work/apps/web/libs/ui', { path: '/work/apps/web/libs/ui', kind: 'submodule', lastActivity: 10 }],
  ]);
  const selected: string[] = [];
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  try {
    await act(async () => root.render(
      <TooltipProvider>
        <I18nProvider>
          <NestedRepoPicker
            repositories={['/work', '/work/apps/web', '/work/apps/api', '/work/apps/web/libs/ui']}
            selectedRepository="/work"
            onSelectRepository={(repository) => { selected.push(repository); }}
            repositoryRoot="/work"
            repositoryEntries={entries}
          />
        </I18nProvider>
      </TooltipProvider>,
    ));
    const trigger = container.querySelector<HTMLButtonElement>('button[aria-label="Select a repository..."]');
    if (!trigger) throw new Error('Missing repository trigger');
    expect(trigger.querySelector('svg use')?.getAttribute('href')).toBe('#oc-folder-3');
    await act(async () => {
      trigger.click();
    });
    const options = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual([
      'work',
      'apps/api',
      'apps/web',
      'apps/web/libs/ui',
    ]);
    const icons = options.map((option) => [...option.querySelectorAll('svg use')].map((use) => use.getAttribute('href')).find((href) => href !== '#oc-check'));
    expect(icons).toEqual(['#oc-folder-3', '#oc-git-branch', '#oc-git-branch', '#oc-node-tree']);
    const paddings = options.map((option) => option.querySelector<HTMLElement>('[style*="padding-inline-start"]')?.style.paddingInlineStart ?? '');
    expect(paddings).toEqual(['', '14px', '14px', '28px']);
    const guideInsets = options.map((option) => [...option.querySelectorAll<HTMLElement>('[data-repository-guide]')].map((guide) => guide.style.insetInlineStart));
    expect(guideInsets).toEqual([[], ['7px'], ['7px'], ['21px']]);
    await act(async () => {
      options[1]?.click();
    });
    expect(selected).toEqual(['/work/apps/api']);
  } finally {
    await act(async () => root.unmount());
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    await dom.happyDOM.close();
  }
});
