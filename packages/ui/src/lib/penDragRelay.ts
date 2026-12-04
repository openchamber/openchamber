type PressedMouse = {
  pointerId: number;
  buttons: number;
  path: readonly EventTarget[];
  receiver: Element | null;
};

const capturingElement = (pressed: PressedMouse): Element | null => {
  for (const target of pressed.path) {
    if (target instanceof Element && target.hasPointerCapture(pressed.pointerId)) return target;
  }
  return null;
};

const relayedMove = (pen: PointerEvent, pressed: PressedMouse): PointerEvent => new PointerEvent('pointermove', {
  bubbles: true,
  cancelable: true,
  composed: true,
  view: pen.view,
  pointerId: pressed.pointerId,
  pointerType: 'mouse',
  isPrimary: true,
  button: -1,
  buttons: pressed.buttons,
  clientX: pen.clientX,
  clientY: pen.clientY,
  screenX: pen.screenX,
  screenY: pen.screenY,
  movementX: pen.movementX,
  movementY: pen.movementY,
  ctrlKey: pen.ctrlKey,
  shiftKey: pen.shiftKey,
  altKey: pen.altKey,
  metaKey: pen.metaKey,
});

const isDesktopLinux = (win: Window): boolean => /\bLinux\b/.test(win.navigator.userAgent) && !/\bAndroid\b/.test(win.navigator.userAgent);

const installedOn = new WeakSet<Window>();

export const installPenDragRelay = (win: Window = window): void => {
  if (installedOn.has(win) || !isDesktopLinux(win)) return;
  installedOn.add(win);
  let pressed: PressedMouse | null = null;

  win.addEventListener('pointerdown', (event) => {
    pressed = event.pointerType === 'mouse'
      ? { pointerId: event.pointerId, buttons: event.buttons, path: event.composedPath(), receiver: null }
      : null;
  }, true);
  win.addEventListener('pointerdown', (event) => {
    if (pressed && event.pointerId === pressed.pointerId) pressed.receiver = capturingElement(pressed);
  });

  const release = (event: PointerEvent) => {
    if (event.pointerId === pressed?.pointerId) pressed = null;
  };
  win.addEventListener('pointerup', release, true);
  win.addEventListener('pointercancel', release, true);
  win.addEventListener('blur', () => { pressed = null; });

  win.addEventListener('pointermove', (event) => {
    if (!pressed) return;
    if (event.pointerType === 'mouse') {
      if (event.pointerId === pressed.pointerId && event.buttons === 0 && event.isTrusted) pressed = null;
      return;
    }
    if (event.pointerType !== 'pen' || !event.isPrimary) return;
    pressed.receiver ??= capturingElement(pressed);
    const receiver = pressed.receiver ?? event.composedPath()[0];
    if (!receiver) return;
    event.stopImmediatePropagation();
    receiver.dispatchEvent(relayedMove(event, pressed));
  }, true);
};
