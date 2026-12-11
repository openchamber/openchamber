import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';

import { I18nProvider } from '@/lib/i18n';
import type { SyncEvent } from '@/lib/opencode/events';
import type { Session } from '@/lib/opencode/model';
import { getRuntimeKey } from '@/lib/runtime-switch';
import { getMessageQueueKey, useMessageQueueStore } from '@/stores/messageQueueStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { applyBackgroundShellEvents, resetBackgroundShells } from '@/sync/background-shells';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { ReadOnlyPromptBanner } from './ReadOnlyPromptBanner';
import { ReadOnlySessionRows } from './ReadOnlySessionRows';

const worker: Session = {
  id: 'ses_worker', projectID: 'project', directory: '/repo', title: 'worker', cost: 0,
  time: { created: 1, updated: 1 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: { goal: { id: 'goal-1', objective: 'Fix the flaky test', status: 'active', tokensUsed: 0, turnsUsed: 1 } } },
};
// Bootstrap stays pending, so the test owns the directory store's contents.
const sdk = OpenCode.make({ baseUrl: 'http://worker.test', fetch: () => new Promise<Response>(() => undefined) });

/** The worker sends `sleep 600` to the background, as a bash call that returns while the command runs. */
const startShell = () => act(async () => {
  const startedAt = Date.now();
  applyBackgroundShellEvents('/repo', [
    { type: 'shell.started', properties: { shell: { id: 'sh_1', sessionID: 'ses_worker', command: 'sleep 600', file: '/tmp/sh_1.out', startedAt } } },
    {
      type: 'message.tool.transition',
      properties: {
        sessionID: 'ses_worker',
        messageID: 'msg_1',
        partID: 'call_sh_1',
        transition: { kind: 'success', output: '', metadata: { status: 'running', shellID: 'sh_1' }, executed: true, end: startedAt },
      },
    },
  ] satisfies SyncEvent[]);
});

describe('the read-only banner of a session another agent runs', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    windowInstance = new Window({ url: 'http://localhost' });
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      localStorage: windowInstance.localStorage,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    resetBackgroundShells();
    useGlobalSessionsStore.setState({ entityById: new Map([['ses_worker', worker]]) });
    useMessageQueueStore.setState({ queuedMessages: {} });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    await act(async () => {
      root.render(
        <SyncProvider sdk={sdk} directory="/repo">
          <I18nProvider>
            <ReadOnlyPromptBanner
              text="Another agent runs this session."
              topRows={<ReadOnlySessionRows sessionId="ses_worker" directory="/repo" folderInBanner={false} />}
            />
          </I18nProvider>
        </SyncProvider>,
      );
    });
    await act(async () => {
      getSyncChildStores().getChild('/repo')?.setState({ session: [worker] });
    });
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await windowInstance.happyDOM.close();
    resetBackgroundShells();
    useMessageQueueStore.setState({ queuedMessages: {} });
  });

  const buttons = () => [...host.querySelectorAll('button')].map((button) => button.textContent?.trim());

  test('shows the goal and the background command the worker waits on, with Stop, above the banner text', async () => {
    expect(host.textContent).toContain('Fix the flaky test');
    expect(host.textContent).not.toContain('sleep 600');
    await startShell();
    const shellRow = [...host.querySelectorAll('[role="group"]')].find((group) => group.textContent?.includes('sleep 600'));
    expect(shellRow?.textContent).toContain('sleep 600');
    expect(buttons()).toContain('Stop');
    expect(host.textContent?.indexOf('sleep 600')).toBeLessThan(host.textContent?.indexOf('Another agent runs this session.') ?? -1);
  });

  test('shows the queued message with remove only: nobody can edit or send into a session another agent runs', async () => {
    const target = { runtimeKey: getRuntimeKey(), directory: '/repo', sessionId: 'ses_worker' };
    await act(async () => {
      useMessageQueueStore.setState({
        queuedMessages: { [getMessageQueueKey(target)]: [{ id: 'q1', content: 'check the logs', text: 'check the logs', createdAt: 1 }] },
      });
    });
    expect(host.textContent).toContain('check the logs');
    expect(buttons()).not.toContain('Edit');
    expect(buttons()).not.toContain('Send');
    expect(host.querySelector('button[aria-label="Remove from queue"]')).not.toBeNull();
  });
});
