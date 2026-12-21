import { expect, test } from 'bun:test';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import { act } from 'react';

for (const format of ['html', 'ui']) {
  test(`Sent retries a missing ${format} call, prepares the page without a chat and refreshes recipients on reconnect`, () => checkRecovery(format));
}

async function checkRecovery(format: string) {
  const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
  const session = { id: 'ses_1', projectID: 'proj_1', title: 'Chat', cost: 0, time: { created: 1, updated: 2 }, tokens, location: { directory: '/repo' } };
  const group = {
    sessionId: session.id, callId: 'call_1', title: 'Review', kind: 'questionnaire', documentState: 'preparing',
    recipients: [{ recipientId: 'r1', status: 'preparing', label: 'A' }],
  };
  const tool = (id: string, text: string) => ({
    type: 'tool', id, name: 'openchamber_render', executed: false, time: { created: 1, ran: 2, completed: 3 },
    state: { status: 'completed', input: { [format]: text, share: { recipients: ['A'] } }, content: [], metadata: { openchamber: { ok: true } } },
  });
  const content = [tool('other', '<p>Wrong</p>')];
  const message = { id: 'msg_1', type: 'assistant', time: { created: 1, completed: 4 }, agent: 'build', model: { id: 'test', providerID: 'test' }, finish: 'stop', cost: 0, tokens, content };
  const uploads: string[] = [];
  let dismissed = false;
  const dom = installDom(async (input, init?: RequestInit) => {
    const { pathname } = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
    if (pathname.endsWith('/location')) return Response.json({ directory: '/repo', project: { directory: '/repo' } });
    if (pathname.endsWith('/session')) return Response.json({ data: [], cursor: {} });
    if (pathname.endsWith('/ses_1')) return Response.json({ data: session });
    if (pathname.endsWith('/message')) return Response.json({ data: [message], cursor: {} });
    if (pathname.endsWith('share-document.js')) return new Response('/* renderer */');
    if (pathname.endsWith('/document')) uploads.push(String(init?.body));
    if (pathname.endsWith('/call_1/recipients/r1/dismiss') && init?.method === 'POST') dismissed = true;
    if (pathname.endsWith('/preview')) return new Response(null, { status: 404 });
    if (!pathname.includes('/share-pages/')) return Response.json([]);
    return Response.json(uploads.length === 0 ? group : {
      ...group, documentState: 'ready', recipients: [{ recipientId: 'r1', label: 'A', status: 'expired', dismissed }],
    });
  });
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { dispatchToolViewEvent } = await import('@/lib/openchamberEvents');
  const { SentPagePanel } = await import('./SentPagePanel');
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  try {
    await act(async () => root.render(<I18nProvider><SentPagePanel sessionId="ses_1" callId="call_1" /></I18nProvider>));
    expect(uploads).toHaveLength(0);
    expect(host.textContent).toContain('load the original page');
    const text = format === 'html' ? '<p>Original</p>' : 'root = Stack([Text("Original"), Input("date", "When to plant?")])';
    content.push(tool('call_1', text));
    expect(host.querySelector('[aria-label="Open chat"] svg')).toBeTruthy();
    await act(async () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent === 'Try again')?.click());
    expect(uploads).toHaveLength(1);
    const uploaded = JSON.parse(uploads[0]);
    expect(uploaded.html).toContain('Original');
    expect(uploaded.source).toMatchObject({ format, text });
    await act(async () => Array.from(host.querySelectorAll('button')).find((button) => button.textContent.includes('Recipients'))?.click());
    expect(host.textContent).toContain('Expired');
    expect(host.textContent).not.toContain('No longer waiting');
    const ready = (connectionId: string) => dispatchToolViewEvent({ type: 'openchamber:event-stream-ready', properties: { connectionId } });
    await act(async () => { ready('first'); });
    const actions = async () => {
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="Actions for A"]')?.click());
      return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    };
    const menu = await actions();
    expect(menu.map((item) => item.textContent)).toContain('Stop waiting');
    await act(async () => menu.find((item) => item.textContent === 'Stop waiting')?.click());
    expect(host.textContent).toContain('Expired · No longer waiting');
    expect((await actions()).map((item) => item.textContent)).toEqual(['Make a new link']);
    dismissed = false;
    await act(async () => { ready('second'); });
    expect(host.textContent).not.toContain('No longer waiting');
    expect(uploads).toHaveLength(1);
  } finally {
    await act(async () => root.unmount());
    await dom.restore();
  }
}
