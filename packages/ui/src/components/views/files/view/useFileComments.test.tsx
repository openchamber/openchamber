import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import type { EditorView } from '@codemirror/view';
import { OpenCode } from '@opencode/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { I18nProvider } from '@/lib/i18n';
import { afterDelay } from '@/lib/timing/afterDelay';
import { beginFilePathMove } from '@/lib/filePathMoves';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { SyncProvider } from '@/sync/sync-context';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { fileCommentStore } from '@/lib/unfinishedComments';
import { closeDeletedPath } from '../closeDeletedPath';
import { useFileComments } from './useFileComments';
import type { InlineCommentInputProps } from '@/components/comments';
import type { FileNode } from './fileViewTypes';

const directory = '/repo';
const target = { directory, sessionKey: 'ses_parent' };
const A = '/repo/a.ts';
const B = '/repo/b.ts';
const fileNode = (path: string): FileNode => ({
  name: path.split('/').pop() ?? path,
  path,
  type: 'file',
  extension: path.split('.').pop(),
});

type Comments = ReturnType<typeof useFileComments>;

describe('file comments across file switches', () => {
  let root: Root;
  let dom: ReturnType<typeof installHookTestDom>;
  let surfaceDescriptor: PropertyDescriptor | undefined;
  let frameDescriptor: PropertyDescriptor | undefined;
  let comments: Comments;
  const sdk = OpenCode.make({ baseUrl: 'http://comments.test', fetch: () => new Promise<Response>(() => undefined) });

  const Harness = ({ path, content }: { path: string | null; content: string }) => {
    const [, setDraftContent] = React.useState('');
    const [, setIsSaving] = React.useState(false);
    const editorViewRef = React.useRef<EditorView | null>(null);
    const pendingPathMoveRef = React.useRef<{ from: string; to: string } | null>(null);
    comments = useFileComments({
      draft: { setDraftContent, setIsSaving },
      editor: { editorViewRef },
      fileDocument: {
        fileContent: content,
        fileLoading: false,
        loadedFilePath: path,
        pendingPathMoveRef,
      },
      scope: { runtimeKey: getRuntimeKey() },
      tabs: { selectedFile: path ? fileNode(path) : null },
      isMobile: false,
      visible: true,
    });
    return null;
  };

  const render = async (path: string | null, content: string) => {
    await act(async () => {
      root.render(
        <I18nProvider>
          <SyncProvider sdk={sdk} directory={directory}>
            <Harness path={path} content={content} />
          </SyncProvider>
        </I18nProvider>,
      );
    });
  };

  const deletePath = (path: string) => closeDeletedPath({ tabs: '/elsewhere', files: '/elsewhere' }, path);
  const remount = async () => {
    await act(async () => root.unmount());
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.container);
  };
  const saveDraft = (startLine = 2) => {
    useInlineCommentDraftStore.getState().addDraft(target, {
      source: 'file', fileLabel: A, startLine, endLine: startLine, code: startLine ? 'a2' : '', language: 'text', text: 'original',
    });
    return drafts()[0];
  };
  // The whole-file field is an element; its props are what the user would see and press.
  const wholeFileField = (): InlineCommentInputProps => {
    const { editor } = comments.wholeFileComment;
    if (!React.isValidElement<{ children: React.ReactElement<InlineCommentInputProps> }>(editor)) throw new Error('whole-file field is closed');
    return editor.props.children.props;
  };
  const openChat = (sessionKey: string) => act(async () => useSessionUIStore.setState({ currentSessionId: sessionKey }));

  const drafts = () => useInlineCommentDraftStore.getState().getDrafts(target);

  beforeEach(async () => {
    dom = installHookTestDom();
    surfaceDescriptor = Object.getOwnPropertyDescriptor(window, '__OPENCHAMBER_SURFACE__');
    Object.defineProperty(window, '__OPENCHAMBER_SURFACE__', { configurable: true, value: 'desktop' });
    frameDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
    Object.defineProperty(globalThis, 'requestAnimationFrame', { configurable: true, value: () => 0 });
    const { createRoot } = await import('react-dom/client');
    root = createRoot(dom.container);
    useProjectsStore.setState({ projects: [{ id: 'repo', path: directory }] });
    useSessionUIStore.setState({ currentSessionId: 'ses_parent', currentSessionDirectory: directory });
    useInputStore.setState({ composerAddress: null });
    useInlineCommentDraftStore.setState({ drafts: {} });
    fileCommentStore.setState({ fields: {} });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useInlineCommentDraftStore.setState({ drafts: {} });
    useInputStore.setState({ composerAddress: null });
    if (surfaceDescriptor) Object.defineProperty(window, '__OPENCHAMBER_SURFACE__', surfaceDescriptor);
    else Reflect.deleteProperty(window, '__OPENCHAMBER_SURFACE__');
    if (frameDescriptor) Object.defineProperty(globalThis, 'requestAnimationFrame', frameDescriptor);
    else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
    dom.restore();
  });

  test('restores each file selection and typed text without saving', async () => {
    await render(A, 'a1\na2\na3');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 3 });
      comments.setCommentText('note A');
    });
    expect(drafts()).toEqual([]);

    await render(B, 'b1\nb2');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.setCommentText('note B');
    });

    await render(A, 'a1\na2\na3');
    expect(comments.lineSelection).toEqual({ start: 2, end: 3 });
    expect(comments.commentText).toBe('note A');
    expect(drafts()).toEqual([]);

    await render(B, 'b1\nb2');
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('note B');
    expect(drafts()).toEqual([]);
  });

  test('keeps an edit to an existing draft across a file switch until saved', async () => {
    const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
      source: 'file',
      fileLabel: A,
      startLine: 2,
      endLine: 2,
      code: 'a2',
      language: 'text',
      text: 'original',
    });
    if (!draftId) throw new Error('draft was not created');

    await render(A, 'a1\na2\na3');
    const savedDraft = drafts()[0];
    if (!savedDraft) throw new Error('saved draft is missing');
    await act(async () => {
      comments.startEdit(savedDraft);
      comments.setCommentText('edited');
    });

    await render(B, 'b1\nb2');
    expect(comments.editingDraftId).toBeNull();
    expect(comments.commentText).toBe('');
    expect(drafts()).toHaveLength(1);
    expect(drafts()[0]?.text).toBe('original');

    await render(A, 'a1\na2\na3');
    expect(comments.editingDraftId).toBe(draftId);
    expect(comments.commentText).toBe('edited');
    expect(comments.lineSelection).toEqual({ start: 2, end: 2 });
    expect(drafts()[0]?.text).toBe('original');

    await act(async () => { expect(comments.handleSaveComment('edited')).toBe(true); });
    expect(drafts()).toHaveLength(1);
    expect(drafts()[0]?.text).toBe('edited');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');
    expect(comments.editingDraftId).toBeNull();
  });

  test('clears an edit when its saved draft disappears while the file is inactive', async () => {
    const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
      source: 'file',
      fileLabel: A,
      startLine: 2,
      endLine: 2,
      code: 'a2',
      language: 'text',
      text: 'original',
    });
    if (!draftId) throw new Error('draft was not created');

    await render(A, 'a1\na2\na3');
    const savedDraft = drafts()[0];
    if (!savedDraft) throw new Error('saved draft is missing');
    await act(async () => {
      comments.startEdit(savedDraft);
      comments.setCommentText('edited A');
    });

    await render(B, 'b1\nb2');
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.setCommentText('note B');
      useInlineCommentDraftStore.getState().removeDraft(target, draftId);
    });
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('note B');

    await render(A, 'a1\na2\na3');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');
    expect(comments.editingDraftId).toBeNull();
    expect(drafts()).toEqual([]);

    await render(B, 'b1\nb2');
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('note B');
  });

  test('reanchors a restored file selection against its changed content', async () => {
    await render(A, 'a();\ntarget();\nb();');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 2 });
      comments.setCommentText('note');
    });

    await render(B, 'x();\ny();');
    expect(comments.lineSelection).toBeNull();

    await render(A, 'new();\na();\ntarget();\nb();');
    expect(comments.lineSelection).toEqual({ start: 3, end: 3 });
  });

  test('closes an untouched empty field on a file switch and keeps an edit whose text was cleared', async () => {
    const saved = saveDraft();
    await render(A, 'a1\na2');
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.wholeFileComment.toggle();
    });
    await render(B, 'b1');
    await render(A, 'a1\na2');
    expect(comments.lineSelection).toBeNull();
    expect(comments.wholeFileComment.isOpen).toBe(false);

    await act(async () => {
      comments.startEdit(saved);
      comments.setCommentText('');
    });
    await render(B, 'b1');
    await render(A, 'a1\na2');
    expect(comments.editingDraftId).toBe(saved.id);
    expect(comments.commentText).toBe('');
  });

  test('a new line comment and a whole-file comment survive a file switch and a closed view, with their images', async () => {
    const lineImages = new Map([['image-1.png', new File(['1'], 'image-1.png')]]);
    const fileImages = new Map([['image-2.png', new File(['2'], 'image-2.png')]]);
    await render(A, 'a1\na2\na3');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 2 });
      comments.setCommentText('line [image-1.png]', lineImages);
      comments.wholeFileComment.toggle();
    });
    await act(async () => wholeFileField().onTextChange?.('file [image-2.png]', fileImages));

    await render(B, 'b1');
    expect(comments.wholeFileComment.isOpen).toBe(false);
    await remount();
    // The file gained a line while no view showed it.
    await render(A, 'new\na1\na2\na3');
    expect(comments.lineSelection).toEqual({ start: 3, end: 3 });
    expect(comments.commentText).toBe('line [image-1.png]');
    expect(comments.commentImages).toBe(lineImages);
    expect(wholeFileField()).toMatchObject({ initialText: 'file [image-2.png]', initialImages: fileImages });
    expect(drafts()).toEqual([]);

    await act(async () => { expect(comments.handleSaveComment('line')).toBe(true); });
    await act(async () => { expect(wholeFileField().onSave('file')).toBe(true); });
    expect(fileCommentStore.getState().fields).toEqual({});
    await remount();
    await render(A, 'new\na1\na2\na3');
    expect(comments.lineSelection).toBeNull();
    expect(comments.wholeFileComment.isOpen).toBe(false);
    expect(drafts().map(({ text, startLine }) => ({ text, startLine }))).toEqual([{ text: 'line', startLine: 3 }, { text: 'file', startLine: 0 }]);
  });

  test('cancel leaves nothing to restore', async () => {
    await render(A, 'a1\na2');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 2 });
      comments.setCommentText('line');
      comments.wholeFileComment.toggle();
    });
    await act(async () => wholeFileField().onTextChange?.('file', new Map()));
    await act(async () => {
      comments.cancel();
      wholeFileField().onCancel();
    });
    await remount();
    await render(A, 'a1\na2');
    expect(comments.lineSelection).toBeNull();
    expect(comments.wholeFileComment.isOpen).toBe(false);
  });

  test('an edit waits for its chat across a closed view and leaves the other chat a new comment', async () => {
    const saved = saveDraft();
    await render(A, 'a1\na2\na3');
    await act(async () => {
      comments.startEdit(saved);
      comments.setCommentText('edited');
    });
    await openChat('ses_other');
    expect(comments.lineSelection).toBeNull();
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.setCommentText('elsewhere');
    });
    await act(async () => { expect(comments.handleSaveComment('elsewhere')).toBe(true); });
    expect(useInlineCommentDraftStore.getState().getDrafts({ directory, sessionKey: 'ses_other' }).map((draft) => draft.text)).toEqual(['elsewhere']);

    await remount();
    await render(A, 'a1\na2\na3');
    await openChat('ses_parent');
    expect(comments.editingDraftId).toBe(saved.id);
    expect(comments.commentText).toBe('edited');
    expect(drafts().map((draft) => draft.text)).toEqual(['original']);
  });

  test('an edit of a whole-file comment waits for its file and its chat', async () => {
    const saved = saveDraft(0);
    await render(A, 'a1');
    const cards = comments.wholeFileComment.cards;
    if (!React.isValidElement<{ children: React.ReactNode }>(cards)) throw new Error('no saved card');
    const card = React.Children.toArray(cards.props.children).find((child) => React.isValidElement<{ onEdit: () => void }>(child) && 'onEdit' in child.props);
    if (!React.isValidElement<{ onEdit: () => void }>(card)) throw new Error('no saved card');
    await act(async () => card.props.onEdit());
    await act(async () => wholeFileField().onTextChange?.('edited', new Map()));
    await openChat('ses_other');
    expect(comments.wholeFileComment.isOpen).toBe(false);
    await render(B, 'b1');
    await openChat('ses_parent');
    expect(comments.wholeFileComment.isOpen).toBe(false);
    await render(A, 'a1');
    expect(wholeFileField().initialText).toBe('edited');
    await act(async () => { expect(wholeFileField().onSave('edited')).toBe(true); });
    expect(drafts()).toHaveLength(1);
    expect(drafts()[0]).toMatchObject({ id: saved.id, text: 'edited' });
  });

  test('follows a renamed file with its unfinished line comment and leaves the old path empty', async () => {
    const renamed = '/repo/renamed.ts';
    await render(A, 'a1\na2\na3');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 3 });
      comments.setCommentText('note A');
    });

    await act(async () => {
      const move = beginFilePathMove(A);
      move.commit(renamed);
    });
    await render(renamed, 'a1\na2\na3');
    expect(comments.lineSelection).toEqual({ start: 2, end: 3 });
    expect(comments.commentText).toBe('note A');

    await render(A, 'a1\na2\na3');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');
  });

  test('a renamed file keeps its unsaved edit and its saved comment', async () => {
    const renamed = '/repo/renamed.ts';
    const draftId = useInlineCommentDraftStore.getState().addDraft(target, {
      source: 'file',
      fileLabel: A,
      startLine: 2,
      endLine: 2,
      code: 'a2',
      language: 'text',
      text: 'original',
    });
    if (!draftId) throw new Error('draft was not created');

    await render(A, 'a1\na2\na3');
    const savedDraft = drafts()[0];
    if (!savedDraft) throw new Error('saved draft is missing');
    await act(async () => {
      comments.startEdit(savedDraft);
      comments.setCommentText('edited');
    });

    await act(async () => {
      const move = beginFilePathMove(A);
      move.commit(renamed);
    });
    await render(renamed, 'a1\na2\na3');
    expect(comments.lineSelection).toEqual({ start: 2, end: 2 });
    expect(comments.commentText).toBe('edited');
    expect(comments.editingDraftId).toBe(draftId);
    expect(drafts()).toHaveLength(1);
    expect(drafts()[0]).toMatchObject({ text: 'original', fileLabel: renamed });
  });

  test('discards stale state when a removed path is recreated while another file keeps its state', async () => {
    await render(A, 'a1\na2\na3');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 3 });
      comments.setCommentText('stale A');
    });

    await render(B, 'b1\nb2');
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.setCommentText('note B');
      deletePath(A);
    });
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('note B');

    await render(A, 'a1\na2\na3');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');

    await render(B, 'b1\nb2');
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('note B');
  });

  test('clears comment state under a removed folder', async () => {
    const nested = '/repo/src/a.ts';
    const sibling = '/repo/srcx/b.ts';
    await render(nested, 'a1\na2');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 2 });
      comments.setCommentText('nested');
    });
    await render(sibling, 'b1\nb2');
    await act(async () => {
      comments.setLineSelection({ start: 1, end: 1 });
      comments.setCommentText('sibling');
      deletePath('/repo/src');
    });

    await render(nested, 'a1\na2');
    expect(comments.lineSelection).toBeNull();
    expect(comments.commentText).toBe('');

    await render(sibling, 'b1\nb2');
    expect(comments.lineSelection).toEqual({ start: 1, end: 1 });
    expect(comments.commentText).toBe('sibling');
  });

  test('a press outside keeps an emptied edit of a saved comment and closes an empty new one', async () => {
    const draft = saveDraft();
    await render(A, 'a1\na2\na3');
    const clicks = new Set<EventListenerOrEventListenerObject>();
    const added = spyOn(document, 'addEventListener').mockImplementation((type: string, listener: EventListenerOrEventListenerObject) => { if (type === 'click') clicks.add(listener); });
    const removed = spyOn(document, 'removeEventListener').mockImplementation((_type: string, listener: EventListenerOrEventListenerObject) => { clicks.delete(listener); });
    const outside = Object.defineProperty(new Event('click'), 'target', { value: { closest: () => null } });
    const pressOutside = async () => {
      await act(async () => { await new Promise((resolve) => { afterDelay(120, () => resolve(null)); }); });
      await act(async () => { for (const click of clicks) if (click instanceof Function) click(outside); });
    };
    await act(async () => comments.startEdit(draft));
    await act(async () => comments.setCommentText(''));
    await pressOutside();
    expect(comments.editingDraftId).toBe(draft.id);
    expect(comments.commentText).toBe('');

    await act(async () => comments.cancel());
    await act(async () => comments.setLineSelection({ start: 1, end: 1 }));
    await pressOutside();
    expect(comments.lineSelection).toBeNull();
    added.mockRestore();
    removed.mockRestore();
  });

  test('carries file comment identity through a directory rename', async () => {
    const before = '/repo/src/a.ts';
    const after = '/repo/lib/a.ts';
    await render(before, 'a1\na2\na3');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 3 });
      comments.setCommentText('note in folder');
    });

    await act(async () => {
      const move = beginFilePathMove('/repo/src');
      move.commit('/repo/lib');
    });
    await render(after, 'a1\na2\na3');
    expect(comments.lineSelection).toEqual({ start: 2, end: 3 });
    expect(comments.commentText).toBe('note in folder');
  });

  test('a comment on an empty line is saved for that line after text arrives above it', async () => {
    await render(A, 'one\n\nthree');
    await act(async () => {
      comments.setLineSelection({ start: 2, end: 2 });
      comments.setCommentText('explain the gap');
    });
    await render(A, 'zero\none\n\nthree');
    expect(comments.lineSelection).toEqual({ start: 3, end: 3 });
    await act(async () => { expect(comments.handleSaveComment('explain the gap')).toBe(true); });
    expect(drafts()[0]).toMatchObject({ startLine: 3, endLine: 3, code: '' });
  });
});
