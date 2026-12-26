import { cleanup, signal } from "nsh";

const TOGGLE = "openchamber:memory-debug-toggle";

export const toggleMemoryDebug = (): void => { window.dispatchEvent(new CustomEvent(TOGGLE)); };

export function memoryDebugOpen() {
  const open = signal(false);
  const toggle = () => open.update((shown) => !shown);
  window.addEventListener(TOGGLE, toggle);
  cleanup(() => window.removeEventListener(TOGGLE, toggle));
  return open;
}
