import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

const dom = installDom(() => new Promise<Response>(() => {}));
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { I18nProvider } = await import('@/lib/i18n');
const { SessionRecapHint } = await import('./SessionRecapSpacer');

const sdk = OpenCode.make({ baseUrl: 'http://recap.test', fetch: () => new Promise<Response>(() => undefined) });
const idle = Date.now() - 5 * 60_000;
const session = (recap: string): Session => ({
  id: 'ses_a', projectID: 'project', directory: '/repo', title: 'a', cost: 0,
  time: { created: 1, updated: 1, idle },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: { assist: { recap, forMessageID: 'msg_1', generatedAt: idle } } },
});

let host: HTMLDivElement;
let root: Root;
const show = (recap: string) => act(async () => { getSyncChildStores().ensureChild('/repo', { bootstrap: false }).setState({ session: [session(recap)] }); });

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><SessionRecapHint sessionId="ses_a" directory="/repo" isMobile={false} /></I18nProvider></SyncProvider>,
  ));
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await dom.restore();
});

test('the recap appears whole and leaves at once, with nothing that could move or fade it', async () => {
  expect(host.innerHTML).toBe('');
  await show('Fixed the parser.');
  expect(host.textContent).toContain('Fixed the parser.');
  const classes = [...host.querySelectorAll('*')].flatMap((element) => [...element.classList]);
  expect(classes.filter((name) => /transition|animate|duration/.test(name))).toEqual([]);
  await show('');
  expect(host.innerHTML).toBe('');
});
