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
});

describe('CodeMirrorEditor value from the host', () => {
  const numbered = (from: number, to: number, label = 'line') => Array.from({ length: to - from + 1 }, (_, index) => `${label} ${from + index}\n`).join('');

  test('a new value keeps the selection on its text when lines change above and below it', async () => {
    const before = numbered(1, 60);
    await render({ value: before });
    const anchor = before.indexOf('line 30') + 2;
    const head = before.indexOf('line 32') + 'line 32'.length;
    act(() => view!.dispatch({ selection: { anchor, head } }));
    const selected = view!.state.sliceDoc(anchor, head);

    const after = `agent 1\nagent 2\n${numbered(1, 9)}${numbered(11, 44)}line 45 changed\n${numbered(46, 60)}end\n`;
    await render({ value: after });

    const { main } = view!.state.selection;
    expect(view!.state.doc.toString()).toBe(after);
    expect(view!.state.sliceDoc(main.from, main.to)).toBe(selected);
    expect(view!.state.doc.lineAt(main.head).text).toBe('line 32');
  });

  test('a caret where lines are inserted stays on its own line', async () => {
    await render({ value: 'one\ntwo\nthree\n' });
    act(() => view!.dispatch({ selection: { anchor: 4 } }));

    await render({ value: 'one\nagent\ntwo\nthree\n' });

    expect(view!.state.doc.lineAt(view!.state.selection.main.head).text).toBe('two');
  });

  test('a selection inside text a new value rewrites collapses to a usable caret', async () => {
    const { deleteCharBackward } = await import('@codemirror/commands');
    await render({ value: 'prefix old KEEP suffix old\n' });
    act(() => view!.dispatch({ selection: { anchor: 11, head: 15 } }));

    await render({ value: 'prefix new KEEP suffix new\n' });

    act(() => { deleteCharBackward(view!); });
    expect(view!.state.doc.toString()).toBe('prefix new KEEP suffix ne\n');
  });

  test('undo and redo after a new value change only the typed text', async () => {
    const { redo, undo } = await import('@codemirror/commands');
    await render({ value: 'tea 2.00\nwater 90\n' });
    act(() => view!.dispatch({ changes: { from: 4, to: 8, insert: '2.20' }, userEvent: 'input.type' }));

    await render({ value: 'tea 2.20\nwater 75\n' });

    act(() => { undo(view!); });
    expect(view!.state.doc.toString()).toBe('tea 2.00\nwater 75\n');
    act(() => { redo(view!); });
    expect(view!.state.doc.toString()).toBe('tea 2.20\nwater 75\n');
  });

  test('undo of text typed right after a new value, next to it, keeps the new value', async () => {
    const { undo } = await import('@codemirror/commands');
    await render({ value: 'tea 2.00\nwater 90\n' });
    act(() => view!.dispatch({ selection: { anchor: 'tea 2.00\nwater 90'.length } }));

    await render({ value: 'tea 2.00\nwater 75\n' });
    act(() => view!.dispatch(view!.state.replaceSelection('!'), { userEvent: 'input.type' }));
    expect(view!.state.doc.toString()).toBe('tea 2.00\nwater 75!\n');

    act(() => { undo(view!); });
    expect(view!.state.doc.toString()).toBe('tea 2.00\nwater 75\n');
  });

  test('new values land exactly, with Windows line breaks normalized', async () => {
    const cases: Array<[before: string, after: string, shown?: string]> = [
      ['one\ntwo\nthree', 'one\ntwo\nthree\nfour'],
      ['one\ntwo\nthree', 'one\nthree'],
      ['one\ntwo\n', ''],
      ['', 'x\ny'],
      ['a\nb', 'a\nb\n'],
      ['same start, other end\n', 'same start, new end\n'],
      ['a\nb\n', 'a\r\nb\r\n', 'a\nb\n'],
      ['one\ntwo', 'one\r\ntwo\r\nthree', 'one\ntwo\nthree'],
    ];
    for (const [before, after, shown] of cases) {
      await render({ value: before });
      await render({ value: after });
      expect(view!.state.doc.toString()).toBe(shown ?? after);
    }
  });

  test('a rewrite of thousands of lines keeps the cursor in the unchanged end', async () => {
    const rewritten = `${numbered(1, 3000, 'old')}kept tail\n`;
    await render({ value: rewritten });
    const cursor = rewritten.indexOf('kept tail') + 4;
    act(() => view!.dispatch({ selection: { anchor: cursor } }));
    const replacement = `${numbered(1, 3000, 'new')}kept tail\n`;
    await render({ value: replacement });
    expect(view!.state.doc.toString()).toBe(replacement);
    expect(view!.state.selection.main.head).toBe(replacement.indexOf('kept tail') + 4);
  });
});
