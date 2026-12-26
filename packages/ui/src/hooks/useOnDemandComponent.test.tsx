import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { Root } from 'react-dom/client';

const withDom = async (run: () => Promise<void>) => {
  const dom = new Window({ url: 'http://localhost' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  try {
    await run();
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

type Deferred = { promise: Promise<React.ComponentType<{ label: string }>>; resolve: () => void; reject: (error: Error) => void };

const Loaded: React.FC<{ label: string }> = ({ label }) => <span data-loaded="true">{label}</span>;

const createLoader = () => {
  const calls: Deferred[] = [];
  const load = () => {
    let resolve = () => {};
    let reject: (error: Error) => void = () => {};
    const promise = new Promise<React.ComponentType<{ label: string }>>((resolvePromise, rejectPromise) => {
      resolve = () => resolvePromise(Loaded);
      reject = rejectPromise;
    });
    calls.push({ promise, resolve, reject });
    return promise;
  };
  return { calls, load };
};

const mount = async (element: React.ReactElement): Promise<{ root: Root; container: HTMLElement }> => {
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(element));
  return { root, container };
};

test('loads only once needed, renders the component once its module arrives, and never reloads it', () => withDom(async () => {
  const { useOnDemandComponent } = await import('./useOnDemandComponent');
  const { calls, load } = createLoader();
  const Host: React.FC<{ needed: boolean }> = ({ needed }) => {
    const Component = useOnDemandComponent(needed, load, () => {});
    return Component ? <Component label="settings" /> : null;
  };

  const { root, container } = await mount(<Host needed={false} />);
  expect(calls.length).toBe(0);
  expect(container.innerHTML).toBe('');

  await act(async () => root.render(<Host needed />));
  expect(calls.length).toBe(1);
  expect(container.innerHTML).toBe('');

  await act(async () => {
    calls[0].resolve();
    await calls[0].promise;
  });
  expect(container.querySelector('[data-loaded]')?.textContent).toBe('settings');

  await act(async () => root.render(<Host needed={false} />));
  await act(async () => root.render(<Host needed />));
  expect(calls.length).toBe(1);
  expect(container.querySelector('[data-loaded]')?.textContent).toBe('settings');

  await act(async () => root.unmount());
}));

test('reports a failed load and tries again on the next open', () => withDom(async () => {
  const { useOnDemandComponent } = await import('./useOnDemandComponent');
  const { calls, load } = createLoader();
  let failures = 0;
  const originalConsoleError = console.error;
  console.error = () => {};
  const Host: React.FC<{ needed: boolean }> = ({ needed }) => {
    const Component = useOnDemandComponent(needed, load, () => { failures += 1; });
    return Component ? <Component label="settings" /> : null;
  };

  try {
    const { root, container } = await mount(<Host needed />);
    await act(async () => {
      calls[0].reject(new Error('boom'));
      await calls[0].promise.catch(() => {});
    });
    expect(failures).toBe(1);
    expect(container.innerHTML).toBe('');

    await act(async () => root.render(<Host needed={false} />));
    await act(async () => root.render(<Host needed />));
    expect(calls.length).toBe(2);
    await act(async () => {
      calls[1].resolve();
      await calls[1].promise;
    });
    expect(container.querySelector('[data-loaded]')?.textContent).toBe('settings');
    await act(async () => root.unmount());
  } finally {
    console.error = originalConsoleError;
  }
}));

test('a preloaded view is in the first commit', () => withDom(async () => {
  const { preloadableComponent } = await import('./useOnDemandComponent');
  let imports = 0;
  const View = preloadableComponent(async () => { imports += 1; return { Loaded }; }, (module) => module.Loaded);
  View.preload();
  await Promise.resolve();
  await Promise.resolve();

  const { createRoot } = await import('react-dom/client');
  const { flushSync } = await import('react-dom');
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => {
    flushSync(() => root.render(<React.Suspense fallback={<i>waiting</i>}><View label="changes" /></React.Suspense>));
    expect(container.innerHTML).toBe('<span data-loaded="true">changes</span>');
  });
  expect(imports).toBe(1);
  await act(async () => root.unmount());
}));

test('a view that is still loading shows no fallback and appears once its module arrives', () => withDom(async () => {
  const { preloadableComponent } = await import('./useOnDemandComponent');
  let arrive = () => {};
  const module = new Promise<{ Loaded: typeof Loaded }>((resolve) => { arrive = () => resolve({ Loaded }); });
  const View = preloadableComponent(() => module, (loaded) => loaded.Loaded);
  const { root, container } = await mount(<React.Suspense fallback={<i>waiting</i>}><View label="changes" /></React.Suspense>);
  expect(container.innerHTML).toBe('');

  await act(async () => { arrive(); await module; });
  expect(container.textContent).toBe('changes');
  await act(async () => root.unmount());
}));

test('a view whose preload failed loads on open, and a broken module reaches the error boundary', () => withDom(async () => {
  const { preloadableComponent } = await import('./useOnDemandComponent');
  let broken = true;
  const View = preloadableComponent(async () => {
    if (broken) throw new Error('module is broken');
    return { Loaded };
  }, (module) => module.Loaded);
  class Boundary extends React.Component<React.PropsWithChildren, { message: string }> {
    state = { message: '' };
    static getDerivedStateFromError = (error: Error) => ({ message: error.message });
    render() { return this.state.message || this.props.children; }
  }
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    View.preload();
    const failed = await mount(<Boundary><View label="changes" /></Boundary>);
    expect(failed.container.textContent).toBe('module is broken');
    await act(async () => failed.root.unmount());
  } finally {
    console.error = originalConsoleError;
  }

  broken = false;
  const { root, container } = await mount(<Boundary><View label="changes" /></Boundary>);
  expect(container.textContent).toBe('changes');
  await act(async () => root.unmount());
}));
