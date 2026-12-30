import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';

const dom = new Window();
Object.assign(globalThis, {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  Node: dom.Node,
  HTMLElement: dom.HTMLElement,
  customElements: dom.customElements,
  CSSStyleSheet: dom.CSSStyleSheet,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (callback: FrameRequestCallback) => setTimeout(() => callback(0), 0),
  cancelAnimationFrame: (id: number) => clearTimeout(id),
  IS_REACT_ACT_ENVIRONMENT: true,
});

const { EditorView } = await import('@codemirror/view');
const { CodeMirrorEditor } = await import('./CodeMirrorEditor');

type EditorProps = React.ComponentProps<typeof CodeMirrorEditor>;

let container: HTMLDivElement;
let root: Root;
let view: InstanceType<typeof EditorView> | null;
let reconfigures: number;
// Stable across renders, as a host passes it; it counts reconfigurations.
const extensions = [EditorView.updateListener.of((update) => {
  if (update.transactions.some((transaction) => transaction.reconfigured)) reconfigures += 1;
})];
const lineNumbersConfig = {};

const render = async (props: Partial<EditorProps> = {}) => {
  await act(async () => {
    root.render(
      <CodeMirrorEditor
        value={'one\ntwo\nthree'}
        onChange={() => {}}
        extensions={extensions}
        lineNumbersConfig={lineNumbersConfig}
        onViewReady={(ready) => { view = ready; }}
        {...props}
      />,
    );
  });
};

beforeEach(() => {
  view = null;
  reconfigures = 0;
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
});
afterAll(() => dom.happyDOM.close());

describe('CodeMirrorEditor detached', () => {
  test('mounts out of the document when detached, with its state', async () => {
    await render({ detached: true });
    expect(view).not.toBeNull();
    expect(view?.dom.isConnected).toBe(false);
    expect(view?.state.doc.toString()).toBe('one\ntwo\nthree');
  });

  test('leaves the document and comes back into its host, the same view', async () => {
    await render();
    const mounted = view;
    expect(mounted?.dom.isConnected).toBe(true);
    await render({ detached: true });
    expect(mounted?.dom.isConnected).toBe(false);
    await render({ detached: false });
    expect(view).toBe(mounted);
    expect(mounted?.dom.isConnected).toBe(true);
    expect(container.contains(mounted?.dom ?? null)).toBe(true);
  });
});

describe('CodeMirrorEditor reconfiguration', () => {
  test('a re-render with equal inputs reconfigures nothing', async () => {
    await render({ highlightLines: { start: 1, end: 2 } });
    reconfigures = 0;
    await render({ highlightLines: { start: 1, end: 2 } });
    await render({ highlightLines: { start: 1, end: 2 }, detached: true });
    await render({ highlightLines: { start: 1, end: 2 }, detached: false });
    expect(reconfigures).toBe(0);
  });

  test('a changed input reconfigures its compartment', async () => {
    await render({ highlightLines: { start: 1, end: 2 } });
    reconfigures = 0;
    await render({ highlightLines: { start: 2, end: 3 } });
    expect(reconfigures).toBe(1);
    await render({ highlightLines: { start: 2, end: 3 }, readOnly: true });
    expect(reconfigures).toBe(2);
    expect(view?.state.facet(EditorView.editable)).toBe(false);
  });

  test('read-only stops editing commands as well as typing', async () => {
    const { indentMore, undo } = await import('@codemirror/commands');
    await render({ readOnly: true });
    expect(view!.state.readOnly).toBe(true);
    expect(indentMore(view!)).toBe(false);
    expect(view!.state.doc.toString()).toBe('one\ntwo\nthree');
    await render({ readOnly: false });
    expect(view!.state.readOnly).toBe(false);
    expect(undo(view!)).toBe(false);
  });

  test('undo and redo keys stay in the editor with nothing to undo, where VS Code would run them on the whole page', async () => {
    await render();
    const reachedWindow: string[] = [];
    const listener = (event: KeyboardEvent) => {
      reachedWindow.push(event.key);
    };
    window.addEventListener('keydown', listener);
    try {
      const press = (key: string, keyCode: number, shiftKey = false) => {
        const event = new window.KeyboardEvent('keydown', { key, keyCode, ctrlKey: true, shiftKey, bubbles: true, cancelable: true });
        view!.contentDOM.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect([press('z', 90), press('y', 89), press('Z', 90, true)]).toEqual([true, true, true]);
      view!.contentDOM.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'q', keyCode: 81, bubbles: true }));
      expect(reachedWindow).toEqual(['q']);
    } finally {
      window.removeEventListener('keydown', listener);
    }
  });
});

describe('CodeMirrorEditor text changed outside', () => {
  const widgets = [{ id: 'comment', afterLine: 3, content: <textarea defaultValue="unfinished" /> }];
  const shownAfter = () => {
    const widget = view!.contentDOM.querySelector('[data-widget-id="comment"]');
    return widget?.previousElementSibling?.textContent ?? null;
  };

  test('an open comment stays below its line while other lines and then its own line change', async () => {
    await render({ blockWidgets: [...widgets] });
    await render({ blockWidgets: widgets });
    const field = view!.contentDOM.querySelector('textarea');
    expect(field).not.toBeNull();
    expect(shownAfter()).toBe('three');

    await render({ blockWidgets: widgets, value: 'zero\none\ntwo!\nthree\nfour' });
    expect(view!.state.doc.toString()).toBe('zero\none\ntwo!\nthree\nfour');
    expect(shownAfter()).toBe('three');

    await render({ blockWidgets: widgets, value: 'zero\none\ntwo!\nTHREE\nfour' });
    expect(shownAfter()).toBe('THREE');
    expect(view!.contentDOM.querySelector('textarea')).toBe(field);
  });

  test('a caret stays on its own line when lines are inserted at its start or added after it', async () => {
    const caretLine = () => view!.state.doc.lineAt(view!.state.selection.main.head).text;
    await render({ value: 'one\ntwo\nthree' });
    act(() => view!.dispatch({ selection: { anchor: 4 } }));
    await render({ value: 'one\nagent\ntwo\nthree' });
    expect(caretLine()).toBe('two');

    act(() => view!.dispatch({ selection: { anchor: view!.state.doc.length } }));
    await render({ value: 'one\nagent\ntwo\nthree\nfour' });
    expect(caretLine()).toBe('three');
  });

  test('a selection inside rewritten text becomes a caret that editing commands accept', async () => {
    const { deleteCharBackward } = await import('@codemirror/commands');
    await render({ value: 'prefix old KEEP suffix old\n' });
    act(() => view!.dispatch({ selection: { anchor: 11, head: 15 } }));
    await render({ value: 'prefix new KEEP suffix new\n' });
    act(() => { deleteCharBackward(view!); });
    expect(view!.state.doc.toString()).toBe('prefix new KEEP suffix ne\n');
  });

  test('undo and redo change only typed text, also a key typed next to outside text right after it', async () => {
    const { redo, undo } = await import('@codemirror/commands');
    const text = () => view!.state.doc.toString();
    await render({ value: 'tea 2.00\nwater 90\n' });
    act(() => view!.dispatch({ changes: { from: 4, to: 8, insert: '2.20' }, userEvent: 'input.type' }));
    act(() => view!.dispatch({ selection: { anchor: 'tea 2.20\nwater 90'.length } }));
    await render({ value: 'tea 2.20\nwater 75\n' });
    act(() => view!.dispatch(view!.state.replaceSelection('!'), { userEvent: 'input.type' }));

    act(() => { undo(view!); });
    expect(text()).toBe('tea 2.20\nwater 75\n');
    act(() => { undo(view!); });
    expect(text()).toBe('tea 2.00\nwater 75\n');
    act(() => { redo(view!); });
    expect(text()).toBe('tea 2.20\nwater 75\n');
  });

  test('undo still takes back typed text after outside changes beside it, one after another', async () => {
    const { undo } = await import('@codemirror/commands');
    await render({ value: 'tea 2.00\nmilk 30\nwater 90\n' });
    act(() => view!.dispatch({ changes: { from: 4, to: 8, insert: '2.20' }, userEvent: 'input.type' }));
    await render({ value: 'tea 2.20\nmilk 30\nwater 75\n' });
    await render({ value: 'tea 2.20\nmilk 35\nwater 75\n' });
    act(() => { undo(view!); });
    expect(view!.state.doc.toString()).toBe('tea 2.00\nmilk 35\nwater 75\n');
  });

  test('undo and redo leave outside text alone that rewrote the typed text', async () => {
    const { redo, undo } = await import('@codemirror/commands');
    const text = () => view!.state.doc.toString();
    await render({ value: 'tea 2.00\n' });
    act(() => view!.dispatch({ changes: { from: 4, to: 8, insert: '2.20' }, userEvent: 'input.type' }));
    await render({ value: 'tea 3.00\n' });
    act(() => { undo(view!); });
    expect(text()).toBe('tea 3.00\n');

    act(() => view!.dispatch({ changes: { from: 4, to: 8, insert: '2.50' }, userEvent: 'input.type' }));
    act(() => { undo(view!); });
    await render({ value: 'tea 3.000\n' });
    act(() => { redo(view!); });
    expect(text()).toBe('tea 3.000\n');
  });
});
