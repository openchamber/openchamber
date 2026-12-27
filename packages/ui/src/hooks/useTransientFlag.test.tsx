import { afterEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useTransientFlag } from './useTransientFlag';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => { jest.useRealTimers(); });
const advance = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });

test('a confirmation clears itself, and raising it again restarts the wait', async () => {
  jest.useFakeTimers();
  let raised = false;
  let raise = () => {};
  const Probe = () => {
    [raised, raise] = useTransientFlag(200);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  expect(raised).toBe(false);
  await act(async () => raise());
  advance(120);
  await act(async () => raise());
  advance(120);
  expect(raised).toBe(true);
  advance(150);
  expect(raised).toBe(false);
  await act(async () => root.unmount());
});
