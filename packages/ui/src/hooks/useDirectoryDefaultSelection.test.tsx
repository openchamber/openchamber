import React, { act } from 'react';
import { afterAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window();
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({ window: dom, document: dom.document, HTMLElement: dom.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
}

afterAll(() => {
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

test('only the answer for the directory shown now is applied, and no directory asks nothing', async () => {
  const { createRoot } = await import('react-dom/client');
  const { useDirectoryDefaultSelection } = await import('./useDirectoryDefaultSelection');
  const answers = new Map<string, (agent: string) => void>();
  const resolve = (directory: string) => new Promise<string | null>((done) => { answers.set(directory, done); });
  const applied: (string | null)[] = [];
  const Probe = ({ directory }: { directory: string | undefined }) => {
    useDirectoryDefaultSelection(directory, resolve, (agent) => applied.push(agent));
    return null;
  };
  const root = createRoot(document.createElement('div'));

  await act(async () => root.render(<Probe directory={undefined} />));
  expect([...answers.keys()]).toEqual([]);

  await act(async () => root.render(<Probe directory="/alpha" />));
  await act(async () => root.render(<Probe directory="/beta" />));
  await act(async () => answers.get('/beta')?.('beta-agent'));
  await act(async () => answers.get('/alpha')?.('alpha-agent'));
  expect(applied).toEqual(['beta-agent']);

  await act(async () => root.unmount());
});

test('stays pending until the answer for the shown directory settles, a failed one included, hands an empty or failed answer over as null, and waits again on the next ask', async () => {
  const { createRoot } = await import('react-dom/client');
  const { useDirectoryDefaultSelection } = await import('./useDirectoryDefaultSelection');
  const answers = new Map<string, { done: (agent: string | null) => void; fail: () => void }>();
  const resolve = (directory: string) => new Promise<string | null>((done, fail) => { answers.set(directory, { done, fail }); });
  const pending: boolean[] = [];
  const applied: (string | null)[] = [];
  const Probe = ({ directory }: { directory: string | undefined }) => {
    pending.push(useDirectoryDefaultSelection(directory, resolve, (agent) => applied.push(agent)));
    return null;
  };
  const root = createRoot(document.createElement('div'));
  const shown = () => pending[pending.length - 1];

  await act(async () => root.render(<Probe directory={undefined} />));
  expect(shown()).toBe(false);
  await act(async () => root.render(<Probe directory="/alpha" />));
  expect(shown()).toBe(true);
  await act(async () => answers.get('/alpha')?.done(null));
  expect(shown()).toBe(false);

  await act(async () => root.render(<Probe directory="/beta" />));
  expect(shown()).toBe(true);
  await act(async () => answers.get('/beta')?.fail());
  expect(shown()).toBe(false);
  expect(applied).toEqual([null, null]);

  await act(async () => root.render(<Probe directory={undefined} />));
  await act(async () => root.render(<Probe directory="/beta" />));
  expect(shown()).toBe(true);

  await act(async () => root.unmount());
});
