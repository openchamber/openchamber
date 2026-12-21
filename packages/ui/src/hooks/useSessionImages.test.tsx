import { afterAll, beforeAll, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { SessionImage } from '@/lib/opencode/session-images';
import { useSessionImages } from './useSessionImages';

type Page = { count: number; images: SessionImage[] };
const reads: Array<{ sessionId: string; resolve: (page: Page) => void }> = [];
const readImages = (_directory: string, sessionId: string) => new Promise<Page>((resolve) => {
  reads.push({ sessionId, resolve });
});

const dom = new Window({ url: 'http://session-images.test' });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator,
    HTMLElement: dom.HTMLElement, Element: dom.Element, Node: dom.Node, IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
});

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

let seen = { count: -1, known: false };
const Probe: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const gallery = useSessionImages(sessionId, '/images-project', true, false, undefined, readImages);
  seen = { count: gallery.count, known: gallery.known };
  return null;
};

const answer = async (sessionId: string, count: number) => {
  const read = reads.filter((entry) => entry.sessionId === sessionId).at(-1);
  await act(async () => read?.resolve({ count, images: [] }));
};

test('coming back to a session shows the image count it had while the fresh count loads', async () => {
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);

  await act(async () => root.render(<Probe sessionId="ses-a" />));
  expect(seen).toEqual({ count: 0, known: false });
  await answer('ses-a', 3);
  expect(seen).toEqual({ count: 3, known: true });

  await act(async () => root.render(<Probe sessionId="ses-b" />));
  expect(seen).toEqual({ count: 0, known: false });
  await answer('ses-b', 1);

  const readsBefore = reads.length;
  await act(async () => root.render(<Probe sessionId="ses-a" />));
  expect(reads.length).toBe(readsBefore + 1);
  expect(seen).toEqual({ count: 3, known: true });
  await answer('ses-a', 4);
  expect(seen).toEqual({ count: 4, known: true });

  await act(async () => root.unmount());
  container.remove();
});
