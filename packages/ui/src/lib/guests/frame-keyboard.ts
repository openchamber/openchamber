import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { runNextTask } from '@/lib/timing/runNextTask';

type KeyboardGuard = { answer: (requestId: number, pressed: boolean) => void; stop: () => void };
type PressCheck = { requestId: number; since: number; until: number };

const TAB_SETTLE_MS = 200;
let nextRequestId = 0;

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

  document.addEventListener('focusin', ({ target }) => {
    if (target !== frame) tab = null;
    if (target === typedInto && typedInto) protect(typedInto);
    look();
  }, listen);
  document.addEventListener('focusout', lookNext, listen);
  window.addEventListener('blur', (event) => {
    if (event.target === window && !document.hasFocus()) tab = null;
    lookNext();
  }, listen);
  window.addEventListener('keydown', (event) => {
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
  }, listen);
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
