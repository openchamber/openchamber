import type { PageElement } from "../dom";
import { pageSeam } from "../seam";
import { engineStart } from "./engine";
import { takesText } from "./strokes";

const start = engineStart();
let early: PageElement | null = null;
let asked = !start?.waiting();

const pressed = (): PageElement | null => {
  const { activeElement = null, body } = pageSeam()?.root.ownerDocument ?? {};
  return activeElement !== body && activeElement?.$page ? activeElement : null;
};

if (!asked) start?.whenReady(() => { early = pressed(); });

export function pageHoldsFocus(): boolean {
  if (asked) return false;
  asked = true;
  const now = pressed();
  const holds = now !== null && (now === early || takesText(now));
  early = null;
  return holds;
}
