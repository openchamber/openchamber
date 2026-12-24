import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

const dom = new Window({ url: 'http://localhost' });
const globals = {
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  location: dom.location,
  MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver,
  Node: dom.Node,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  InputEvent: dom.InputEvent,
  KeyboardEvent: dom.KeyboardEvent,
  ClipboardEvent: dom.ClipboardEvent,
  DataTransfer: dom.DataTransfer,
  File: dom.File,
  localStorage: dom.localStorage,
  sessionStorage: dom.sessionStorage,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: () => 0,
  cancelAnimationFrame: () => {},
  IS_REACT_ACT_ENVIRONMENT: true,
  // The app stores ask the server for settings on import; no server runs here, so they wait.
  fetch: () => new Promise<Response>(() => {}),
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
  return dom.happyDOM.close();
});

// React DOM checks for input events when it loads, so it loads after the DOM above.
const { createRoot } = await import('react-dom/client');
const { OpenCode } = await import('@opencode/client');
const { I18nProvider } = await import('@/lib/i18n');
const { SyncProvider } = await import('@/sync/sync-context');
const { useInputStore } = await import('@/sync/input-store');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const { beginFilePathMove } = await import('@/lib/filePathMoves');
const { discardFileDraftsUnder } = await import('@/lib/fileDrafts');
const { useFileComments } = await import('./useFileComments');

const directory = '/repo';
const target = { directory, sessionKey: 'ses_1' };
const TEXT_A = ['one();', 'two();', 'three();', 'four();', 'five();'].join('\n');
const TEXT_B = 'other();';
let files = 0;

describe('a comment that is not attached yet when its file goes away', () => {
  const roots = new Map<string, Root>();
  const views = new Map<string, ReturnType<typeof useFileComments>>();
  const sdk = OpenCode.make({ baseUrl: 'http://comments.test', fetch: () => new Promise<Response>(() => undefined) });
  const pendingPathMoveRef = React.createRef<{ from: string; to: string }>();
  const editorViewRef = { current: null };
  const noop = () => {};
  let A = '';
  let B = '';
  const comments = (view = 'one') => {
    const shown = views.get(view);
    if (!shown) throw new Error(`no view ${view}`);
    return shown;
  };

  const Host = ({ view, path, content, loadedPath }: { view: string; path: string; content: string; loadedPath: string }) => {
    const shown = useFileComments({
      draft: { setDraftContent: noop, setIsSaving: noop },
      editor: { editorViewRef },
      fileDocument: { fileContent: content, fileLoading: false, loadedFilePath: loadedPath, pendingPathMoveRef },
      tabs: { selectedFile: path ? { name: path.split('/').pop() ?? path, path, type: 'file' } : null },
      isMobile: false,
      visible: true,
    });
    views.set(view, shown);
    return <>{shown.wholeFileCommentPanel}</>;
  };

  const render = (view: string, path: string, content: string, loadedPath: string) => {
    const root = roots.get(view) ?? createRoot(document.body.appendChild(document.createElement('div')));
    roots.set(view, root);
    root.render(
      <React.StrictMode>
        <I18nProvider>
          <SyncProvider sdk={sdk} directory={directory}>
            <Host view={view} path={path} content={content} loadedPath={loadedPath} />
          </SyncProvider>
        </I18nProvider>
      </React.StrictMode>,
    );
  };

  // A switch selects the file one render before its text loads, as the files view does.
  const show = async (path: string, content: string, view = 'one') => {
    await act(async () => render(view, path, content, ''));
    await act(async () => render(view, path, content, path));
  };

  const close = async (view = 'one') => {
    await act(async () => roots.get(view)?.unmount());
    roots.delete(view);
    views.delete(view);
  };

  const type = async (lines: { start: number; end: number }, text: string, view = 'one') => {
    await act(async () => comments(view).setLineSelection(lines));
    await act(async () => comments(view).setCommentText(text));
  };

  const field = () => document.body.querySelector('textarea');
  const write = async (text: string) => {
    const textarea = field();
    if (!textarea) throw new Error('no comment field');
    await act(async () => {
      // React tracks the field's value; set it the way the browser's input does.
      Object.getOwnPropertyDescriptor(dom.HTMLTextAreaElement.prototype, 'value')?.set?.call(textarea, text);
      textarea.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }));
    });
    return textarea;
  };
  const press = (textarea: HTMLTextAreaElement, key: string) => act(async () => {
    textarea.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });
  const paste = (textarea: HTMLTextAreaElement) => act(async () => {
    const image = new DataTransfer();
    image.items.add(new File(['png'], 'image.png', { type: 'image/png' }));
    textarea.dispatchEvent(new ClipboardEvent('paste', { clipboardData: image, bubbles: true, cancelable: true }));
  });

  beforeEach(async () => {
    // The waiting comments live for the whole page, so each test writes on files of its own.
    files += 1;
    A = `${directory}/${files}/a.ts`;
    B = `${directory}/${files}/b.ts`;
    useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
    useSessionUIStore.setState({ currentSessionId: 'ses_1', currentSessionDirectory: directory });
    useInputStore.setState({ composerAddress: { inline: target, attachments: null } });
    useInlineCommentDraftStore.setState({ drafts: {} });
    pendingPathMoveRef.current = null;
    await show(A, TEXT_A);
  });
  afterEach(async () => {
    for (const view of [...roots.keys()]) await close(view);
    document.body.replaceChildren();
    useInlineCommentDraftStore.setState({ drafts: {} });
    useInputStore.setState({ composerAddress: null });
  });

  test('a typed line comment comes back with its lines, and an empty one does not', async () => {
    await type({ start: 2, end: 3 }, 'why both?');
    await show(B, TEXT_B);
    expect(comments().lineSelection).toBeNull();
    expect(comments().commentText).toBe('');

    await act(async () => comments().setLineSelection({ start: 1, end: 1 }));
    await show(A, TEXT_A);
    expect(comments().lineSelection).toEqual({ start: 2, end: 3 });
    expect(comments().commentText).toBe('why both?');

    await show(B, TEXT_B);
    expect(comments().lineSelection).toBeNull();
  });

  test('a closed view keeps a typed comment for the next view that opens its file, and only that one', async () => {
    await type({ start: 2, end: 3 }, 'why both?');
    await close();
    await show(B, TEXT_B, 'two');
    await show(A, TEXT_A, 'three');
    await show(A, TEXT_A, 'two');
    expect(comments('three').commentText).toBe('why both?');
    expect(comments('three').lineSelection).toEqual({ start: 2, end: 3 });
    expect(comments('two').commentText).toBe('');
    expect(comments('two').lineSelection).toBeNull();
  });

  test('an unsaved edit comes back in its own session, until its comment is removed', async () => {
    await act(async () => { comments().handleSaveComment('first thought', { start: 4, end: 4 }); });
    const [draft] = comments().filesLineDrafts;
    await act(async () => {
      comments().startEdit(draft);
      comments().setLineSelection({ start: 4, end: 4 });
    });
    await act(async () => comments().setCommentText('second thought'));

    await act(async () => useInputStore.setState({ composerAddress: { inline: { directory, sessionKey: 'ses_2' }, attachments: null } }));
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    expect(comments().editingDraftId).toBeNull();
    expect(comments().commentText).toBe('');
    await type({ start: 1, end: 1 }, 'meanwhile');

    await show(B, TEXT_B);
    await act(async () => useInputStore.setState({ composerAddress: { inline: target, attachments: null } }));
    await show(A, TEXT_A);
    expect(comments().editingDraftId).toBe(draft.id);
    expect(comments().commentText).toBe('second thought');
    expect(comments().lineSelection).toEqual({ start: 4, end: 4 });

    await show(B, TEXT_B);
    await act(async () => { useInlineCommentDraftStore.getState().removeDraft(target, draft.id); });
    await show(A, TEXT_A);
    expect(comments().editingDraftId).toBeNull();
    expect(comments().lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments().commentText).toBe('meanwhile');
  });

  test('an edit ends when its file moves, because its comment keeps the old name', async () => {
    await act(async () => { comments().handleSaveComment('first thought', { start: 4, end: 4 }); });
    await act(async () => {
      comments().startEdit(comments().filesLineDrafts[0]);
      comments().setLineSelection({ start: 4, end: 4 });
    });
    await act(async () => comments().setCommentText('second thought'));
    await show(B, TEXT_B);
    const moved = `${directory}/${files}/moved.ts`;
    beginFilePathMove(A).commit(moved);
    await show(moved, TEXT_A);
    expect(comments().editingDraftId).toBeNull();
    expect(comments().commentText).toBe('');

    await act(async () => comments().wholeFileComment.toggle());
    await press(await write('about the file'), 'Enter');
    await act(async () => document.body.querySelector<HTMLButtonElement>('button[aria-label="Edit comment"]')?.click());
    await write('edited');
    const renamed = `${directory}/${files}/renamed.ts`;
    pendingPathMoveRef.current = { from: moved, to: renamed };
    beginFilePathMove(moved).commit(renamed);
    await act(async () => render('one', renamed, TEXT_A, renamed));
    pendingPathMoveRef.current = null;
    expect(field()?.value).toBeUndefined();
    expect(comments().wholeFileComment.isOpen).toBe(false);
  });

  test('a comment typed when the view closes during a rename waits under the new name', async () => {
    const renamed = `${directory}/${files}/renamed.ts`;
    await type({ start: 2, end: 2 }, 'closed during a rename');
    pendingPathMoveRef.current = { from: A, to: renamed };
    beginFilePathMove(A).commit(renamed);
    await close();
    pendingPathMoveRef.current = null;
    await show(renamed, TEXT_A);
    expect(comments().commentText).toBe('closed during a rename');
  });

  test('each file shows its own whole-file comment', async () => {
    await act(async () => comments().wholeFileComment.toggle());
    await write('about a');
    await show(B, TEXT_B);
    await act(async () => comments().wholeFileComment.toggle());
    await write('about b');
    await show(A, TEXT_A);
    expect(field()?.value).toBe('about a');
    await show(B, TEXT_B);
    expect(field()?.value).toBe('about b');
  });

  test('a kept comment finds its code when the file changed while another one showed', async () => {
    await type({ start: 2, end: 3 }, 'why both?');
    await show(B, TEXT_B);
    await show(A, `added();\nmore();\nagain();\n${TEXT_A}`);

    expect(comments().lineSelection).toEqual({ start: 5, end: 6 });
    await act(async () => { comments().handleSaveComment(comments().commentText); });
    expect(useInlineCommentDraftStore.getState().getDrafts(target)).toMatchObject([
      { fileLabel: A, startLine: 5, endLine: 6, code: 'two();\nthree();', text: 'why both?' },
    ]);
  });

  test('Attach, Cancel and Escape end a comment that came back', async () => {
    await type({ start: 2, end: 2 }, 'attach me');
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    await act(async () => { comments().handleSaveComment(comments().commentText); });
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    expect(comments().commentText).toBe('');

    await type({ start: 3, end: 3 }, 'cancel me');
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    await act(async () => {
      comments().setLineSelection(null);
      comments().cancel();
    });
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    expect(comments().commentText).toBe('');

    await act(async () => comments().wholeFileComment.toggle());
    await write('escape me');
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    const returned = field();
    if (!returned) throw new Error('the whole-file comment did not come back');
    await press(returned, 'Escape');
    await show(B, TEXT_B);
    await show(A, TEXT_A);
    expect(field()?.value).toBeUndefined();
    expect(useInlineCommentDraftStore.getState().getDrafts(target).map((draft) => draft.text)).toEqual(['attach me']);
  });

  test('a moved file keeps its comments and a deleted file drops them', async () => {
    const moved = `${directory}/${files}/moved.ts`;
    const renamed = `${directory}/${files}/renamed.ts`;
    await type({ start: 2, end: 2 }, 'waits through a move');
    await show(B, TEXT_B);
    beginFilePathMove(A).commit(moved);
    await show(moved, TEXT_A);
    expect(comments().commentText).toBe('waits through a move');

    pendingPathMoveRef.current = { from: moved, to: renamed };
    beginFilePathMove(moved).commit(renamed);
    await act(async () => render('one', renamed, TEXT_A, renamed));
    pendingPathMoveRef.current = null;
    expect(comments().commentText).toBe('waits through a move');
    await show(B, TEXT_B);
    await show(renamed, TEXT_A);
    expect(comments().commentText).toBe('waits through a move');

    await show(B, TEXT_B);
    discardFileDraftsUnder(renamed);
    await show(renamed, TEXT_A);
    expect(comments().commentText).toBe('');

    await type({ start: 1, end: 1 }, 'deleted with its file');
    discardFileDraftsUnder(renamed);
    await show('', '');
    await show(renamed, TEXT_A);
    expect(comments().commentText).toBe('');
  });

  test('a whole-file comment comes back with the image it cites', async () => {
    const attached: string[] = [];
    const { addAttachedFile } = useInputStore.getState();
    useInputStore.setState({ attachedFiles: [], addAttachedFile: async (file: File) => { attached.push(file.name); return true; } });
    try {
      await act(async () => comments().wholeFileComment.toggle());
      const textarea = await write('see ');
      textarea.setSelectionRange(4, 4);
      await paste(textarea);
      expect(textarea.value).toBe('see [image-1.png]');

      await show(B, TEXT_B);
      expect(field()?.value).toBeUndefined();
      await act(async () => comments().wholeFileComment.toggle());
      const other = await write('and ');
      other.setSelectionRange(4, 4);
      await paste(other);
      expect(other.value).toBe('and [image-2.png]');
      await press(other, 'Escape');
      await show(A, TEXT_A);
      const returned = field();
      expect(returned?.value).toBe('see [image-1.png]');
      if (returned) await press(returned, 'Enter');
      expect(useInlineCommentDraftStore.getState().getDrafts(target)).toMatchObject([{ fileLabel: A, text: 'see [image-1.png]' }]);
      expect(attached).toEqual(['image-1.png']);
    } finally {
      useInputStore.setState({ addAttachedFile });
    }
  });
});
