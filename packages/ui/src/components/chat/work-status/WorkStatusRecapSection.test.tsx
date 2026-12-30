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
const { WorkStatusRecapSection } = await import('./WorkStatusRecapSection');
const { WorkStatusPresenceProvider } = await import('./presence');
let count = 0;
const report = (value: number) => { count = value; };
const { useUIStore } = await import('@/stores/useUIStore');

const sdk = OpenCode.make({ baseUrl: 'http://recap.test', fetch: () => new Promise<Response>(() => undefined) });
const idle = Date.now();
const session = (recap: string): Session => ({
  id: 'ses_a', projectID: 'project', directory: '/repo', title: 'a', cost: 0,
  time: { created: 1, updated: 1, idle },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: { assist: { recap, forMessageID: 'msg_1', generatedAt: idle } } },
});

let host: HTMLDivElement;
let root: Root;
const show = (record: Session) => act(async () => { getSyncChildStores().ensureChild('/repo', { bootstrap: false }).setState({ session: [record] }); });
const render = (sessionId: string) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><WorkStatusPresenceProvider onChange={report}>
    <WorkStatusRecapSection sessionId={sessionId} directory="/repo" />
  </WorkStatusPresenceProvider></I18nProvider></SyncProvider>,
));

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await render('ses_a');
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  await dom.restore();
});

test('keeps the recap across turns and switches sessions without leaking the old text', async () => {
  expect(host.innerHTML).toBe('');
  const fork = { ...session('Parent'), fork: { sessionID: 'parent', boundary: { type: 'through' as const, messageID: 'msg_1' } }, time: { created: idle + 1, updated: idle + 1 } };
  await show(fork);
  expect(host.innerHTML).toBe('');
  const metadata = { openchamber: { lastRecap: { recap: 'Fixed the parser.', generatedAt: idle } } };
  await show({ ...fork, metadata });
  expect(host.innerHTML).toBe('');
  await show(session('Fixed the `parser`.'));
  expect(count).toBe(1);
  const card = host.querySelector('section');
  expect(card?.textContent).toContain('Fixed the parser.');
  await show({ ...session(''), metadata });
  expect(host.querySelector('section')).toBe(card);
  expect(host.textContent).toContain('Fixed the parser.');
  await render('ses_b');
  expect(count).toBe(0);
  expect(host.innerHTML).toBe('');
  await render('ses_a');
  expect(host.textContent).toContain('Fixed the parser.');
  const toggle = host.querySelector<HTMLButtonElement>('button[aria-expanded]');
  if (!toggle) throw new Error('Missing recap toggle');
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  await act(async () => toggle.click());
  expect(host.textContent).not.toContain('parser');
  await show(session('Tests passed.'));
  expect(toggle.getAttribute('aria-expanded')).toBe('false');
  expect(host.textContent).not.toContain('Tests passed.');
  await act(async () => toggle.click());
  expect(toggle.getAttribute('aria-expanded')).toBe('true');
  expect(host.textContent).toContain('Tests passed.');
  expect(host.textContent).not.toContain('parser');
  await act(async () => { useUIStore.setState({ sessionRecapEnabled: false }); });
  expect(host.innerHTML).toBe('');
  await act(async () => { useUIStore.setState({ sessionRecapEnabled: true }); });
});
