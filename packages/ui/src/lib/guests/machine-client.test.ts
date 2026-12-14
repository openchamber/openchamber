import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { MACHINE_FRAME_CLICKED, machineFrameDocument } from './machine-client';

type Passed = string | { clicked: boolean; type?: string; message?: Passed };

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

test('the outer frame says whether the click was in it, and passes nothing on from elsewhere', () => {
  const script = new dom.DOMParser().parseFromString(machineFrameDocument('<p>Page</p>'), 'text/html').querySelector('script')?.textContent ?? '';
  const heard: { to: string; data: Passed }[] = [];
  const windowOf = (to: string) => ({ postMessage: (data: Passed) => { heard.push({ to, data }); } });
  const page = windowOf('page');
  const host = windowOf('host');
  let listen = (event: { source: object; data: Passed }) => { throw new Error(`Nothing hears ${event.data}`); };
  const userActivation = { isActive: false };
  new Function('addEventListener', 'document', 'parent', 'navigator', script)(
    (_type: string, listener: typeof listen) => { listen = listener; }, { querySelector: () => ({ contentWindow: page }) }, host, { userActivation },
  );
  listen({ source: page, data: { clicked: true, type: 'hello' } });
  listen({ source: host, data: MACHINE_FRAME_CLICKED });
  userActivation.isActive = true;
  listen({ source: page, data: MACHINE_FRAME_CLICKED });
  listen({ source: host, data: 'answer' });
  listen({ source: windowOf('other'), data: 'other' });
  expect(heard).toEqual([
    { to: 'host', data: { message: { clicked: true, type: 'hello' }, clicked: false } },
    { to: 'host', data: { clicked: false } },
    { to: 'host', data: { message: MACHINE_FRAME_CLICKED, clicked: true } },
    { to: 'page', data: 'answer' },
  ]);
});
