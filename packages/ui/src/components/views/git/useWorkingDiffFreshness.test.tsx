import { afterEach, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { sessionEvents } from '@/lib/sessionEvents';
import { useWorkingDiffFreshness } from './useWorkingDiffFreshness';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, { window: browser, document: browser.document, navigator: browser.navigator, IS_REACT_ACT_ENVIRONMENT: true });

let reactRoot: Root | null = null;
afterEach(async () => {
  await act(async () => reactRoot?.unmount());
  reactRoot = null;
});

test('a refresh hint for a file whose name ends with a space marks that file stale, not the file without the space', async () => {
  const cleared: Array<[string, string[] | undefined]> = [];
  let revisionOf: (repository: string, path: string) => number = () => 0;
  const Probe = () => {
    ({ contentRevisionOf: revisionOf } = useWorkingDiffFreshness({
      visible: true, root: '/work', directories: ['/work'], clearDiffCache: (directory, paths) => { cleared.push([directory, paths]); },
    }));
    return null;
  };
  reactRoot = createRoot(document.createElement('div'));
  await act(async () => reactRoot?.render(<Probe />));
  await act(async () => { sessionEvents.requestGitRefresh({ directory: '/work', paths: ['note '] }); });
  expect([cleared, revisionOf('/work', 'note '), revisionOf('/work', 'note')]).toEqual([[['/work', ['note ']]], 1, 0]);
});
