import { afterEach, beforeEach, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { machineFrameDocument } from './machine-client';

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
