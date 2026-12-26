import { expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';

import { installDom } from '@/components/chat/engine/native/testing/dom';
import { holdLayoutAnimation } from '@/lib/layoutAnimation';
import { createTextDiffDataFromPatch } from '@/components/views/diffView/diffData';
import type { DiffData } from '@/components/views/diffView/types';
import { useWholeFileColors, type ReadPatch } from './useWholeFileColors';

const LINES = 40;
const CHANGED = 20;

const patchOf = (contextLines: number): string => {
  const first = Math.max(1, CHANGED - contextLines);
  const last = Math.min(LINES, CHANGED + contextLines);
  const rows = Array.from({ length: last - first + 1 }, (_, index) => first + index)
    .flatMap((line) => (line === CHANGED ? [`-old ${line}`, `+new ${line}`] : [` line ${line}`]));
  const count = last - first + 1;
  return ['diff --git a/a.py b/a.py', 'index 1111111..2222222 100644', '--- a/a.py', '+++ b/a.py', `@@ -${first},${count} +${first},${count} @@`, ...rows, ''].join('\n');
};

test('a moving panel gets neither the whole-file read nor its result', async () => {
  const dom = installDom(() => new Promise<Response>(() => {}));
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
  const shown = createTextDiffDataFromPatch('a.py', patchOf(3), 'patch');
  let reads = 0;
  let answer = () => {};
  const readPatch: ReadPatch = (contextLines) => {
    reads += 1;
    return new Promise((resolve) => { answer = () => resolve(patchOf(contextLines)); });
  };
  let current: DiffData | null = null;
  const Probe = () => {
    current = useWholeFileColors({ scope: 'moving-panel', filePath: 'a.py', shown, readPatch });
    return null;
  };
  const isWhole = () => current?.contextMode === 'full';
  let release = holdLayoutAnimation();
  try {
    await act(async () => root.render(<Probe />));
    await settle();
    expect(reads).toBe(0);
    release();
    await settle();
    expect(reads).toBe(1);

    release = holdLayoutAnimation();
    answer();
    await settle();
    expect(isWhole()).toBe(false);
    release();
    await settle();
    expect(isWhole()).toBe(true);
  } finally {
    release();
    await act(async () => root.unmount());
    dom.restore();
  }
});
