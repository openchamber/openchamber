import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { GUEST_ASSET_CHANNEL } from './frame-assets';
import { MACHINE_FRAME_PRESS_CHECK, machineFrameDocument } from './machine-client';

type PressCheck = { type: string; requestId: number; since: number; until: number };
type Passed = string | PressCheck | { type: string; clicked: boolean }
  | { requestId: number; pressed: boolean } | { message: Passed; clicked: boolean }
  | { channel: string; type: string; id: number; path?: string; status?: number };

let dom: Window;
beforeEach(() => { dom = new Window(); });
afterEach(async () => { await dom.happyDOM.close(); });

test('a machine\'s page runs in a frame of a frame, and the outer one lets it go nowhere', () => {
  const hostile = '<!doctype html><script>go()</script></iframe><script>top.x=1</script>"><script>parent.x=1</script>&quot;>';
  const document = new dom.DOMParser().parseFromString(machineFrameDocument(hostile), 'text/html');
  const policy = document.querySelector('meta');
  expect(document.head.firstElementChild?.outerHTML).toBe(policy?.outerHTML);
  expect(policy?.getAttribute('http-equiv')).toBe('Content-Security-Policy');
  expect(policy?.getAttribute('content')).toContain("frame-src 'none'");
  expect(policy?.getAttribute('content')).toContain("connect-src 'none'");
  expect(policy?.getAttribute('content')).not.toContain("'self'");
  const frames = document.querySelectorAll('iframe');
  expect(frames).toHaveLength(1);
  expect(frames[0].getAttribute('sandbox')).toBe('allow-scripts');
  const page = frames[0].getAttribute('srcdoc') ?? '';
  expect(page.startsWith('<!doctype html><meta http-equiv="Content-Security-Policy"')).toBe(true);
  expect(page.endsWith(hostile)).toBe(true);
  expect(document.querySelectorAll('script')).toHaveLength(1);
});

test('the bridge counts only a trusted press from the current focus transfer', () => {
  const document = new dom.DOMParser().parseFromString(machineFrameDocument('<p>Page</p>'), 'text/html');
  const script = document.querySelector('script')?.textContent ?? '';
  const pageDocument = new dom.DOMParser().parseFromString(document.querySelector('iframe')?.getAttribute('srcdoc') ?? '', 'text/html');
  const tracker = pageDocument.querySelector('script')?.textContent ?? '';
  const heard: { to: string; data: Passed }[] = [];
  const windowOf = (to: string) => ({ postMessage: (data: Passed) => { heard.push({ to, data }); } });
  const page = windowOf('page');
  const host = windowOf('host');
  type Port = { onmessage?: (event: { data: number }) => void };
  type Message = { source: ReturnType<typeof windowOf>; data: Passed; ports: Port[] };
  let receive: (event: Message) => void = () => {};
  const listen = (source: Message['source'], data: Passed, ports: Port[] = []) => receive({ source, data, ports });
  const userActivation = { isActive: false };
  const timers = new Set<() => void>();
  new Function('addEventListener', 'document', 'parent', 'navigator', 'setTimeout', 'clearTimeout', script)(
    (_type: string, listener: typeof receive) => { receive = listener; },
    { querySelector: () => ({ contentWindow: page }) }, host, { userActivation },
    (run: () => void) => { timers.add(run); return run; },
    (run: () => void) => timers.delete(run),
  );
  const port: Port = {};
  class PointerEvent {
    constructor(readonly isTrusted: boolean, private readonly time: number) {}
    get timeStamp() { return this.time; }
  }
  let pointerDown: (event: PointerEvent) => void = () => {};
  new Function('addEventListener', 'parent', 'MessageChannel', 'Event', 'performance', tracker)(
    (_type: string, listener: typeof pointerDown) => { pointerDown = listener; },
    { postMessage: (data: Passed, _origin: string, ports: Port[]) => listen(page, data, ports) },
    class { port1 = { postMessage: (data: number) => port.onmessage?.({ data }) }; port2 = port; },
    PointerEvent, { timeOrigin: 100 },
  );

  const check = (requestId: number, since: number, until: number) => listen(host, { type: MACHINE_FRAME_PRESS_CHECK, requestId, since, until });
  const expire = () => { for (const run of [...timers]) run(); };
  const forgedPort: Port = {};
  listen(page, 'press-port', [forgedPort]);
  expect(forgedPort.onmessage).toBeUndefined();
  listen(page, { clicked: true, type: 'hello' });
  userActivation.isActive = true;
  pointerDown(new PointerEvent(true, 10));
  check(1, 120, 130);
  pointerDown(new PointerEvent(false, 25));
  expire();
  check(2, 135, 145);
  pointerDown(new PointerEvent(true, 40));
  expire();
  check(3, 150, 160);
  pointerDown(new PointerEvent(true, 65));
  expire();
  listen(page, MACHINE_FRAME_PRESS_CHECK);
  listen(host, 'answer');
  listen(windowOf('other'), 'other');
  expect(heard).toEqual([
    { to: 'host', data: { message: { clicked: true, type: 'hello' }, clicked: false } },
    { to: 'host', data: { requestId: 1, pressed: false } },
    { to: 'host', data: { requestId: 2, pressed: true } },
    { to: 'host', data: { requestId: 3, pressed: false } },
    { to: 'host', data: { message: MACHINE_FRAME_PRESS_CHECK, clicked: true } },
    { to: 'page', data: 'answer' },
  ]);
});

test('the machine shell forwards raw package asset requests and replies before SDK hello', () => {
  const document = new dom.DOMParser().parseFromString(machineFrameDocument('<p>Page</p>'), 'text/html');
  const script = document.querySelector('script')?.textContent ?? '';
  const heard: { to: string; data: Passed }[] = [];
  const windowOf = (to: string) => ({ postMessage: (data: Passed) => { heard.push({ to, data }); } });
  const page = windowOf('page');
  const host = windowOf('host');
  const other = windowOf('other');
  let receive: (event: { source: ReturnType<typeof windowOf>; data: Passed; ports: never[] }) => void = () => {};
  new Function('addEventListener', 'document', 'parent', script)(
    (_type: string, listener: typeof receive) => { receive = listener; },
    { querySelector: () => ({ contentWindow: page }) }, host,
  );
  const request = { channel: GUEST_ASSET_CHANNEL, type: 'request', id: 1, path: 'editor/webview.js' };
  const cancel = { channel: GUEST_ASSET_CHANNEL, type: 'cancel', id: 1 };
  const reply = { channel: GUEST_ASSET_CHANNEL, type: 'response', id: 1, status: 404 };
  receive({ source: other, data: request, ports: [] });
  receive({ source: page, data: request, ports: [] });
  receive({ source: page, data: cancel, ports: [] });
  receive({ source: host, data: reply, ports: [] });
  expect(heard).toEqual([{ to: 'host', data: request }, { to: 'host', data: cancel }, { to: 'page', data: reply }]);
});
