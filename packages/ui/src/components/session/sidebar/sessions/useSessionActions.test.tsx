import { describe, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Session } from '@/lib/opencode/model';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { I18nProvider } from '@/lib/i18n';
import type { DeleteSessionConfirmState } from '../shell/ConfirmDialogs';
import { useSessionActions } from './useSessionActions';
import { installHookTestDom } from '../test-utils/testDom';

const session = (id: string): Session => ({
  id,
  projectID: 'project',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  title: id,
  directory: '/workspace',
  time: { created: 1, updated: 1 },
});

describe('explicit session row behavior', () => {
  test('shares edit and menu state across project and Recent render contexts', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    type SharedRowCapture = {
      actions?: ReturnType<typeof useSessionActions>;
      editingId?: string | null;
      editingRowKey?: string | null;
      editTitle?: string;
      menuKey?: string | null;
      setMenuKey?: (key: string | null) => void;
      project?: { editingId: string | null; editTitle: string; menuKey: string | null };
      recent?: { editingId: string | null; editTitle: string; menuKey: string | null };
    };
    const capture: SharedRowCapture = {};
    const RowConsumer = ({ context, editingId, editTitle, menuKey }: {
      context: 'project' | 'recent';
      editingId: string | null;
      editTitle: string;
      menuKey: string | null;
    }) => {
      capture[context] = { editingId, editTitle, menuKey };
      return null;
    };
    const Harness = () => {
      const [editingId, setEditingId] = React.useState<string | null>(null);
      const [editingRowKey, setEditingRowKey] = React.useState<string | null>(null);
      const [editTitle, setEditTitle] = React.useState('');
      const [menuKey, setMenuKey] = React.useState<string | null>(null);
      const [confirmation, setConfirmation] = React.useState<DeleteSessionConfirmState>(null);
      capture.actions = useSessionActions({
        mobileVariant: false,
        allowReselect: false,
        descendantIds: [],
        showDeletionDialog: true,
        setDeleteSessionConfirm: setConfirmation,
        deleteSessionConfirm: confirmation,
        editingId,
        setEditingId,
        setEditingRowKey,
        editingSessionId: 'same-session',
        editingOccurrenceKey: 'project:session:same-session',
        editTitle,
        setEditTitle,
      });
      capture.editingId = editingId;
      capture.editingRowKey = editingRowKey;
      capture.editTitle = editTitle;
      capture.menuKey = menuKey;
      capture.setMenuKey = setMenuKey;
      return React.createElement(React.Fragment, null,
        React.createElement(RowConsumer, { context: 'project', editingId, editTitle, menuKey }),
        React.createElement(RowConsumer, { context: 'recent', editingId, editTitle, menuKey }),
      );
    };
    try {
      await act(async () => root.render(React.createElement(I18nProvider, null, React.createElement(Harness))));
      await act(async () => capture.actions!.handleSessionDoubleClick('same-session', 'Shared title'));
      expect(capture.editingId).toBe('same-session');
      expect(capture.editingRowKey).toBe('project:session:same-session');
      expect(capture.editTitle).toBe('Shared title');
      expect(capture.project).toEqual(capture.recent);
      await act(async () => capture.setMenuKey!('recent:active:same-session'));
      expect(capture.menuKey).toBe('recent:active:same-session');
      expect(capture.project).toEqual(capture.recent);
    } finally {
      await act(async () => root.unmount());
      dom.restore();
    }
  });

  test('executes the immutable descendant snapshot captured when confirmation opens', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    const original = useSessionUIStore.getState();
    const archivedCalls: string[][] = [];
    useSessionUIStore.setState({
      archiveSessions: async (ids) => {
        archivedCalls.push(ids);
        return { archivedIds: ids, failedIds: [] };
      },
    });
    let actions: ReturnType<typeof useSessionActions> | undefined;
    const Harness = ({ descendantIds }: { descendantIds: string[] }) => {
      const [editingId, setEditingId] = React.useState<string | null>(null);
      const [, setEditingRowKey] = React.useState<string | null>(null);
      const [editTitle, setEditTitle] = React.useState('');
      const [confirmation, setConfirmation] = React.useState<DeleteSessionConfirmState>(null);
      actions = useSessionActions({
        mobileVariant: false,
        allowReselect: false,
        descendantIds,
        showDeletionDialog: true,
        setDeleteSessionConfirm: setConfirmation,
        deleteSessionConfirm: confirmation,
        editingId,
        setEditingId,
        setEditingRowKey,
        editingSessionId: 'root',
        editingOccurrenceKey: 'project:session:root',
        editTitle,
        setEditTitle,
      });
      return null;
    };
    const render = (descendantIds: string[]) => root.render(<I18nProvider><Harness descendantIds={descendantIds} /></I18nProvider>);
    try {
      await act(async () => render(['child-a', 'child-b']));
      await act(async () => actions?.handleDeleteSession(session('root')));
      await act(async () => render(['child-c']));
      await act(async () => actions?.confirmDeleteSession());
      expect(archivedCalls).toEqual([['root', 'child-a', 'child-b']]);
    } finally {
      await act(async () => root.unmount());
      useSessionUIStore.setState({ archiveSessions: original.archiveSessions });
      dom.restore();
    }
  });

  for (const runtime of ['web', 'vscode']) {
    for (const showDeletionDialog of [true, false]) {
      test(`in the Archived group, Archive on a session shown there because its folder is gone archives it and never deletes (${runtime}, confirm ${showDeletionDialog})`, async () => {
        const dom = installHookTestDom();
        const root = createRoot(dom.container);
        const original = useSessionUIStore.getState();
        if (runtime === 'vscode') Object.assign(window, { __VSCODE_CONFIG__: { viewMode: 'sidebar', sessionTabs: true } });
        const calls: string[] = [];
        useSessionUIStore.setState({
          archiveSession: async (id) => { calls.push(`archive ${id}`); return true; },
          archiveSessions: async (ids) => { calls.push(`archive ${ids.join(',')}`); return { archivedIds: ids, failedIds: [] }; },
          deleteSessions: async (ids) => { calls.push(`delete ${ids.join(',')}`); return { deletedIds: ids, failedIds: [] }; },
        });
        let actions: ReturnType<typeof useSessionActions> | undefined;
        const Harness = () => {
          const [confirmation, setConfirmation] = React.useState<DeleteSessionConfirmState>(null);
          actions = useSessionActions({
            mobileVariant: false, allowReselect: false, descendantIds: [], showDeletionDialog,
            setDeleteSessionConfirm: setConfirmation, deleteSessionConfirm: confirmation,
            editingId: null, setEditingId: () => {}, setEditingRowKey: () => {},
            editingSessionId: 'gone', editingOccurrenceKey: 'project:session:gone', editTitle: '', setEditTitle: () => {},
          });
          return null;
        };
        const run = async (target: Session, source: { archivedBucket: boolean; hardDelete?: boolean }) => {
          await act(async () => actions?.handleDeleteSession(target, source));
          await act(async () => {
            const confirmed = showDeletionDialog ? actions?.confirmDeleteSession() : undefined;
            jest.advanceTimersByTime(5000);
            await confirmed;
          });
        };
        jest.useFakeTimers();
        const frame = Object.getOwnPropertyDescriptor(globalThis, 'requestAnimationFrame');
        // Sonner announces a dismissed toast on the next animation frame.
        Object.assign(globalThis, { requestAnimationFrame: (next: FrameRequestCallback) => { next(0); return 0; } });
        try {
          await act(async () => root.render(<I18nProvider><Harness /></I18nProvider>));
          await run(session('gone'), { archivedBucket: true });
          await run({ ...session('archived'), time: { created: 1, updated: 1, archived: 2 } }, { archivedBucket: true });
          await run(session('gone-deleted'), { archivedBucket: true, hardDelete: true });
          expect(calls).toEqual(['archive gone', 'delete archived', 'delete gone-deleted']);
        } finally {
          await act(async () => root.unmount());
          useSessionUIStore.setState({
            archiveSession: original.archiveSession, archiveSessions: original.archiveSessions,
            deleteSessions: original.deleteSessions,
          });
          Reflect.deleteProperty(window, '__VSCODE_CONFIG__');
          jest.useRealTimers();
          if (frame) Object.defineProperty(globalThis, 'requestAnimationFrame', frame);
          else Reflect.deleteProperty(globalThis, 'requestAnimationFrame');
          dom.restore();
        }
      });
    }
  }
});
