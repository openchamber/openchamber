import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { runNextTask } from '@/lib/timing/runNextTask';

type KeyboardGuard = { answer: (requestId: number, pressed: boolean) => void; stop: () => void };
type PressCheck = { requestId: number; since: number; until: number };

const TAB_SETTLE_MS = 200;
let nextRequestId = 0;

const forwardedPresses = new WeakMap<Event, HTMLElement>();

export const forwardPressFocus = (press: Event, field: HTMLElement) => {
  if (!press.defaultPrevented) forwardedPresses.set(press, field);
};

const focusesField = (press: MouseEvent, focus: FocusEvent) => {
  if (press.eventPhase !== Event.NONE && forwardedPresses.get(press) === focus.target) return true;
  if (press.defaultPrevented || !isEditableEventTarget(press.target) || !(press.target instanceof HTMLElement)) return false;
  if (press.eventPhase !== Event.NONE) return press.target.closest('input, textarea, select, [contenteditable]') === focus.target;
  return press.target === focus.target && focus.isTrusted
    && 'sourceCapabilities' in press && press.sourceCapabilities != null
    && 'sourceCapabilities' in focus && focus.sourceCapabilities === press.sourceCapabilities;
};

// external: https://github.com/WICG/focus-without-user-activation A page in a frame can move the keyboard focus to itself: at any time in Firefox, after a click in it in Chromium and WebKit. No sandbox flag, permissions policy or inert frame stops it.
export const guardKeyboard = (frame: HTMLIFrameElement, checkPress: (check: PressCheck) => void, onTaken: () => void): KeyboardGuard => {
  const ended = new AbortController();
  const listen = { capture: true, signal: ended.signal };
  let typedInto: HTMLElement | null = null;
  let protectedSince = 0;
  let pending: number | null = null;
  let tab: KeyboardEvent | null = null;
  let tabAt = -Infinity;
  let press: MouseEvent | null = null;
  let pressMayFocus = false;

  const hasFocus = () => document.activeElement === frame;
  const release = () => {
    typedInto = null;
    pending = null;
  };
  const protect = (field: HTMLElement) => {
    typedInto = field;
    protectedSince = performance.timeOrigin + performance.now();
    pending = null;
  };
  const take = () => {
    const back = typedInto;
    release();
    onTaken();
    back?.focus();
  };
  const look = () => {
    if (ended.signal.aborted) return;
    const active = document.activeElement;
    if (active === frame) {
      if (!typedInto || pending !== null) return;
      if (tab && !tab.defaultPrevented && performance.now() - tabAt < TAB_SETTLE_MS) release();
      else {
        pending = ++nextRequestId;
        checkPress({ requestId: pending, since: protectedSince, until: performance.timeOrigin + performance.now() });
      }
      tab = null;
    } else if (active instanceof HTMLElement && active !== typedInto && active !== document.body) {
      if (isEditableEventTarget(active)) protect(active);
      else release();
    }
  };
  const lookNext = () => { runNextTask(look); };

  document.addEventListener('focusin', (event) => {
    const { target } = event;
    const gesture = pressMayFocus ? press : null;
    pressMayFocus = false;
    if (target !== frame) tab = null;
    if (target === typedInto && typedInto) protect(typedInto);
    look();
    if (typedInto && target === typedInto && gesture && focusesField(gesture, event)) {
      protectedSince = performance.timeOrigin + gesture.timeStamp;
    }
  }, listen);
  document.addEventListener('focusout', lookNext, listen);
  window.addEventListener('blur', (event) => {
    if (event.target === window && !document.hasFocus()) tab = null;
    lookNext();
  }, listen);
  window.addEventListener('keydown', (event) => {
    pressMayFocus = false;
    tab = event.key === 'Tab' ? event : null;
    if (tab) tabAt = performance.now();
  }, listen);
  window.addEventListener('keyup', (event) => {
    if (event.key !== 'Tab') return;
    if (hasFocus()) look();
    if (document.activeElement !== document.body) tab = null;
  }, listen);
  window.addEventListener('mousedown', (event) => {
    tab = null;
    press = event;
    pressMayFocus = event.isTrusted && event.button === 0;
    if (pressMayFocus) runNextTask(() => { if (press === event) pressMayFocus = false; });
  }, listen);
  window.addEventListener('mouseup', () => { pressMayFocus = false; }, listen);
  window.addEventListener('click', ({ target }) => {
    const keepsFocus = press === null || press.defaultPrevented;
    press = null;
    if (!hasFocus()) return;
    if (target instanceof HTMLElement && isEditableEventTarget(target)) typedInto = target;
    else if (keepsFocus) return;
    take();
  }, listen);
  look();

  return {
    answer: (requestId, pressed) => {
      if (requestId !== pending) return;
      pending = null;
      if (!hasFocus() || !typedInto) return;
      if (pressed) release();
      else take();
    },
    stop: () => {
      ended.abort();
      release();
    },
  };
};
