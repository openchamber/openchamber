import { expect, test } from 'bun:test';
import { act, useContext } from 'react';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';

const environment = directoryEnvironment({ fakeTimers: false });
environment.respond(async () => Response.json({}));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const { createRoot } = await import('react-dom/client');
const { ChatColumnSessionContext } = await import('@/components/chat/chatColumnSession');
const { ConversationContext } = await import('./ConversationContext');
const { ConversationProvider } = await import('./ConversationProvider');

const host = document.createElement('div');
document.body.append(host);
const root = createRoot(host);
environment.cleanup(() => { act(() => root.unmount()); });

test('a redraw of the chat column leaves the composer behind the voice context alone', async () => {
  const column = { sessionId: 'ses_1', directory: '/repo' };
  const seen: boolean[] = [];
  const Reader = () => {
    seen.push(useContext(ConversationContext).allowed);
    return null;
  };
  const reader = <Reader />;
  const render = (allowed: boolean) => act(async () => root.render(
    <ChatColumnSessionContext.Provider value={column}><ConversationProvider allowed={allowed}>{reader}</ConversationProvider></ChatColumnSessionContext.Provider>,
  ));
  await render(true);
  await render(true);
  expect(seen).toEqual([true]);
  await render(false);
  expect(seen).toEqual([true, false]);
});
