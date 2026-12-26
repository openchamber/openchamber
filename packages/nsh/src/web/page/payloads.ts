import type { PageElement, PageEvent, Values } from "./dom";
import type { EngineInput } from "./seam";

const BUTTONS = ["left", "middle", "right", "back", "forward"];
const HELD = [[1, "left"], [2, "right"], [4, "middle"], [8, "back"], [16, "forward"]] as const;

export const buttonName = (button: number): string | null => BUTTONS[button] ?? null;

export const NO_MODIFIERS = { alt: false, control: false, platform: false, shift: false, altGraph: false };

export const modifiersOf = (event: PageEvent) => ({ alt: event.altKey, control: event.ctrlKey, platform: event.metaKey, shift: event.shiftKey, altGraph: false });

export function positions(input: EngineInput, element: PageElement, at: { clientX: number; clientY: number }) {
  const box = element.getBoundingClientRect();
  const across = element.offsetWidth ? box.width / element.offsetWidth : 1;
  const down = element.offsetHeight ? box.height / element.offsetHeight : 1;
  const [x, y] = input.point({ clientX: at.clientX, clientY: at.clientY, target: element });
  return {
    position: { x: (at.clientX - box.left) / (across || 1), y: (at.clientY - box.top) / (down || 1) },
    pagePosition: { x, y },
  };
}

export function mouseOf(input: EngineInput, element: PageElement, event: PageEvent, button: string | null = null): Values {
  return {
    ...positions(input, element, event),
    modifiers: modifiersOf(event),
    pressedButton: HELD.find(([bit]) => event.buttons & bit)?.[1] ?? null,
    button,
    pointerType: event.pointerType === "pen" ? "pen" : "mouse",
    pressure: event.pressure ?? 0,
    tiltX: event.tiltX || 0,
    tiltY: event.tiltY || 0,
  };
}

export const scrollOf = (element: PageElement) => ({
  offset: { x: element.scrollLeft, y: element.scrollTop },
  contentSize: { width: element.scrollWidth, height: element.scrollHeight },
  size: { width: element.clientWidth, height: element.clientHeight },
  zoomScale: 1,
});

export const keyOf = (event: PageEvent, defaultPrevented: boolean) => ({
  key: event.key || "Unidentified",
  code: event.code ?? "",
  repeat: event.repeat,
  modifiers: modifiersOf(event),
  timestamp: event.timeStamp,
  defaultPrevented,
  cancelled: false,
});
