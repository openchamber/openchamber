import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { OpenCode } from '@opencode/client';
import { toast } from '@/components/ui';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useInlineCommentDraftStore } from '@/stores/useInlineCommentDraftStore';
import { useInlineCommentController } from '../useInlineCommentController';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { fileCommentStore } from '@/lib/unfinishedComments';
import { textLineSource, type CommentLineSource } from '@/lib/commentAnchor';

const directory = '/repo';

type Range = { start: number; end: number };

describe('inline comment target', () => {
  let root: Root;
  let dom: ReturnType<typeof installHookTestDom>;
  let surfaceDescriptor: PropertyDescriptor | undefined;
  let frameDescriptor: PropertyDescriptor | undefined;
  let controller: ReturnType<typeof useInlineCommentController<Range>>;
  const saveComment = (text: string, range?: Range) => controller.saveComment(text, range);
  const sdk = OpenCode.make({ baseUrl: 'http://comments.test', fetch: () => new Promise<Response>(() => undefined) });

  // The file's text for the tests where comments follow their code; null leaves the lines unknown.
  let fileLines: CommentLineSource | null = null;
  let fileLabel = 'src/a.ts';
  let scopeKey: string | null = null;
  const showFile = async (...lines: string[]) => {
    fileLines = textLineSource(lines.join('\n'));
    await act(async () => root.render(tree()));
  };
  const showScoped = async (scope: string, label: string, lines: string[]) => {
    scopeKey = scope;
    fileLabel = label;
    fileLines = textLineSource(lines.join('\n'));
    await act(async () => root.render(tree()));
  };

  const Harness = () => {
    controller = useInlineCommentController<Range>({
      source: 'file',
      fileLabel,
      language: 'ts',
      kept: scopeKey ? { store: fileCommentStore, place: { runtimeKey: getRuntimeKey(), path: scopeKey, kind: 'line' } } : undefined,
      getCodeForRange: (range) => fileLines?.lineAt(range.start) ?? 'const answer = 42;',
      lineSource: () => fileLines,
      contentVersion: fileLines,
      toStoreRange: (range) => ({ startLine: range.start, endLine: range.end }),
      fromDraftRange: (draft) => ({ start: draft.startLine, end: draft.endLine }),
    });
    return null;
  };

  const draftsAt = (sessionKey: string) => useInlineCommentDraftStore.getState().getDrafts({ directory, sessionKey });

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
    fileLines = null;
    fileLabel = 'src/a.ts';
    scopeKey = null;
    await act(async () => root.render(tree()));
  });

  const tree = () => (
    <I18nProvider>
      <SyncProvider sdk={sdk} directory={directory}>
        <Harness />
      </SyncProvider>
    </I18nProvider>
  );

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

  test('a file comment is filed into the target the composer published', async () => {
    const fork = { directory, sessionKey: 'ses_fork' };
    await act(async () => { useInputStore.setState({ composerAddress: { inline: fork, attachments: null } }); });

    await act(async () => { saveComment('why this value?', { start: 3, end: 3 }); });

    expect(draftsAt('ses_fork')).toHaveLength(1);
    expect(draftsAt('ses_parent')).toEqual([]);
  });

  test('a comment refused at the limit stays in the editor and says why', async () => {
    const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
    const drafts = useInlineCommentDraftStore.getState();
    for (let index = 0; index < 50; index += 1) {
      drafts.addDraft({ directory, sessionKey: `ses_${index}` }, { source: 'file', fileLabel: 'a', startLine: 1, endLine: 1, code: '', language: '', text: 'kept' });
    }
    try {
      await act(async () => {
        controller.setSelection({ start: 3, end: 3 });
        controller.setCommentText('why this value?');
      });

      let saved: boolean | undefined;
      await act(async () => { saved = saveComment('why this value?'); });

      expect(saved).toBe(false);
      expect(error).toHaveBeenCalledTimes(1);
      expect(controller.commentText).toBe('why this value?');
      expect(controller.selection).toEqual({ start: 3, end: 3 });
      expect(Object.keys(useInlineCommentDraftStore.getState().drafts)).toHaveLength(50);
    } finally {
      error.mockRestore();
    }
  });

  test('an edit of a comment already gone closes the editor', async () => {
    const error = spyOn(toast, 'error').mockImplementation(() => 'toast');
    try {
      const saved = await saveDraft('ses_parent');
      await act(async () => controller.startEdit(saved));
      await act(async () => {
        useInlineCommentDraftStore.getState().removeDraft({ directory, sessionKey: 'ses_parent' }, saved.id);
        expect(saveComment('edited')).toBe(true);
      });

      expect(error).not.toHaveBeenCalled();
      expect(controller.selection).toBeNull();
      expect(draftsAt('ses_parent')).toEqual([]);
    } finally {
      error.mockRestore();
    }
  });

  test('a saved comment follows its code and is marked when the code is rewritten', async () => {
    await showFile('a();', 'target();', 'b();');
    await act(async () => { saveComment('look here', { start: 2, end: 2 }); });
    expect(draftsAt('ses_parent')[0]).toMatchObject({ startLine: 2, code: 'target();', contextBefore: 'a();', contextAfter: 'b();' });

    await showFile('new();', 'a();', 'target();', 'b();');
    expect(draftsAt('ses_parent')[0]).toMatchObject({ startLine: 3, endLine: 3 });
    expect(draftsAt('ses_parent')[0].changedCode).toBeUndefined();

    await showFile('new();', 'a();', 'replacement();', 'b();');
    expect(draftsAt('ses_parent')[0]).toMatchObject({ startLine: 3, changedCode: 'replacement();' });
  });

  test('the open field follows its code, and finds it again after a rewrite', async () => {
    await showFile('a();', 'target();', 'b();');
    await act(async () => { controller.setSelection({ start: 2, end: 2 }); });

    await showFile('new();', 'a();', 'replacement();', 'b();');
    expect(controller.selection).toEqual({ start: 3, end: 3 });

    await showFile('new();', 'a();', 'replacement();', 'b();', 'target();');
    expect(controller.selection).toEqual({ start: 5, end: 5 });
  });

  test('without a published target it keeps the open session', async () => {
    await act(async () => { saveComment('why this value?', { start: 3, end: 3 }); });

    expect(draftsAt('ses_parent')).toHaveLength(1);
    expect(draftsAt('ses_fork')).toEqual([]);
  });

  test('keeps unfinished comments per scope and restores them on switch', async () => {
    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    await act(async () => {
      controller.setSelection({ start: 2, end: 2 });
      controller.setCommentText('note A');
    });

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    await act(async () => {
      controller.setSelection({ start: 1, end: 1 });
      controller.setCommentText('note B');
    });

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    expect(controller.selection).toEqual({ start: 2, end: 2 });
    expect(controller.commentText).toBe('note A');
    expect(draftsAt('ses_parent')).toEqual([]);

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    expect(controller.selection).toEqual({ start: 1, end: 1 });
    expect(controller.commentText).toBe('note B');
    await act(async () => controller.cancel());

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    expect(controller.selection).toEqual({ start: 2, end: 2 });
    expect(controller.commentText).toBe('note A');
    expect(draftsAt('ses_parent')).toEqual([]);
  });

  test('preserves an edit to a saved draft across scopes until it is saved', async () => {
    let draftId: string | null = null;
    await act(async () => {
      draftId = useInlineCommentDraftStore.getState().addDraft({ directory, sessionKey: 'ses_parent' }, {
        source: 'file',
        fileLabel: 'src/a.ts',
        startLine: 2,
        endLine: 2,
        code: 'a2',
        language: 'ts',
        text: 'original',
      });
    });
    if (!draftId) throw new Error('draft was not created');

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    const savedDraft = draftsAt('ses_parent')[0];
    if (!savedDraft) throw new Error('saved draft is missing');
    await act(async () => {
      controller.startEdit(savedDraft);
      controller.setCommentText('edited');
    });

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    expect(controller.editingDraftId).toBeNull();
    expect(controller.commentText).toBe('');
    expect(draftsAt('ses_parent')).toHaveLength(1);
    expect(draftsAt('ses_parent')[0]?.text).toBe('original');

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    expect(controller.editingDraftId).toBe(draftId);
    expect(controller.commentText).toBe('edited');
    expect(controller.selection).toEqual({ start: 2, end: 2 });
    expect(draftsAt('ses_parent')[0]?.text).toBe('original');

    await act(async () => { expect(saveComment('edited')).toBe(true); });
    expect(draftsAt('ses_parent')).toHaveLength(1);
    expect(draftsAt('ses_parent')[0]?.text).toBe('edited');
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    expect(controller.editingDraftId).toBeNull();
  });

  test('keeps selection anchors per scope across switches and content changes', async () => {
    await showScoped('file:a', 'src/a.ts', ['a();', 'target();', 'b();']);
    await act(async () => {
      controller.setSelection({ start: 2, end: 2 });
      controller.setCommentText('note A');
    });
    await showScoped('file:b', 'src/b.ts', ['x();', 'y();']);
    await act(async () => {
      controller.setSelection({ start: 1, end: 1 });
      controller.setCommentText('note B');
    });

    await showScoped('file:b', 'src/b.ts', ['new();', 'x();', 'y();']);
    expect(controller.selection).toEqual({ start: 2, end: 2 });

    await showScoped('file:a', 'src/a.ts', ['new();', 'a();', 'target();', 'b();']);
    expect(controller.selection).toEqual({ start: 3, end: 3 });

    await showScoped('file:b', 'src/b.ts', ['new();', 'x();', 'y();']);
    expect(controller.selection).toEqual({ start: 2, end: 2 });
  });

  test('reset, cancel and save clear only the active scope', async () => {
    await showScoped('file:a', 'src/a.ts', ['a1', 'a2']);
    await act(async () => {
      controller.setSelection({ start: 1, end: 2 });
      controller.setCommentText('note A');
    });

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    await act(async () => {
      controller.setSelection({ start: 2, end: 2 });
      controller.setCommentText('note B');
    });
    await act(async () => controller.reset());
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    await showScoped('file:a', 'src/a.ts', ['a1', 'a2']);
    expect(controller.selection).toEqual({ start: 1, end: 2 });
    expect(controller.commentText).toBe('note A');

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    await act(async () => {
      controller.setSelection({ start: 2, end: 2 });
      controller.setCommentText('note B');
    });
    await act(async () => controller.cancel());
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    await showScoped('file:a', 'src/a.ts', ['a1', 'a2']);
    expect(controller.selection).toEqual({ start: 1, end: 2 });
    expect(controller.commentText).toBe('note A');

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    await act(async () => {
      controller.setSelection({ start: 2, end: 2 });
      controller.setCommentText('saved B');
    });
    await act(async () => { expect(saveComment('saved B')).toBe(true); });
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    expect(draftsAt('ses_parent')).toHaveLength(1);
    expect(draftsAt('ses_parent')[0]).toMatchObject({ fileLabel: 'src/b.ts', text: 'saved B' });
    await showScoped('file:a', 'src/a.ts', ['a1', 'a2']);
    expect(controller.selection).toEqual({ start: 1, end: 2 });
    expect(controller.commentText).toBe('note A');
  });

  test('deleting a draft clears only the active scope', async () => {
    let draftA: string | null = null;
    let draftB: string | null = null;
    await act(async () => {
      const store = useInlineCommentDraftStore.getState();
      draftA = store.addDraft({ directory, sessionKey: 'ses_parent' }, {
        source: 'file',
        fileLabel: 'src/a.ts',
        startLine: 3,
        endLine: 3,
        code: 'a3',
        language: 'ts',
        text: 'draft A',
      });
      draftB = store.addDraft({ directory, sessionKey: 'ses_parent' }, {
        source: 'file',
        fileLabel: 'src/b.ts',
        startLine: 2,
        endLine: 2,
        code: 'b2',
        language: 'ts',
        text: 'draft B',
      });
    });
    if (!draftA || !draftB) throw new Error('drafts were not created');

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    const savedA = draftsAt('ses_parent').find((draft) => draft.id === draftA);
    if (!savedA) throw new Error('draft A is missing');
    await act(async () => {
      controller.startEdit(savedA);
      controller.setCommentText('edited A');
    });

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    const savedB = draftsAt('ses_parent').find((draft) => draft.id === draftB);
    if (!savedB) throw new Error('draft B is missing');
    await act(async () => {
      controller.startEdit(savedB);
      controller.setCommentText('edited B');
    });
    await act(async () => controller.deleteDraft(savedB));
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    expect(controller.editingDraftId).toBeNull();
    expect(draftsAt('ses_parent')).toHaveLength(1);
    expect(draftsAt('ses_parent')[0]?.id).toBe(draftA);

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    expect(controller.selection).toEqual({ start: 3, end: 3 });
    expect(controller.commentText).toBe('edited A');
    expect(controller.editingDraftId).toBe(draftA);
  });

  test('clears an edit when its draft is removed while its scope is inactive', async () => {
    let draftId: string | null = null;
    await act(async () => {
      draftId = useInlineCommentDraftStore.getState().addDraft({ directory, sessionKey: 'ses_parent' }, {
        source: 'file',
        fileLabel: 'src/a.ts',
        startLine: 2,
        endLine: 2,
        code: 'a2',
        language: 'ts',
        text: 'original',
      });
    });
    if (!draftId) throw new Error('draft was not created');
    const removedDraftId = draftId;

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    const savedDraft = draftsAt('ses_parent')[0];
    if (!savedDraft) throw new Error('saved draft is missing');
    await act(async () => {
      controller.startEdit(savedDraft);
      controller.setCommentText('edited');
    });

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    await act(async () => {
      controller.setSelection({ start: 1, end: 1 });
      controller.setCommentText('note B');
    });
    await act(async () => {
      useInlineCommentDraftStore.getState().removeDraft({ directory, sessionKey: 'ses_parent' }, removedDraftId);
    });
    expect(controller.selection).toEqual({ start: 1, end: 1 });
    expect(controller.commentText).toBe('note B');

    await showScoped('file:a', 'src/a.ts', ['a1', 'a2', 'a3']);
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    expect(controller.editingDraftId).toBeNull();
    expect(draftsAt('ses_parent')).toEqual([]);

    await showScoped('file:b', 'src/b.ts', ['b1', 'b2']);
    expect(controller.selection).toEqual({ start: 1, end: 1 });
    expect(controller.commentText).toBe('note B');
  });

  const saveDraft = async (sessionKey: string) => {
    await act(async () => {
      useInlineCommentDraftStore.getState().addDraft({ directory, sessionKey }, {
        source: 'file', fileLabel: 'src/a.ts', startLine: 2, endLine: 2, code: 'a2', language: 'ts', text: 'original',
      });
    });
    return draftsAt(sessionKey)[0];
  };
  const openChat = (sessionKey: string) => act(async () => useSessionUIStore.setState({ currentSessionId: sessionKey }));

  test('an unsaved edit waits for its own chat and leaves room for a new comment in another', async () => {
    const saved = await saveDraft('ses_parent');
    await act(async () => {
      controller.startEdit(saved);
      controller.setCommentText('edited');
    });

    await openChat('ses_other');
    expect(controller.editingDraftId).toBeNull();
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');
    expect(controller.hasUnfinished).toBe(true);
    await act(async () => {
      controller.setSelection({ start: 5, end: 5 });
      controller.setCommentText('new one');
    });
    await act(async () => { expect(saveComment('new one')).toBe(true); });
    expect(draftsAt('ses_other').map((draft) => draft.text)).toEqual(['new one']);

    await openChat('ses_parent');
    expect(controller.editingDraftId).toBe(saved.id);
    expect(controller.selection).toEqual({ start: 2, end: 2 });
    expect(controller.commentText).toBe('edited');
    await act(async () => { expect(saveComment('edited')).toBe(true); });
    expect(draftsAt('ses_parent').map((draft) => draft.text)).toEqual(['edited']);
    expect(controller.hasUnfinished).toBe(false);
  });

  test('a hidden edit ends only when its own chat loses the comment', async () => {
    const saved = await saveDraft('ses_parent');
    await saveDraft('ses_other');
    await act(async () => {
      controller.startEdit(saved);
      controller.setCommentText('edited');
    });
    await openChat('ses_other');
    await act(async () => useInlineCommentDraftStore.getState().clearDrafts({ directory, sessionKey: 'ses_other' }));
    expect(controller.hasUnfinished).toBe(true);
    await act(async () => useInlineCommentDraftStore.getState().removeDraft({ directory, sessionKey: 'ses_parent' }, saved.id));
    expect(controller.hasUnfinished).toBe(false);
    await openChat('ses_parent');
    expect(controller.commentText).toBe('');
  });

  test('an open edit comes back with its text when a send of its comment fails', async () => {
    const target = { directory, sessionKey: 'ses_parent' };
    const saved = await saveDraft('ses_parent');
    await act(async () => {
      controller.startEdit(saved);
      controller.setCommentText('edited');
    });

    let sent: ReturnType<typeof draftsAt> = [];
    await act(async () => { sent = useInlineCommentDraftStore.getState().consumeDrafts(target); });
    expect(controller.selection).toBeNull();
    expect(controller.commentText).toBe('');

    await act(async () => useInlineCommentDraftStore.getState().restoreDrafts(target, sent));
    expect(controller.editingDraftId).toBe(saved.id);
    expect(controller.selection).toEqual({ start: 2, end: 2 });
    expect(controller.commentText).toBe('edited');
  });
});
