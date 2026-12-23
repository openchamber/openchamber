import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

let startPointerZoneDrag: typeof import('./zoneDrag').startPointerZoneDrag;
let startZoneDragGesture: typeof import('./zoneDrag').startZoneDragGesture;
let useZoneDragStore: typeof import('./zoneDrag').useZoneDragStore;
let useUIStore: typeof import('@/stores/useUIStore').useUIStore;

const pointerEvent = (
  type: string,
  init: { clientX: number; clientY: number; pointerId?: number; buttons?: number; pointerType?: string },
): PointerEvent => {
  const event = new PointerEvent(type, {
    bubbles: true,
    cancelable: true,
    clientX: init.clientX,
    clientY: init.clientY,
    pointerId: init.pointerId ?? 1,
    buttons: init.buttons ?? 0,
    pointerType: init.pointerType ?? 'mouse',
  });
  Object.defineProperties(event, {
    pointerId: { value: init.pointerId ?? 1 },
    buttons: { value: init.buttons ?? 0 },
    pointerType: { value: init.pointerType ?? 'mouse' },
  });
  return event;
};

describe('zone drag lifecycle', () => {
  let dom: Window;
  let restoreGlobals: () => void;
  let header: HTMLElement;
  let capturedOnHeader: Set<number>;
  let capturedOnRoot: Set<number>;

  const installCapture = (element: Element, store: Set<number>) => {
    element.setPointerCapture = (id: number) => { store.add(id); };
    element.releasePointerCapture = (id: number) => { store.delete(id); };
    element.hasPointerCapture = (id: number) => store.has(id);
  };

  beforeEach(async () => {
    dom = new Window({ url: 'http://localhost' });
    const globals = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      Node: dom.Node,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      Event: dom.Event,
      MouseEvent: dom.MouseEvent,
      PointerEvent: dom.PointerEvent,
      KeyboardEvent: dom.KeyboardEvent,
      DOMRect: dom.DOMRect,
      getComputedStyle: dom.getComputedStyle.bind(dom),
    };
    const previous = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
    for (const [name, value] of Object.entries(globals)) {
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    restoreGlobals = () => {
      for (const [name, descriptor] of previous) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    };

    const row = document.createElement('div');
    row.setAttribute('data-workspace-row', '');
    row.getBoundingClientRect = () => new DOMRect(0, 40, 1200, 760);
    const chat = document.createElement('div');
    chat.setAttribute('data-workspace-chat', '');
    chat.getBoundingClientRect = () => new DOMRect(0, 40, 700, 760);
    row.append(chat);
    header = document.createElement('header');
    document.body.append(row, header);

    capturedOnHeader = new Set();
    capturedOnRoot = new Set();
    installCapture(header, capturedOnHeader);
    installCapture(document.documentElement, capturedOnRoot);

    ({ startPointerZoneDrag, startZoneDragGesture, useZoneDragStore } = await import('./zoneDrag'));
    ({ useUIStore } = await import('@/stores/useUIStore'));
    useZoneDragStore.setState({ drag: null, hovered: null });
    useUIStore.setState({ contextSurfaceZones: {} });
  });

  afterEach(async () => {
    useZoneDragStore.setState({ drag: null, hovered: null });
    await dom.happyDOM.close();
    restoreGlobals();
  });

  const beginHeaderDrag = (pointerId = 1) => {
    const cancel = startPointerZoneDrag(
      header,
      pointerEvent('pointerdown', { clientX: 900, clientY: 60, pointerId, buttons: 1 }),
      { mode: 'file', label: 'Files', from: 'right' },
      '/demo',
      8,
    );
    window.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 300, pointerId, buttons: 1 }));
    return cancel;
  };

  test('Escape cancels an active header drag, releases pointer capture, and leaves placement unchanged', () => {
    beginHeaderDrag(7);
    expect(useZoneDragStore.getState().drag?.mode).toBe('file');
    expect(capturedOnHeader.has(7)).toBe(true);

    const esc = new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(esc);

    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(capturedOnHeader.has(7)).toBe(false);
    expect(esc.defaultPrevented).toBe(true);
    expect(useUIStore.getState().contextSurfaceZones.file).toBeUndefined();
  });

  test('header drag cancels when a move arrives without the primary button held', () => {
    beginHeaderDrag(3);
    expect(useZoneDragStore.getState().drag).not.toBeNull();

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 100, clientY: 300, pointerId: 3, buttons: 0 }));

    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(capturedOnHeader.has(3)).toBe(false);
    expect(useUIStore.getState().contextSurfaceZones.file).toBeUndefined();
  });

  test('header press that misses release before the threshold disarms on the next unpressed move', () => {
    startPointerZoneDrag(
      header,
      pointerEvent('pointerdown', { clientX: 900, clientY: 60, pointerId: 4, buttons: 1 }),
      { mode: 'file', label: 'Files', from: 'right' },
      '/demo',
      8,
    );
    window.dispatchEvent(pointerEvent('pointermove', { clientX: 897, clientY: 60, pointerId: 4, buttons: 1 }));
    expect(useZoneDragStore.getState().drag).toBeNull();

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 300, pointerId: 4, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).toBeNull();

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 200, clientY: 300, pointerId: 4, buttons: 1 }));
    expect(useZoneDragStore.getState().drag).toBeNull();
  });

  test('header drag cancels on blur, pointercancel, lostpointercapture, hidden document, and unmount cleanup', () => {
    const interruptors: Array<() => void> = [
      () => { window.dispatchEvent(new Event('blur')); },
      () => { window.dispatchEvent(pointerEvent('pointercancel', { clientX: 500, clientY: 300, pointerId: 1, buttons: 0 })); },
      () => { header.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 500, clientY: 300, pointerId: 1, buttons: 0 })); },
      () => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
      },
    ];

    for (const interrupt of interruptors) {
      beginHeaderDrag(1);
      expect(useZoneDragStore.getState().drag).not.toBeNull();
      interrupt();
      expect(useZoneDragStore.getState().drag).toBeNull();
      expect(capturedOnHeader.size).toBe(0);
    }

    const cancel = beginHeaderDrag(5);
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    cancel();
    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(capturedOnHeader.has(5)).toBe(false);
  });

  test('header drag ignores other pointers and evaluates release coordinates before docking', () => {
    beginHeaderDrag(2);
    window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 2, buttons: 1 }));
    expect(useZoneDragStore.getState().hovered).toBe('left');

    window.dispatchEvent(pointerEvent('pointerup', { clientX: 80, clientY: 300, pointerId: 99, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).not.toBeNull();

    window.dispatchEvent(pointerEvent('pointerup', { clientX: -50, clientY: 300, pointerId: 2, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(useUIStore.getState().contextSurfaceZones.file).toBeUndefined();

    beginHeaderDrag(6);
    window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 6, buttons: 1 }));
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 80, clientY: 300, pointerId: 6, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(capturedOnHeader.has(6)).toBe(false);
    expect(useUIStore.getState().contextSurfaceZones.file).toBe('left');
  });

  test('stale cancel handle from a finished header drag does not cancel a later drag', () => {
    const staleCancel = beginHeaderDrag(1);
    window.dispatchEvent(pointerEvent('pointerup', { clientX: 80, clientY: 300, pointerId: 1, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).toBeNull();

    beginHeaderDrag(2);
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    staleCancel();
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    window.dispatchEvent(new Event('blur'));
  });

  test('drag-out gesture detaches on terminal interruption, ignores other pointers, and survives re-entry and lostpointercapture', () => {
    const start = () => startZoneDragGesture(
      { mode: 'file', label: 'Files', from: 'right' },
      (point) => point.y > 100,
    );

    const terminalInterruptors: Array<() => void> = [
      () => { window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 11, buttons: 0 })); },
      () => { window.dispatchEvent(new Event('blur')); },
      () => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true })); },
      () => { window.dispatchEvent(pointerEvent('pointercancel', { clientX: 80, clientY: 300, pointerId: 11, buttons: 0 })); },
    ];

    for (const interrupt of terminalInterruptors) {
      start();
      window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 11, buttons: 1 }));
      expect(useZoneDragStore.getState().drag?.mode).toBe('file');
      expect(capturedOnRoot.has(11)).toBe(true);

      interrupt();
      expect(useZoneDragStore.getState().drag).toBeNull();
      expect(capturedOnRoot.size).toBe(0);

      window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 11, buttons: 1 }));
      expect(useZoneDragStore.getState().drag).toBeNull();
      expect(capturedOnRoot.size).toBe(0);
    }

    const gesture = start();
    window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 14, buttons: 1 }));
    expect(useZoneDragStore.getState().hovered).toBe('left');

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 500, clientY: 300, pointerId: 99, buttons: 0 }));
    window.dispatchEvent(pointerEvent('pointercancel', { clientX: 500, clientY: 300, pointerId: 99, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    expect(useZoneDragStore.getState().hovered).toBe('left');

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 50, pointerId: 14, buttons: 1 }));
    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(capturedOnRoot.has(14)).toBe(false);

    window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 14, buttons: 1 }));
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    document.documentElement.dispatchEvent(pointerEvent('lostpointercapture', { clientX: 80, clientY: 300, pointerId: 14, buttons: 0 }));
    expect(useZoneDragStore.getState().drag).not.toBeNull();
    expect(gesture.finish('/demo')).toBe(true);
    expect(useZoneDragStore.getState().drag).toBeNull();
    expect(useUIStore.getState().contextSurfaceZones.file).toBe('left');
  });

  test('drag-out placement follows the release point instead of the last hovered target', () => {
    const release = (clientX: number, clientY: number) => {
      const gesture = startZoneDragGesture(
        { mode: 'file', label: 'Files', from: 'right' },
        (point) => point.y > 100,
      );
      window.dispatchEvent(pointerEvent('pointermove', { clientX: 80, clientY: 300, pointerId: 21, buttons: 1 }));
      expect(useZoneDragStore.getState().hovered).toBe('left');
      window.dispatchEvent(pointerEvent('pointerup', { clientX: 500, clientY: 780, pointerId: 99 }));
      expect(useZoneDragStore.getState().hovered).toBe('left');
      window.dispatchEvent(pointerEvent('pointerup', { clientX, clientY, pointerId: 21 }));
      const consumed = gesture.finish('/demo');
      expect(useZoneDragStore.getState().drag).toBeNull();
      expect(capturedOnRoot.size).toBe(0);
      return consumed;
    };

    expect(release(-50, 300)).toBe(true);
    expect(useUIStore.getState().contextSurfaceZones.file).toBeUndefined();

    expect(release(80, 50)).toBe(false);
    expect(useUIStore.getState().contextSurfaceZones.file).toBeUndefined();

    expect(release(350, 780)).toBe(true);
    expect(useUIStore.getState().contextSurfaceZones.file).toBe('bottom');
  });
});
