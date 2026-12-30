import { afterAll, afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { EditorView as View } from '@codemirror/view';

const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
  customElements: dom.customElements, localStorage: dom.localStorage, location: dom.location, Event: dom.Event, CustomEvent: dom.CustomEvent,
  MouseEvent: dom.MouseEvent, KeyboardEvent: dom.KeyboardEvent,
  MutationObserver: dom.MutationObserver, requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), getComputedStyle: dom.getComputedStyle.bind(dom),
};
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries(globals)) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}
afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const { EditorView } = await import('@codemirror/view');
const { lineBlame, setLineBlame } = await import('./lineBlame');

const ada = { hash: 'a'.repeat(40), author: 'Ada', authorTime: 1, summary: 'first' };
const bob = { hash: 'b'.repeat(40), author: 'Bob', authorTime: 2, summary: 'second' };
const text = 'one\n';
let view: View | null = null;
const loads: Array<{ hash: string; resolve: (body: string) => void }> = [];
const copied: string[] = [];

const open = (commit: typeof ada) => {
  view = new EditorView({
    parent: document.body,
    doc: text,
    extensions: lineBlame(
      { uncommitted: 'Uncommitted', messageFailed: 'Failed', openCommit: 'Open commit', copySha: 'Copy SHA', formatDate: String },
      { openCommit: () => {}, copySha: (hash) => copied.push(hash), loadBody: (hash) => new Promise((resolve) => loads.push({ hash, resolve })) },
    ),
  });
  blameBy(commit);
  return view;
};
const blameBy = (commit: typeof ada) => view?.dispatch({
  effects: setLineBlame.of({ blame: { kind: 'blame', commits: [commit], lines: [0], text }, baseline: text }),
});
const note = () => {
  const element = document.querySelector<HTMLElement>('.cm-line-blame');
  if (!element) throw new Error('No blame note');
  return element;
};
const card = () => document.querySelector<HTMLElement>('.cm-line-blame-card');
const hover = () => note().dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
const key = (target: Element, name: string) => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
const finish = async (index: number, body: string) => {
  loads[index].resolve(body);
  for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
};

afterEach(() => {
  view?.destroy();
  view = null;
  loads.length = 0;
  copied.length = 0;
});

test('a message still loading when blame changes never opens under the new commit', async () => {
  open(ada);
  hover();
  blameBy(bob);
  await finish(0, 'about Ada');
  expect(card()).toBeNull();

  hover();
  expect(loads.map(({ hash }) => hash)).toEqual([ada.hash, bob.hash]);
  await finish(1, 'about Bob');
  expect(card()?.textContent).toContain('about Bob');
  expect(card()?.textContent).toContain(bob.hash.slice(0, 8));
});

test('an open card closes when its line gets another commit and stays when it does not', async () => {
  open(ada);
  hover();
  await finish(0, 'about Ada');
  blameBy(ada);
  expect(card()?.textContent).toContain('about Ada');
  blameBy(bob);
  expect(card()).toBeNull();
});

test('the keyboard opens the card with the whole message and reaches its buttons', async () => {
  const editor = open(ada);
  const body = Array.from({ length: 200 }, (_, index) => `line ${index}`).join('\n');
  expect(note().tabIndex).toBe(0);
  key(note(), 'Enter');
  await finish(0, body);
  expect(document.querySelector('.cm-line-blame-card-description')?.textContent).toBe(body);
  const message = document.querySelector<HTMLElement>('.cm-line-blame-card-message');
  expect(message && getComputedStyle(message).overflowY).toBe('auto');
  expect(document.activeElement?.textContent).toBe('Open commit');

  editor.contentDOM.dispatchEvent(new MouseEvent('mousemove', { bubbles: true }));
  expect(card()).not.toBeNull();
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('.cm-line-blame-card button')];
  buttons.find((button) => button.textContent === 'Copy SHA')?.click();
  expect(copied).toEqual([ada.hash]);

  key(buttons[0], 'Escape');
  expect(card()).toBeNull();
  expect(document.activeElement).toBe(editor.contentDOM);
});

test('a tap on the note opens the card and a tap elsewhere closes it', async () => {
  open(ada);
  note().click();
  await finish(0, '');
  expect(card()).not.toBeNull();
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(card()).toBeNull();
});
