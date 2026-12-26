import { afterEach, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useAfterPress } from './useAfterPress';

const win = new Window();
Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });

afterEach(() => { jest.useRealTimers(); });
const send = (type: string) => { win.dispatchEvent(new win.Event(type)); };

test('runs at once without a press, and after the click when a press is under way', async () => {
  jest.useFakeTimers();
  Object.assign(win, { setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout });
  let runs = 0;
  let request = () => {};
  const Probe = () => {
    request = useAfterPress(true, () => { runs += 1; });
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Probe />));
  request();
  expect(runs).toBe(1);

  send('pointerdown');
  request();
  send('pointerup');
  expect(runs).toBe(1);
  jest.advanceTimersByTime(0);
  expect(runs).toBe(2);

  send('pointerdown');
  request();
  send('pointerup');
  await act(async () => root.unmount());
  jest.advanceTimersByTime(0);
  expect(runs).toBe(2);
});
