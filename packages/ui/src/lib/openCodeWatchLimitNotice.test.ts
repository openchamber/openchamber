import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { serveTestHttp } from './test-http-server';

const dom = new Window({ url: 'http://localhost/' });
let clipboardWorks = false;
const writeText = async () => { if (!clipboardWorks) throw new Error('refused'); };
Object.defineProperty(dom.document, 'execCommand', { configurable: true, value: () => false });
const globals = {
  window: dom, document: dom.document, navigator: { userAgent: '', clipboard: { writeText } }, CustomEvent: dom.CustomEvent, HTMLElement: dom.HTMLElement, MouseEvent: dom.MouseEvent,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom), IS_REACT_ACT_ENVIRONMENT: true,
};
const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
afterAll(() => {
  for (const [name, descriptor] of previous) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const { createRoot } = await import('react-dom/client');
const { toast } = await import('@/components/ui');
const { switchRuntimeEndpoint } = await import('./runtime-switch');
const { warnAboutOpenCodeLaunch } = await import('./openCodeProxyNotice');

const notices = () => toast.getToasts().filter(({ id }) => id === 'opencode-watch-limit');
const pressCopy = async () => {
  const [notice] = notices();
  if (!notice || !('action' in notice)) throw new Error('Missing the notice');
  const { action } = notice;
  if (!action || typeof action !== 'object' || !('onClick' in action)) throw new Error('Missing the copy button');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(createElement('button', { onClick: action.onClick })));
  const click = new MouseEvent('click', { bubbles: true, cancelable: true });
  await act(async () => { container.querySelector('button')?.dispatchEvent(click); });
  expect(click.defaultPrevented).toBe(true);
  await act(async () => root.unmount());
};

test('the watch limit notice stays until its command is copied, and leaves with its server', async () => {
  const server = await serveTestHttp((_request, response) => {
    response.setHeader('Content-Type', 'application/json');
    response.setHeader('Access-Control-Allow-Origin', '*');
    response.end(JSON.stringify({ openCodeWatchShortage: { missing: 'instances', limit: 128 } }));
  });
  const goTo = (runtimeKey: string) => switchRuntimeEndpoint({ apiBaseUrl: server.url.origin, runtimeKey });
  try {
    goTo('host:a');
    await warnAboutOpenCodeLaunch();
    expect(notices()).toMatchObject([{ duration: Infinity }]);
    await pressCopy();
    expect(notices()).toHaveLength(1);

    goTo('host:b');
    expect(notices()).toHaveLength(0);

    goTo('host:a');
    await warnAboutOpenCodeLaunch();
    clipboardWorks = true;
    await pressCopy();
    expect(notices()).toHaveLength(0);
    await warnAboutOpenCodeLaunch();
    expect(notices()).toHaveLength(0);
  } finally {
    server.close();
  }
});
