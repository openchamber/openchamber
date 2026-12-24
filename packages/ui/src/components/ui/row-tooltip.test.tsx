import { afterAll, afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const [name, value] of Object.entries({
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  Text: browser.Text,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  PointerEvent: browser.PointerEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  descriptors.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

const { createRoot } = await import('react-dom/client');
const { DeferredTooltip, DelegatedTooltip, HoverTooltip } = await import('./row-tooltip');
const { reportHostViewerState } = await import('../../lib/surfaceAttention');
const { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } = await import('./tooltip');

afterAll(async () => {
  await browser.happyDOM.close();
  for (const [name, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

const DELAY_MS = 350;

beforeEach(() => {
  jest.useFakeTimers();
});

const wait = (ms: number) => act(async () => {
  jest.advanceTimersByTime(ms);
});

const pointer = (type: string, init: { pointerType?: string; buttons?: number } = {}) => (
  new window.PointerEvent(type, { bubbles: type !== 'pointerleave', pointerType: init.pointerType ?? 'mouse', buttons: init.buttons ?? 0 })
);

const tooltipText = () => document.querySelector('[data-slot="tooltip-content"]')?.textContent ?? null;

let root: Root | null = null;
let host: HTMLElement | null = null;
let list: HTMLElement | null = null;

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  host?.remove();
  list?.remove();
  root = null;
  host = null;
  list = null;
  jest.useRealTimers();
});

const render = async (node: React.ReactNode) => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root?.render(node); });
};

const mountDelegated = async () => {
  const container = document.createElement('div');
  list = container;
  container.innerHTML = `
    <button id="pin" data-row-tooltip="Pin it"><span id="icon"></span></button>
    <button id="send" data-row-tooltip="Send it"></button>
    <p id="plain"></p>`;
  document.body.append(container);
  await render(<DelegatedTooltip containerRef={{ current: container }} />);
  const dispatch = (id: string, event: Event) => act(async () => { container.querySelector(`#${id}`)?.dispatchEvent(event); });
  const over = (id: string, init?: Parameters<typeof pointer>[1]) => dispatch(id, pointer('pointerover', init));
  return { container, dispatch, over };
};

test('delegated: opens after the hover delay on the hovered control, from a child of it too', async () => {
  const { over } = await mountDelegated();
  await over('icon');
  expect(tooltipText()).toBeNull();
  await wait(DELAY_MS);
  expect(tooltipText()).toBe('Pin it');
  await act(async () => { root?.unmount(); });
  root = null;
  expect(tooltipText()).toBeNull();
});

test('delegated: moving to the next control while one is open switches at once, and leaving closes it', async () => {
  const { container, over } = await mountDelegated();
  await over('pin');
  await wait(DELAY_MS);
  await over('send');
  expect(tooltipText()).toBe('Send it');
  await over('plain');
  expect(tooltipText()).toBeNull();

  await over('pin');
  await wait(DELAY_MS);
  await act(async () => { container.dispatchEvent(pointer('pointerleave')); });
  expect(tooltipText()).toBeNull();
});

test('delegated: a press closes it and it stays closed while the pointer stays on that control', async () => {
  const { dispatch, over } = await mountDelegated();
  await over('pin');
  await wait(DELAY_MS);
  await dispatch('pin', pointer('pointerdown'));
  expect(tooltipText()).toBeNull();
  await over('icon');
  await wait(DELAY_MS);
  expect(tooltipText()).toBeNull();
});

test('delegated: a touch or a drag in progress opens nothing', async () => {
  const { over } = await mountDelegated();
  await over('pin', { pointerType: 'touch' });
  await over('send', { buttons: 1 });
  await wait(DELAY_MS);
  expect(tooltipText()).toBeNull();
});

test('delegated: a click, a key or a scroll closes it', async () => {
  const { dispatch, over } = await mountDelegated();
  for (const event of [
    new window.MouseEvent('click', { bubbles: true }),
    new window.Event('keydown', { bubbles: true }),
    new window.Event('scroll'),
  ]) {
    await over('plain');
    await over('pin');
    await wait(DELAY_MS);
    expect(tooltipText()).toBe('Pin it');
    await dispatch('pin', event);
    expect(tooltipText()).toBeNull();
  }
});

test('hover: adds no DOM around the button, mounts no tooltip at rest, and keeps the button\'s own handlers', async () => {
  let pressed = 0;
  await render(
    <HoverTooltip label="Copy code">
      <button type="button" onPointerDown={() => { pressed += 1; }}>x</button>
    </HoverTooltip>,
  );
  const button = host?.querySelector('button');
  expect(button?.parentElement).toBe(host);
  expect(host?.childElementCount).toBe(1);
  expect(tooltipText()).toBeNull();

  await act(async () => { button?.dispatchEvent(pointer('pointerdown')); });
  expect(pressed).toBe(1);
});

test('delegated: an open tooltip follows its control when the label changes, and closes when it goes', async () => {
  const { container, over } = await mountDelegated();
  await over('pin');
  await wait(DELAY_MS);
  const pin = container.querySelector('#pin');
  await act(async () => { pin?.setAttribute('data-row-tooltip', 'Unpin it'); });
  expect(tooltipText()).toBe('Unpin it');
  await act(async () => { pin?.removeAttribute('data-row-tooltip'); });
  expect(tooltipText()).toBeNull();
});

test('delegated: a long touch press shows the label and swallows the click on release', async () => {
  const { container, dispatch } = await mountDelegated();
  let clicks = 0;
  container.querySelector('#pin')?.addEventListener('click', () => { clicks += 1; });
  await dispatch('pin', pointer('pointerdown', { pointerType: 'touch' }));
  await wait(650);
  expect(tooltipText()).toBe('Pin it');
  await dispatch('pin', pointer('pointerup', { pointerType: 'touch' }));
  await dispatch('pin', new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  expect(clicks).toBe(0);
  await wait(1700);
  expect(tooltipText()).toBeNull();
  await dispatch('pin', pointer('pointerdown', { pointerType: 'touch' }));
  await dispatch('pin', pointer('pointerup', { pointerType: 'touch' }));
  await dispatch('pin', new window.MouseEvent('click', { bubbles: true, cancelable: true }));
  expect(clicks).toBe(1);
});

describe('window focus gating for background windows', () => {
  const setWindowFocused = (focused: boolean) => {
    browser.document.hasFocus = () => focused;
  };

  afterEach(() => {
    // happy-dom always reports focus; remove the per-test own stub so the prototype default returns.
    Reflect.deleteProperty(browser.document, 'hasFocus');
  });

  test('delegated: a hover while the window is unfocused never arms the delay', async () => {
    setWindowFocused(false);
    const { over } = await mountDelegated();
    await over('pin');
    await wait(DELAY_MS);
    expect(tooltipText()).toBeNull();
  });

  test('delegated: window blur cancels a pending hover delay and closes an open tooltip', async () => {
    const { over } = await mountDelegated();
    await over('pin');
    await act(async () => { window.dispatchEvent(new window.Event('blur')); });
    await wait(DELAY_MS);
    expect(tooltipText()).toBeNull();

    await over('send');
    await wait(DELAY_MS);
    expect(tooltipText()).toBe('Send it');
    await act(async () => { window.dispatchEvent(new window.Event('blur')); });
    expect(tooltipText()).toBeNull();
  });

  test('delegated: hovering again after the window refocuses opens the tooltip', async () => {
    setWindowFocused(false);
    const { over } = await mountDelegated();
    await over('pin');
    await wait(DELAY_MS);
    expect(tooltipText()).toBeNull();

    setWindowFocused(true);
    await over('pin');
    await wait(DELAY_MS);
    expect(tooltipText()).toBe('Pin it');
  });

  test('hover: enter while the window is unfocused opens nothing, and blur closes an open one', async () => {
    setWindowFocused(false);
    await render(
      <HoverTooltip label="Copy code">
        <button type="button">x</button>
      </HoverTooltip>,
    );
    const button = host?.querySelector('button');
    await act(async () => {
      button?.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    });
    await wait(DELAY_MS);
    expect(tooltipText()).toBeNull();

    setWindowFocused(true);
    await act(async () => {
      button?.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
    });
    await wait(DELAY_MS);
    expect(tooltipText()).toBe('Copy code');

    await act(async () => { window.dispatchEvent(new window.Event('blur')); });
    expect(tooltipText()).toBeNull();
  });

  test('delegated: host surface state overrides document focus for the VS Code webview', async () => {
    // Focus is in the VS Code editor, so the webview iframe reports no document focus,
    // but the host reports the chat surface focused and visible.
    setWindowFocused(false);
    reportHostViewerState({ windowFocused: true, surfaceVisible: true });
    try {
      const { over } = await mountDelegated();
      await over('pin');
      await wait(DELAY_MS);
      expect(tooltipText()).toBe('Pin it');

      // Losing host attention also fires window blur, which closes the open tooltip.
      await act(async () => { window.dispatchEvent(new window.Event('blur')); });
      expect(tooltipText()).toBeNull();

      // Host says the window is backgrounded even though the iframe document reports focus.
      reportHostViewerState({ windowFocused: false, surfaceVisible: true });
      setWindowFocused(true);
      await over('send');
      await wait(DELAY_MS);
      expect(tooltipText()).toBeNull();
    } finally {
      // The host viewer state is a module singleton with no reset API; restore the open
      // path even if an assertion above fails so later suites are not polluted.
      reportHostViewerState({ windowFocused: true, surfaceVisible: true });
    }
  });

  test('delegated: window blur cancels an armed touch long-press before it fires', async () => {
    const { dispatch } = await mountDelegated();
    await dispatch('pin', pointer('pointerdown', { pointerType: 'touch' }));
    await act(async () => { window.dispatchEvent(new window.Event('blur')); });
    await wait(700);
    expect(tooltipText()).toBeNull();
  });
});

const EagerTooltip = ({ label, children }: { label: string; children: React.ReactElement }) => (
  <Tooltip><TooltipTrigger asChild>{children}</TooltipTrigger><TooltipContent side="top" sideOffset={6}>{label}</TooltipContent></Tooltip>
);

// The deferred tooltip has to behave as the plain one it replaces, so every case runs on both.
for (const [kind, ActionTooltip] of [['plain', EagerTooltip], ['deferred', DeferredTooltip]] as const) {
  const mountRow = async () => {
    const counts = { clicks: 0 };
    await render(
      <TooltipProvider delay={0}>
        <Tooltip>
          <TooltipTrigger asChild><div data-row=""><span /></div></TooltipTrigger>
          <TooltipContent>Row details</TooltipContent>
        </Tooltip>
        <TooltipProvider delayDuration={400}>
          <ActionTooltip label="Archive"><button type="button" data-action="archive" onClick={() => { counts.clicks += 1; }} /></ActionTooltip>
          <ActionTooltip label="Open"><button type="button" data-action="open" /></ActionTooltip>
        </TooltipProvider>
      </TooltipProvider>,
    );
    const find = (selector: string) => host!.querySelector<HTMLElement>(selector)!;
    const send = (element: Element, ...events: Event[]) => act(async () => {
      for (const event of events) element.dispatchEvent(event);
    });
    const enter = (element: Element, pointerType = 'mouse') => send(
      element,
      new window.PointerEvent('pointerover', { bubbles: true, pointerType }),
      new window.MouseEvent('mouseover', { bubbles: true }),
      new window.MouseEvent('mouseenter'),
      new window.MouseEvent('mousemove', { bubbles: true }),
    );
    const leave = (element: Element, relatedTarget: Element) => send(
      element,
      new window.PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget }),
      new window.MouseEvent('mouseout', { bubbles: true, relatedTarget }),
      new window.MouseEvent('mouseleave', { relatedTarget }),
    );
    const labels = () => [...document.querySelectorAll('[data-slot="tooltip-content"][data-open]')].map((popup) => popup.textContent);
    return { counts, find, send, enter, leave, labels };
  };

  for (const pointerType of ['mouse', 'pen']) {
    test(`${kind} action: a ${pointerType} opens the label after the provider's delay, and it stays while the pointer is in it`, async () => {
      const { find, send, enter, leave, labels } = await mountRow();
      const button = find('[data-action="archive"]');
      await enter(button, pointerType);
      await wait(390);
      expect(labels()).toEqual([]);
      await wait(20);
      expect(labels()).toEqual(['Archive']);
      expect(find('[data-action="archive"]')).toBe(button);
      expect(button.hasAttribute('data-popup-open')).toBe(true);

      const popup = document.querySelector('[data-slot="tooltip-content"]')!;
      await leave(button, popup);
      await send(popup, new window.MouseEvent('mouseenter'), new window.MouseEvent('mousemove', { bubbles: true }));
      await wait(1000);
      expect(labels()).toEqual(['Archive']);
      await send(popup, new window.MouseEvent('mouseleave', { relatedTarget: document.body }));
      await send(document.body, new window.MouseEvent('mousemove', { bubbles: true, clientX: 500, clientY: 500 }));
      await wait(50);
      expect(labels()).toEqual([]);
      expect(button.hasAttribute('data-popup-open')).toBe(false);
    });
  }

  test(`${kind} action: hovering the neighbour of a focused button replaces its label and leaves the row details open`, async () => {
    const { find, enter, labels } = await mountRow();
    await enter(find('[data-row]'));
    await wait(20);
    expect(labels()).toEqual(['Row details']);
    await act(async () => { find('[data-action="archive"]').focus(); });
    expect(labels()).toEqual(['Row details', 'Archive']);
    await enter(find('[data-action="open"]'));
    await wait(20);
    expect(labels()).toEqual(['Row details', 'Open']);
  });

  test(`${kind} action: a held touch shows the label and swallows its click, a short one is a plain press`, async () => {
    const { counts, find, send, labels } = await mountRow();
    const button = find('[data-action="archive"]');
    const touch = (type: string) => send(button, new window.PointerEvent(type, { bubbles: true, pointerType: 'touch' }));
    const click = () => send(button, ...['mousedown', 'mouseup', 'click'].map((type) => new window.MouseEvent(type, { bubbles: true, cancelable: true })));
    await touch('pointerover');
    await touch('pointerdown');
    await wait(650);
    expect(labels()).toEqual(['Archive']);
    await touch('pointerup');
    await click();
    expect(counts.clicks).toBe(0);
    await wait(1700);
    expect(labels()).toEqual([]);

    await touch('pointerdown');
    await touch('pointerup');
    await click();
    expect(counts.clicks).toBe(1);
    await wait(650);
    expect(labels()).toEqual([]);
  });
}

test('deferred action: a row at rest mounts no tooltip trigger, and hovering one action mounts only its own', async () => {
  await render(<><DeferredTooltip label="Archive"><button type="button" /></DeferredTooltip><DeferredTooltip label="Open"><button type="button" /></DeferredTooltip></>);
  const triggers = () => host!.querySelectorAll('[data-base-ui-tooltip-trigger]').length;
  expect(triggers()).toBe(0);
  await act(async () => { host!.querySelector('button')!.dispatchEvent(pointer('pointerover')); });
  expect(triggers()).toBe(1);
});
