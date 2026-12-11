import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

type ObjectUrls = { created: string[]; revoked: string[] };

const withDom = async (run: (urls: ObjectUrls) => Promise<void>) => {
  const dom = new Window({ url: 'http://localhost' });
  const urls: ObjectUrls = { created: [], revoked: [] };
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = { window: dom, document: dom.document, navigator: dom.navigator, IS_REACT_ACT_ENVIRONMENT: true };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const { createObjectURL, revokeObjectURL } = URL;
  URL.createObjectURL = () => {
    const url = `blob:test/${urls.created.length + 1}`;
    urls.created.push(url);
    return url;
  };
  URL.revokeObjectURL = (url: string) => { urls.revoked.push(url); };
  try {
    await run(urls);
  } finally {
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = revokeObjectURL;
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

const png = (...bytes: number[]) => {
  const blob = new Blob([new Uint8Array(bytes)], { type: 'image/png' });
  Object.defineProperty(blob, 'arrayBuffer', { value: () => Promise.resolve(new Uint8Array(bytes).buffer) });
  return blob;
};

const flushMicrotasks = async () => {
  for (let step = 0; step < 20; step += 1) await Promise.resolve();
};

const mountProbe = async (strict = false) => {
  const { createRoot } = await import('react-dom/client');
  const { useBlobImageUrl } = await import('@/hooks/useBlobImageUrl');
  const seen: Array<string | undefined> = [];
  const Probe = ({ blob }: { blob?: Blob }) => {
    seen.push(useBlobImageUrl(blob));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const render = (blob?: Blob) => act(async () => {
    root.render(strict ? <React.StrictMode><Probe blob={blob} /></React.StrictMode> : <Probe blob={blob} />);
    await flushMicrotasks();
  });
  return { seen, render, unmount: () => act(async () => root.unmount()) };
};

test('an echoed copy of the same image keeps the painted object URL', async () => {
  await withDom(async (urls) => {
    const probe = await mountProbe();
    await probe.render(png(1, 2, 3, 4, 5));
    const painted = probe.seen.at(-1);
    expect(painted).toBe('blob:test/1');

    const from = probe.seen.length;
    await probe.render(png(1, 2, 3, 4, 5));
    expect(probe.seen.slice(from)).toEqual(probe.seen.slice(from).map(() => painted));
    expect(urls.created).toEqual(['blob:test/1']);
    expect(urls.revoked).toEqual([]);

    await probe.unmount();
    expect(urls.revoked).toEqual(['blob:test/1']);
  });
});

test('a different image of the same size gets its own object URL and frees the old one', async () => {
  await withDom(async (urls) => {
    const probe = await mountProbe();
    await probe.render(png(1, 2, 3, 4, 5));
    await probe.render(png(1, 2, 3, 4, 6));
    expect(probe.seen.at(-1)).toBe('blob:test/2');
    expect(urls.revoked).toEqual(['blob:test/1']);

    await probe.render(png(9));
    expect(probe.seen.at(-1)).toBe('blob:test/3');
    expect(urls.revoked).toEqual(['blob:test/1', 'blob:test/2']);
    await probe.unmount();
  });
});

test('every object URL created under StrictMode is freed on unmount', async () => {
  await withDom(async (urls) => {
    const probe = await mountProbe(true);
    await probe.render(png(1, 2, 3));
    await probe.render(png(1, 2, 3));
    await probe.render(png(4, 5));
    await probe.unmount();
    expect(urls.created.length).toBeGreaterThan(0);
    expect([...urls.revoked].sort()).toEqual([...urls.created].sort());
  });
});
