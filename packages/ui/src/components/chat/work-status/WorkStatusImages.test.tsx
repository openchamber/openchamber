import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import { createRoot } from 'react-dom/client';

import type { SessionImage } from '@/lib/opencode/session-images';

const dom = new Window({ url: 'http://media.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: dom, document: dom.document, navigator: dom.navigator, HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node,
  NodeList: dom.NodeList, SVGElement: dom.SVGElement, CustomEvent: dom.CustomEvent, NodeFilter: dom.NodeFilter,
  HTMLInputElement: dom.HTMLInputElement, MutationObserver: dom.MutationObserver,
  ResizeObserver: dom.ResizeObserver, IntersectionObserver: dom.IntersectionObserver, getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

const { I18nProvider } = await import('@/lib/i18n');
const runtimeAuth = await import('@/lib/runtime-auth');
const { WorkStatusImages } = await import('./WorkStatusImages');
const auth = spyOn(runtimeAuth, 'refreshRuntimeUrlAuthToken').mockResolvedValue('');

afterAll(() => {
  auth.mockRestore();
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const clip = (name: string): SessionImage => ({
  id: name, name, messageId: 'msg_1', mime: 'video/mp4', updated: 1, type: 'video', path: `/project/${name}`,
  source: { kind: 'path', path: `/project/${name}`, sessionId: 'ses_1', messageId: 'msg_1', load: async () => new Blob() },
});

test('an open clip keeps its player while the session adds more media', async () => {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const render = (images: SessionImage[]) => act(async () => root.render(
    <I18nProvider>
      <WorkStatusImages sessionId="ses_1" directory="/project" gallery={{
        images, count: images.length, failed: false, owner: 'ses_1', known: true, expanded: true, refresh: () => {}, toggle: () => {},
      }} />
    </I18nProvider>,
  ));
  await render([clip('cut.mp4')]);
  await act(async () => host.querySelector<HTMLElement>('[aria-label="cut.mp4"]')?.click());
  const player = document.querySelector('video');
  expect(player?.getAttribute('src')).toContain('cut.mp4');

  await render([clip('new.mp4'), clip('cut.mp4')]);
  expect(host.querySelector('[aria-label="new.mp4"]')).not.toBeNull();
  expect(document.querySelector('video') === player).toBe(true);
  await act(async () => root.unmount());
});
