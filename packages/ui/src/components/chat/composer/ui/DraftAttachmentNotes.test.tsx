import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot } from 'react-dom/client';
import { I18nProvider } from '@/lib/i18n';
import type { AttachedFile } from '@/stores/types/sessionTypes';
import { useSessionDraftsStore, type SessionDraft } from '@/stores/useSessionDraftsStore';
import { useInputStore } from '@/sync/input-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { DraftAttachmentNotes } from './DraftAttachmentNotes';

test('a large file kept in one window is reported missing in another until its owner removes it', async () => {
  const win = new Window({ url: 'http://localhost' });
  const previousGlobals = ['window', 'document', 'IS_REACT_ACT_ENVIRONMENT', 'fetch'].map((key) => ({ key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) }));
  Object.assign(globalThis, { window: win, document: win.document, IS_REACT_ACT_ENVIRONMENT: true });
  const drafts = new Map<string, SessionDraft>();
  const bodies: string[] = [];
  let online = true;
  Object.assign(globalThis, { fetch: async (input: RequestInfo | URL, init?: RequestInit) => {
    if (!online) throw new TypeError('Failed to fetch');
    if ((init?.method ?? 'GET') === 'GET') return new Response(JSON.stringify({ drafts: [...drafts.values()] }));
    const id = String(input).split('/').at(-1) ?? '';
    bodies.push(String(init?.body));
    const body = JSON.parse(String(init?.body));
    const replaced = new Set([...body.removedAttachmentNotes ?? [], ...(body.attachmentNotes ?? []).map((note: { id: string }) => note.id)]);
    const kept = (drafts.get(id)?.attachmentNotes ?? []).filter((note) => !replaced.has(note.id));
    const draft: SessionDraft = {
      id, directory: '/repo', projectId: 'p1', text: body.text, mentions: [], attachments: [],
      attachmentNotes: [...kept, ...body.attachmentNotes ?? []], createdAt: 1, updatedAt: 2,
    };
    drafts.set(id, draft);
    return new Response(JSON.stringify({ draft }));
  } });
  const previousUI = useSessionUIStore.getState();
  const open = (workDraftId: string) => useSessionUIStore.setState({
    currentSessionId: null, newSessionDraft: { ...previousUI.newSessionDraft, open: true, workDraftId },
  });
  const held: AttachedFile = {
    id: 'clip', file: new File([], 'clip.mp4'), filename: 'clip.mp4', mimeType: 'video/mp4', size: 15_000_000, source: 'local', saveOnSend: true, dataUrl: '',
  };
  const content = (text: string, attachments: AttachedFile[]) => ({ directory: '/repo', projectId: 'p1', text, mentions: [], attachments });
  const host = document.createElement('div');
  const root = createRoot(host);
  const store = useSessionDraftsStore.getState();
  try {
    // The window that holds the file, before and after it reopens the draft.
    open('owner');
    useInputStore.setState({ attachedFiles: [held] });
    await act(async () => root.render(<I18nProvider><DraftAttachmentNotes /></I18nProvider>));
    await act(async () => store.save('owner', content('Watch [clip.mp4]', [held])));
    expect(JSON.parse(bodies[0])).toMatchObject({ attachments: [], attachmentNotes: [{ id: 'aclip', reason: 'too-large', filename: 'clip.mp4', size: held.size }] });
    await act(async () => store.load());
    expect(useSessionDraftsStore.getState().drafts[0]?.attachmentNotes).toHaveLength(1);
    expect(host.textContent).toBe('');

    // A window that never held this draft's file: same server row, no local file.
    const row = drafts.get('owner');
    if (!row) throw new Error('The draft was not saved');
    drafts.set('fresh', { ...row, id: 'fresh' });
    await act(async () => {
      useInputStore.setState({ attachedFiles: [] });
      open('fresh');
      await store.load();
    });
    expect(host.textContent).toContain('clip.mp4');
    await act(async () => store.save('fresh', content('Edited elsewhere', [])));
    expect(drafts.get('fresh')?.attachmentNotes).toHaveLength(1);
    expect(host.textContent).toContain('clip.mp4');
    // Attaching the same file there answers the warning.
    await act(async () => { useInputStore.setState({ attachedFiles: [{ ...held, id: 'again' }] }); });
    expect(host.textContent).toBe('');

    // The owner removes the file while offline: no warning flashes, and the next save still clears the note.
    await act(async () => {
      useInputStore.setState({ attachedFiles: [] });
      open('owner');
    });
    expect(host.textContent).toBe('');
    online = false;
    await act(async () => store.save('owner', content('Without it', [])).catch(() => undefined));
    expect(useSessionDraftsStore.getState().drafts.find((draft) => draft.id === 'owner')?.attachmentNotes).toEqual([]);
    online = true;
    await act(async () => store.save('owner', content('Without the recording', [])));
    expect(drafts.get('owner')?.attachmentNotes).toEqual([]);
    expect(host.textContent).toBe('');
  } finally {
    await act(async () => root.unmount());
    useInputStore.setState({ attachedFiles: [] });
    useSessionDraftsStore.setState({ drafts: [], runtimeKey: null });
    useSessionUIStore.setState({ currentSessionId: previousUI.currentSessionId, newSessionDraft: previousUI.newSessionDraft });
    for (const { key, descriptor } of previousGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
    win.close();
  }
});
