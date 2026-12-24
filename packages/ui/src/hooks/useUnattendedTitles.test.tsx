import { afterAll, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';

const dom = new Window({ url: 'http://localhost' });
Object.assign(globalThis, {
  window: dom, document: dom.document, navigator: dom.navigator, Element: dom.Element,
  CustomEvent: dom.CustomEvent, MutationObserver: dom.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true,
});
let focused = true;
dom.document.hasFocus = () => focused;

const { createRoot } = await import('react-dom/client');
const { shellCallLabel, shellCommandSpan } = await import('@/components/chat/engine/native/tools/toolDom');
const { useUnattendedTitles } = await import('./useUnattendedTitles');

const scroller = document.createElement('div');
document.body.append(scroller);
const Probe = () => {
  useUnattendedTitles(scroller);
  return null;
};
const root = createRoot(document.createElement('div'));
await act(async () => root.render(<Probe />));
afterAll(() => act(async () => root.unmount()));

const command = shellCommandSpan();
const label = shellCallLabel();
const outer = document.createElement('div');
outer.title = 'outer';
outer.append(command.node);
scroller.append(outer, label.node);

const setFocused = (next: boolean) => {
  focused = next;
  window.dispatchEvent(new window.Event(next ? 'focus' : 'blur'));
};
const desktopFocus = (detail: boolean) => window.dispatchEvent(new CustomEvent('openchamber:window-focus', { detail }));
const point = (target: Element, type = 'pointerover') => target.dispatchEvent(new window.PointerEvent(type, { bubbles: true }));
const settle = () => act(async () => { await Promise.resolve(); });

beforeEach(() => {
  scroller.dispatchEvent(new window.PointerEvent('pointerleave'));
  desktopFocus(true);
  setFocused(true);
  command.sync('git status', '', undefined, 'git status');
  label.sync('Check', 'git status', false, '', false);
});

test('a focused window keeps the full command on hover', () => {
  point(command.node);
  expect(command.node.title).toBe('git status');
});

test('an unattended window empties only the hovered title and restores it on leave', () => {
  setFocused(false);
  point(command.node);
  expect(command.node.getAttribute('title')).toBe('');
  expect(label.node.title).toBe('Check\ngit status');

  point(label.node.firstElementChild!);
  expect(command.node.title).toBe('git status');
  expect(label.node.getAttribute('title')).toBe('');

  scroller.dispatchEvent(new window.PointerEvent('pointerleave'));
  expect(label.node.title).toBe('Check\ngit status');
});

test('blur under a resting pointer empties the title and focus restores it', () => {
  point(command.node);
  setFocused(false);
  expect(command.node.getAttribute('title')).toBe('');
  setFocused(true);
  expect(command.node.title).toBe('git status');
});

test('a title rewritten while held stays hidden and comes back with the new text', async () => {
  setFocused(false);
  point(command.node);
  command.sync('git status --short', '', undefined, 'git status --short');
  await settle();
  expect(command.node.getAttribute('title')).toBe('');
  setFocused(true);
  expect(command.node.title).toBe('git status --short');
});

test('a title its owner removed while held does not come back', async () => {
  setFocused(false);
  point(command.node);
  command.sync('git status', '');
  await settle();
  expect(outer.getAttribute('title')).toBe('');
  setFocused(true);
  expect(command.node.hasAttribute('title')).toBe(false);
  expect(outer.title).toBe('outer');
});

test('the browser panel holding the keyboard keeps titles until the desktop window goes inactive', () => {
  const view = document.createElement('webview');
  view.tabIndex = 0;
  document.body.append(view);
  view.focus();
  setFocused(false);
  point(command.node);
  expect(command.node.title).toBe('git status');
  desktopFocus(false);
  expect(command.node.getAttribute('title')).toBe('');
  desktopFocus(true);
  expect(command.node.title).toBe('git status');
  view.remove();
});
