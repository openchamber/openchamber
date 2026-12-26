import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window();
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  Node: dom.Node,
  HTMLElement: dom.HTMLElement,
  getComputedStyle: dom.getComputedStyle.bind(dom),
});

const { EditorView } = await import('@codemirror/view');
const { proseEditing } = await import('./proseEditing');

afterAll(() => dom.happyDOM.close());

test('a phone corrects words and capitals, without the spell check that makes iOS rewrite -- and straight quotes', () => {
  const view = new EditorView({ extensions: [proseEditing(true)], parent: document.body });
  const keyboard = ['autocorrect', 'autocapitalize', 'spellcheck'].map((name) => view.contentDOM.getAttribute(name));
  view.destroy();
  expect(keyboard).toEqual(['on', 'sentences', 'false']);
});
