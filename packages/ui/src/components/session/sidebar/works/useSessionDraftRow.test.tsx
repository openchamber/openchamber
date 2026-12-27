import React, { act } from 'react';
import { describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { createRoot } from 'react-dom/client';
import { createChatDraftIdentity, readChatDraft, workDraftComposerKey, writeChatDraft } from '@/lib/chatDraftPersistence';
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { I18nProvider } from '@/lib/i18n';
import { useSessionDraftsStore, type SessionDraft } from '@/stores/useSessionDraftsStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useSessionDraftRow } from './useSessionDraftRow';

describe('discarding an open draft', () => {
  test('keeps failed edits and gives new input its own draft while discard is pending', async () => {
    const win = new Window({ url: 'http://localhost' });
    for (const [key, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, Event: win.Event, CustomEvent: win.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true })) {
      Object.defineProperty(globalThis, key, { configurable: true, value });
    }
    const draft: SessionDraft = { id: 'draft', directory: '/repo', projectId: 'project', targetFolderId: 'folder', text: 'hello', mentions: [], attachments: [], createdAt: 1, updatedAt: 1 };
    const previousUI = useSessionUIStore.getState();
    const store = useSessionDraftsStore.getState();
    const originalFetch = globalThis.fetch;
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => { finish = resolve; });
    let firstDelete = true;
    globalThis.fetch = Object.assign(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PUT') return Response.json({ draft: { ...draft, text: JSON.parse(String(init.body)).text } });
      if (init?.method !== 'DELETE') return new Response(null, { status: 404 });
      if (firstDelete) {
        firstDelete = false;
        return new Response(null, { status: 503 });
      }
      await pending;
      return new Response(null, { status: 204 });
    }, originalFetch);
    const original = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    const identity = createChatDraftIdentity(original.runtimeKey, draft.directory, workDraftComposerKey(draft.id));
    writeChatDraft(identity, 'Unsynced edit', []);
    useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { ...previousUI.newSessionDraft, open: true, workDraftId: draft.id } });
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);
    const Row = () => {
      const row = useSessionDraftRow(draft, () => {});
      return <button onClick={row.discard} title={row.label}>Discard</button>;
    };
    try {
      await store.save(draft.id, { ...draft, attachments: [] });
      await act(async () => root.render(<I18nProvider><Row /></I18nProvider>));
      await act(async () => container.querySelector('button')?.click());
      expect(readChatDraft(identity).text).toBe('Unsynced edit');

      await act(async () => store.save(draft.id, { ...draft, text: 'Revised', attachments: [] }));
      expect(container.querySelector('button')?.title).toBe('Revised');
      expect(useSessionDraftsStore.getState().drafts).toMatchObject([{ id: draft.id, text: 'Revised' }]);
      await act(async () => {
        useSessionUIStore.getState().openNewSessionDraft({ workDraftId: draft.id, directoryOverride: draft.directory });
      });
      await act(async () => container.querySelector('button')?.click());
      const fresh = useSessionUIStore.getState().newSessionDraft;
      expect(fresh.targetFolderId).toBe('folder');
      expect(fresh.workDraftId).not.toBe(draft.id);
      expect(readChatDraft(identity).text).toBe('Unsynced edit');

      await act(async () => {
        const late = store.save(draft.id, { ...draft, text: 'Late', attachments: [] });
        switchRuntimeEndpoint({ apiBaseUrl: 'http://other' });
        finish();
        await late;
      });
      expect(useSessionDraftsStore.getState().drafts).toEqual([]);
      expect(readChatDraft(identity).text).toBe('');
      expect(useSessionUIStore.getState().newSessionDraft.workDraftId).toBe(fresh.workDraftId);
    } finally {
      await act(async () => root.unmount());
      switchRuntimeEndpoint(original);
      globalThis.fetch = originalFetch;
      useSessionDraftsStore.setState({ drafts: store.drafts, runtimeKey: store.runtimeKey });
      useSessionUIStore.setState({ currentSessionId: previousUI.currentSessionId, newSessionDraft: previousUI.newSessionDraft });
    }
  });
});
