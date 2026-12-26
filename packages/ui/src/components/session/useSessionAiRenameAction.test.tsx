import { afterEach, expect, spyOn, test } from 'bun:test';
import { act } from 'react';
import type { SyncRuntime } from '@/sync/sync-runtime-context';
import type { SessionModelRef } from '@/stores/useSmallModelStore';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment({ fakeTimers: false });
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

// The server falls back to the model a request names; without one, this setup has no small model.
environment.respond(async (url) => {
  if (url.pathname !== '/api/small-model') throw new Error(`Unexpected request: ${url}`);
  const available = url.searchParams.get('providerID') === 'work' && url.searchParams.get('modelID') === 'chat-large';
  return Response.json({ available, titlesAvailable: available });
});

const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { opencodeClient } = await import('@/lib/opencode/client');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { ChildStoreManager } = await import('@/sync/child-store');
const { SyncRuntimeContext } = await import('@/sync/sync-runtime-context');
const { useSmallModelStore } = await import('@/stores/useSmallModelStore');
const { useSessionAiRenameAction } = await import('./useSessionAiRenameAction');

afterEach(() => { useSmallModelStore.getState().invalidate(); });

const actionFor = async (model: SessionModelRef) => {
  const childStores = new ChildStoreManager();
  const loaded = { status: 'ready', resolved: true, complete: true, generation: 1 };
  // SAFETY: the action reads one loaded history through these members and no others.
  const runtime: SyncRuntime = {
    runtimeKey: getRuntimeKey(), childStores,
    messageLoader: { retainSessionHistory: () => () => {}, getSnapshot: () => loaded, ensure: async () => {} },
  } as never;
  // SAFETY: title turns read only the fields given here.
  childStores.ensureChild('/repo', { bootstrap: false }).setState({
    message: { ses_1: [
      { id: 'msg_1', sessionID: 'ses_1', role: 'user', time: { created: 1 } },
      { id: 'msg_2', sessionID: 'ses_1', role: 'assistant', finish: 'stop', time: { created: 2, completed: 3 }, ...model },
    ] },
    part: { msg_1: [{ id: 'prt_1', type: 'text', text: 'Question' }], msg_2: [{ id: 'prt_2', type: 'text', text: 'Answer' }] },
  } as never);
  // SAFETY: the action compares only the folder of the session it reads.
  spyOn(opencodeClient, 'getSession').mockResolvedValue({ id: 'ses_1', directory: '/repo', title: 'Old' } as never);
  let action: ReturnType<typeof useSessionAiRenameAction> | undefined;
  const Probe = () => {
    action = useSessionAiRenameAction('ses_1', '/repo', true);
    return null;
  };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<I18nProvider><SyncRuntimeContext.Provider value={runtime}><Probe /></SyncRuntimeContext.Provider></I18nProvider>));
  await act(async () => { await environment.settle(); });
  await act(async () => root.unmount());
  if (!action) throw new Error('The action did not render');
  return action;
};

test('a session whose own model can write the title offers Rename with AI without a small model', async () => {
  expect((await actionFor({ providerID: 'work', modelID: 'chat-large' })).disabled).toBe(false);
});

test('a session whose own model cannot write the title says it needs a small model', async () => {
  const action = await actionFor({ providerID: 'opencode', modelID: 'free' });
  expect(action.disabled).toBe(true);
  expect(action.hint).toContain('Needs a Small Model.');
});
