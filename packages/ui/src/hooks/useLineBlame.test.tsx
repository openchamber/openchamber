import React, { act } from 'react';
import { afterAll, afterEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { GitStatus } from '@/lib/api/types';

const dom = new Window({ url: 'http://localhost' });
const requests: Array<{ url: URL; resolve: (response: Response) => void }> = [];
const globals = {
  window: dom, document: dom.document, navigator: dom.navigator, location: dom.location, localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage, Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node, Event: dom.Event,
  CustomEvent: dom.CustomEvent, customElements: dom.customElements, IS_REACT_ACT_ENVIRONMENT: true,
  fetch: (input: RequestInfo | URL) => new Promise<Response>((resolve) => {
    const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (url.pathname === '/api/git/blame') requests.push({ url, resolve });
  }),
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

const { createRoot } = await import('react-dom/client');
const { blameOfLine, lineBlame } = await import('@/lib/codemirror/lineBlame');
const { sessionEvents } = await import('@/lib/sessionEvents');
const { useGitStore } = await import('@/stores/useGitStore');
const { useLineBlame } = await import('./useLineBlame');

const commits = [
  { hash: 'a'.repeat(40), author: 'Ada', authorTime: 1, summary: 'first' },
  { hash: 'b'.repeat(40), author: 'Bob', authorTime: 2, summary: 'second' },
];
const extension = lineBlame(
  { uncommitted: '', messageFailed: '', openCommit: '', copySha: '', formatDate: String },
  { openCommit: () => {}, copySha: () => {}, loadBody: async () => '' },
);

let state = EditorState.create({ doc: '', extensions: extension });
const view = { dispatch: (spec: Parameters<EditorState['update']>[0]) => { state = state.update(spec).state; } };
// SAFETY: the hook only dispatches to the view; a plain state shows what the editor would hold.
const viewRef = { current: view as EditorView };
type Props = { savedText: string; revision: number; enabled: boolean };
let props: Props = { savedText: '', revision: 0, enabled: true };
const Harness = () => {
  useLineBlame({ directory: '/repo', path: 'a.txt', viewRef, viewReadyNonce: 0, ...props });
  return null;
};
let root: ReturnType<typeof createRoot> | null = null;
const render = (next: Partial<Props>) => act(async () => {
  props = { ...props, ...next };
  root ??= createRoot(document.createElement('div'));
  root.render(<Harness />);
});
const load = (text: string) => {
  state = EditorState.create({ doc: text, extensions: extension });
  return render({ savedText: text, revision: props.revision + 1 });
};
const answer = (text: string, lines: number[]) => act(async () => {
  requests.at(-1)?.resolve(Response.json({ kind: 'blame', commits, lines, text }));
});
const authors = () => Array.from({ length: state.doc.lines - 1 }, (_, index) => blameOfLine(state, index + 1)?.author ?? null);
const status = (headCommit: string): GitStatus => ({ current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true, headCommit });

afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  requests.length = 0;
  useGitStore.setState({ directories: new Map() });
  props = { savedText: '', revision: 0, enabled: true };
});

test('blame of a file that changed on disk with the same line count names nobody until the editor reloads it', async () => {
  await load('one\ntwo\n');
  await answer('two\none\n', [1, 0]);
  expect(authors()).toEqual([null, null]);

  await load('two\none\n');
  await answer('two\none\n', [1, 0]);
  expect(authors()).toEqual(['Bob', 'Ada']);

  state = state.update({ changes: { from: 0, to: state.doc.length, insert: 'one\ntwo\n' } }).state;
  await render({ savedText: 'one\ntwo\n', revision: props.revision + 1 });
  expect(authors()).toEqual([null, null]);
});

test('a CRLF or marked file still matches the text the editor holds', async () => {
  await load('one\ntwo\n');
  await answer('\uFEFFone\r\ntwo\r\n', [0, 1]);
  expect(authors()).toEqual(['Ada', 'Bob']);
});

test('a save reads blame again while the Git status stays the same, and an older answer is dropped', async () => {
  await load('one\ntwo\n');
  await answer('one\ntwo\n', [0, 1]);
  state = state.update({ changes: { from: 0, to: 3, insert: 'ONE' } }).state;
  expect(requests).toHaveLength(1);
  await render({ savedText: 'ONE\ntwo\n' });
  expect(requests).toHaveLength(2);
  expect(authors()).toEqual([null, 'Bob']);

  state = state.update({ changes: { from: 0, to: 3, insert: 'one' } }).state;
  await render({ savedText: 'one\ntwo\n' });
  expect(requests).toHaveLength(3);
  await act(async () => { requests[1].resolve(Response.json({ kind: 'blame', commits, lines: [1, 1], text: 'one\ntwo\n' })); });
  await answer('one\ntwo\n', [0, 1]);
  expect(authors()).toEqual(['Ada', 'Bob']);
});

test('a new HEAD on the same branch and a finished agent command read blame again', async () => {
  const directory = useGitStore.getInitialState().directories.get('/repo');
  expect(directory).toBeUndefined();
  await load('one\ntwo\n');
  const setHead = (head: string) => act(async () => {
    await useGitStore.getState().fetchStatus('/repo', {
      checkIsGitRepository: async () => true,
      getGitStatus: async () => status(head),
      getGitBranches: async () => ({ all: [], current: 'main', branches: {} }),
    }, { force: true });
  });
  await setHead('1'.repeat(40));
  const before = requests.length;
  await setHead('1'.repeat(40));
  expect(requests).toHaveLength(before);
  await setHead('2'.repeat(40));
  expect(requests).toHaveLength(before + 1);

  await act(async () => sessionEvents.requestGitRefresh({ directory: '/repo' }));
  expect(requests).toHaveLength(before + 2);
  await act(async () => sessionEvents.requestGitRefresh({ directory: '/elsewhere' }));
  expect(requests).toHaveLength(before + 2);
});

test('nothing is read while the source editor is not on screen', async () => {
  await render({ savedText: 'one\n', enabled: false });
  await act(async () => sessionEvents.requestGitRefresh({ directory: '/repo' }));
  expect(requests).toHaveLength(0);
});
