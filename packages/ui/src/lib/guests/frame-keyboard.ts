import { isEditableEventTarget } from '@/hooks/keyboard-shortcut-dom';
import { everyDelay } from '@/lib/timing/everyDelay';
import { runNextTask } from '@/lib/timing/runNextTask';

type KeyboardGuard = { answer: (clicked: boolean) => void; stop: () => void };

const ASK_AGAIN_MS = 500;
const BETWEEN_KEYS_MS = 200;

// external: https://github.com/WICG/focus-without-user-activation A page in a frame can move the keyboard focus to itself: at any time in Firefox, after a click in it in Chromium and WebKit. No sandbox flag, permissions policy or inert frame stops it.
export const guardKeyboard = (frame: HTMLIFrameElement, askIfClicked: () => void, onTaken: () => void): KeyboardGuard => {
  const ended = new AbortController();
  const listen = { capture: true, signal: ended.signal };
  let typedInto: HTMLElement | null = null;
  let stopAsking: (() => void) | null = null;
  let typedAt = -Infinity;
  let tab: KeyboardEvent | null = null;
  let press: MouseEvent | null = null;

  const hasFocus = () => document.activeElement === frame;
  const dropShield = () => {
    stopAsking?.();
    stopAsking = null;
    frame.style.pointerEvents = '';
  };
  const release = () => {
    typedInto = null;
    dropShield();
  };
  const protect = (field: HTMLElement) => {
    dropShield();
    typedInto = field;
    frame.style.pointerEvents = 'none';
    stopAsking = everyDelay(ASK_AGAIN_MS, askIfClicked);
    askIfClicked();
  };
  const take = () => {
    const back = typedInto;
    release();
    onTaken();
    back?.focus();
  };
  const cannotBeClick = () => stopAsking !== null
    || performance.now() - typedAt < BETWEEN_KEYS_MS
    || (!matchMedia('(any-pointer: coarse)').matches && !frame.matches(':hover'));
  const look = () => {
    if (ended.signal.aborted) return;
    const active = document.activeElement;
    if (active === frame) {
      if (!typedInto) return;
      if (tab && !tab.defaultPrevented) release();
      else if (cannotBeClick()) take();
      else askIfClicked();
    } else if (active instanceof HTMLElement && active !== typedInto && active !== document.body) {
      if (isEditableEventTarget(active)) protect(active);
      else release();
    }
  };
  const lookNext = () => { runNextTask(look); };

  document.addEventListener('focusin', ({ target }) => {
    if (target !== frame) tab = null;
    look();
  }, listen);
  document.addEventListener('focusout', lookNext, listen);
  window.addEventListener('blur', lookNext, listen);
  window.addEventListener('keydown', (event) => {
    typedAt = performance.now();
    tab = event.key === 'Tab' ? event : null;
  }, listen);
  window.addEventListener('keyup', () => { tab = null; }, listen);
  window.addEventListener('mousedown', (event) => { press = event; }, listen);
  window.addEventListener('click', ({ target }) => {
    const keepsFocus = press === null || press.defaultPrevented;
    press = null;
    if (!hasFocus()) return;
    if (target instanceof HTMLElement && isEditableEventTarget(target)) typedInto = target;
    else if (keepsFocus) return;
    take();
  }, listen);
  frame.parentElement?.addEventListener('pointerdown', dropShield, listen);
  look();

  return {
    answer: (clicked) => {
      if (!hasFocus()) {
        if (!clicked) dropShield();
      } else if (typedInto) {
        if (clicked && !stopAsking) release();
        else take();
      }
    },
    stop: () => {
      ended.abort();
      release();
    },
  };
};
