import React, { act } from 'react';
import { afterAll, beforeAll, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();

beforeAll(() => {
  for (const [name, value] of Object.entries({
    window: dom, document: dom.document, navigator: dom.navigator,
    Element: dom.Element, HTMLElement: dom.HTMLElement, Node: dom.Node,
    Event: dom.Event, MouseEvent: dom.MouseEvent, IS_REACT_ACT_ENVIRONMENT: true,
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

test('one busy flag locks every button and only the pressed one shows progress', async () => {
  const { createRoot } = await import('react-dom/client');
  const { BusyButton } = await import('./BusyButton');
  let setBusy: (busy: boolean) => void = () => undefined;
  const Page = () => {
    const [busy, set] = React.useState(false);
    setBusy = set;
    return (
      <>
        <BusyButton busy={busy} onClick={() => set(true)}>Save</BusyButton>
        <BusyButton busy={busy} onClick={() => set(true)}>Test</BusyButton>
      </>
    );
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<Page />));
  const [save, check] = [...host.querySelectorAll('button')];
  const state = () => [save, check].map((button) => [button.disabled, button.getAttribute('aria-busy'), button.textContent]);

  await act(async () => check.click());
  expect(state()).toEqual([[true, null, 'Save'], [true, 'true', 'Test']]);

  await act(async () => setBusy(false));
  expect(state()).toEqual([[false, null, 'Save'], [false, null, 'Test']]);

  // Work nobody pressed for, such as a background refresh.
  await act(async () => setBusy(true));
  expect(state()).toEqual([[true, null, 'Save'], [true, null, 'Test']]);
  await act(async () => root.unmount());
});

test('an action that asks first keeps its progress, and a declined one leaves nothing behind', async () => {
  const { createRoot } = await import('react-dom/client');
  const { BusyButton } = await import('./BusyButton');
  let answer: (agreed: boolean) => void = () => undefined;
  let finish: () => void = () => undefined;
  let setBusy: (busy: boolean) => void = () => undefined;
  const Page = () => {
    const [busy, set] = React.useState(false);
    setBusy = set;
    const remove = async () => {
      if (!await new Promise<boolean>((resolve) => { answer = resolve; })) return;
      set(true);
      await new Promise<void>((resolve) => { finish = resolve; });
      set(false);
    };
    return <BusyButton busy={busy} onClick={remove}>Remove</BusyButton>;
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  try {
    await act(async () => root.render(<Page />));
    const button = host.querySelector('button')!;
    const state = () => [button.disabled, button.getAttribute('aria-busy')];

    await act(async () => button.click());
    expect(state()).toEqual([false, null]);
    await act(async () => answer(true));
    expect(state()).toEqual([true, 'true']);
    await act(async () => finish());
    expect(state()).toEqual([false, null]);

    await act(async () => button.click());
    await act(async () => answer(false));
    await act(async () => setBusy(true));
    expect(state()).toEqual([true, null]);
  } finally {
    await act(async () => root.unmount());
  }
});

test('a press claims only the work it started', async () => {
  const { createRoot } = await import('react-dom/client');
  const { BusyButton } = await import('./BusyButton');
  let setBusy: (busy: boolean) => void = () => undefined;
  let finishReload: () => void = () => undefined;
  const Page = () => {
    const [busy, set] = React.useState(false);
    setBusy = set;
    const enable = async () => {
      set(true);
      await Promise.resolve();
      set(false);
      // The list reloads after the lock is gone.
      await new Promise<void>((resolve) => { finishReload = resolve; });
    };
    return (
      <>
        <BusyButton busy={busy} onClick={() => undefined}>Manage</BusyButton>
        <BusyButton busy={busy} onClick={enable}>Enable</BusyButton>
      </>
    );
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<Page />));
  const [manage, enable] = [...host.querySelectorAll('button')];
  const marks = () => [manage, enable].map((button) => button.getAttribute('aria-busy'));

  await act(async () => manage.click());
  await act(async () => setBusy(true));
  expect(marks()).toEqual([null, null]);
  await act(async () => setBusy(false));

  await act(async () => enable.click());
  expect(enable.disabled).toBe(false);
  await act(async () => setBusy(true));
  expect(marks()).toEqual([null, null]);
  await act(async () => finishReload());
  await act(async () => root.unmount());
});

test('a submit button shows only the work its form started', async () => {
  const { createRoot } = await import('react-dom/client');
  const { BusyButton } = await import('./BusyButton');
  const { usePendingWork } = await import('./usePendingWork');
  let finish: () => void = () => undefined;
  const Page = () => {
    const [busy, setBusy] = React.useState(false);
    const [saving, trackSave] = usePendingWork();
    const work = async () => {
      setBusy(true);
      await new Promise<void>((resolve) => { finish = resolve; });
      setBusy(false);
    };
    return (
      <form onSubmit={(event) => { event.preventDefault(); trackSave(work()); }}>
        <BusyButton type="submit" busy={busy} pending={saving}>Save</BusyButton>
        <BusyButton busy={busy} onClick={() => void work()}>Remove</BusyButton>
      </form>
    );
  };
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  await act(async () => root.render(<Page />));
  const [save, remove] = [...host.querySelectorAll('button')];
  const marks = () => [save, remove].map((button) => button.getAttribute('aria-busy'));

  await act(async () => save.click());
  expect(marks()).toEqual(['true', null]);
  await act(async () => finish());
  expect(marks()).toEqual([null, null]);
  await act(async () => remove.click());
  expect(marks()).toEqual([null, 'true']);
  await act(async () => finish());
  await act(async () => root.unmount());
});
