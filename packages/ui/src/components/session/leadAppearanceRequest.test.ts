import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import type { Session } from '@/lib/opencode/model';
import { openLeadAppearance, useLeadAppearanceRequest } from './leadAppearanceRequest';

const lead: Session = {
  id: 'ses_lead', projectID: 'project', directory: '/repo', title: 'Lead', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  metadata: { openchamber: { lead: { at: 5 } } },
};

const dom = new Window();
const original = Object.getOwnPropertyDescriptor(globalThis, 'DOMRect');
beforeAll(() => {
  Object.defineProperty(globalThis, 'DOMRect', { configurable: true, writable: true, value: dom.DOMRect });
});
afterAll(() => {
  if (original) Object.defineProperty(globalThis, 'DOMRect', original);
  else Reflect.deleteProperty(globalThis, 'DOMRect');
});

const item = (rect: DOMRect) => ({ getBoundingClientRect: () => rect });

const none = () => null;

const rectOf = (anchor: { at: { getBoundingClientRect: () => DOMRect } } | null | undefined) => {
  const rect = anchor?.at.getBoundingClientRect();
  return [rect?.x, rect?.y, rect?.width, rect?.height];
};

test('without a row or tab on screen, a click opens the picker at the pointer and a keyboard pick below the menu item', () => {
  const currentTarget = item(new DOMRect(40, 200, 180, 28));

  openLeadAppearance(lead, { clientX: 120, clientY: 214, detail: 1, currentTarget }, none);
  expect(rectOf(useLeadAppearanceRequest.getState().request?.anchor)).toEqual([120, 214, 0, 0]);

  openLeadAppearance(lead, { clientX: 0, clientY: 0, detail: 0, currentTarget }, none);
  expect(rectOf(useLeadAppearanceRequest.getState().request?.anchor)).toEqual([40, 200, 180, 28]);
  expect(useLeadAppearanceRequest.getState().request?.markAt).toBe(5);
});

test('the picker opens beside the session row, or under its tab when the click was nearer the tab', () => {
  const row = item(new DOMRect(8, 300, 260, 44));
  const tab = item(new DOMRect(400, 4, 176, 28));
  const find = (selector: string) => (selector === '[data-session-row="ses_lead"]' ? row : selector === '[data-session-tab="ses_lead"]' ? tab : null);
  const currentTarget = item(new DOMRect(120, 330, 180, 28));

  openLeadAppearance(lead, { clientX: 150, clientY: 340, detail: 1, currentTarget }, find);
  const beside = useLeadAppearanceRequest.getState().request?.anchor;
  expect(beside?.at).toBe(row);
  expect(beside?.side).toBe('inline-end');

  openLeadAppearance(lead, { clientX: 480, clientY: 60, detail: 1, currentTarget }, find);
  const under = useLeadAppearanceRequest.getState().request?.anchor;
  expect(under?.at).toBe(tab);
  expect(under?.side).toBe('bottom');

  const hidden = item(new DOMRect(0, 0, 0, 0));
  openLeadAppearance(lead, { clientX: 150, clientY: 340, detail: 1, currentTarget }, (selector) => (selector.includes('row') ? hidden : tab));
  expect(useLeadAppearanceRequest.getState().request?.anchor?.at).toBe(tab);
});
