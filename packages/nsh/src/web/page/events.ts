import type { Handler, PageElement, PageEvent, Value } from "./dom";
import { isHandler } from "./guards";
import type { PageSeam } from "./seam";

const modifiers = (event: PageEvent) => ({ alt: event.altKey, control: event.ctrlKey, platform: event.metaKey, shift: event.shiftKey });
const pressed = (event: PageEvent) => ({ clickCount: event.detail, modifiers: modifiers(event), timestamp: event.timeStamp });
const keyed = (event: PageEvent) => ({ key: event.key, code: event.code, repeat: event.repeat, modifiers: modifiers(event), cancelled: false });
const scrolled = (_: PageEvent, element: PageElement) => ({
  offset: { x: element.scrollLeft, y: element.scrollTop },
  contentSize: { width: element.scrollWidth, height: element.scrollHeight },
  size: { width: element.clientWidth, height: element.clientHeight },
});

const DIRECT = new Map<string, readonly [string, (event: PageEvent, element: PageElement) => Value]>(Object.entries({
  onMouseEnter: ["mouseenter", () => ({})],
  onMouseLeave: ["mouseleave", () => ({})],
  onScroll: ["scroll", scrolled],
}));

export type PageEvents = {
  listen(element: PageElement, name: string, value: Value): void;
  wire(root: PageElement): void;
  run(element: PageElement, handler: Handler, payload: Value): void;
};

export function createEvents(seam: PageSeam, observe: (element: PageElement) => void): PageEvents {
  const { reactive } = seam;
  const run: PageEvents["run"] = (element, handler, payload) => {
    reactive.batch(() => reactive.runWithOwner(element.$page!.owner, () => reactive.untracked(() => reactive.protect(() => handler(payload)))));
  };
  const handlerOf = (element: PageElement, name: string) => element.$page?.handlers.get(name);
  const bubble = (name: string, payload: (event: PageEvent) => Value) => (event: PageEvent) => {
    const end = event.currentTarget.parentNode;
    for (let element: PageElement | null = event.target; element && element !== end; element = element.parentNode) {
      const handler = handlerOf(element, name);
      if (handler) run(element, handler, payload(event));
    }
  };
  const press = (event: PageEvent) => {
    const end = event.currentTarget.parentNode;
    for (let element: PageElement | null = event.target; element && element !== end; element = element.parentNode) {
      const handler = handlerOf(element, "onPress");
      if (!handler) continue;
      if (!element.$page!.disabled) run(element, handler, pressed(event));
      return;
    }
  };
  const own = (name: string, payload: (event: PageEvent) => Value) => (event: PageEvent) => {
    const handler = handlerOf(event.target, name);
    if (handler) run(event.target, handler, payload(event));
  };
  const keyDown = bubble("onKeyDown", keyed);
  return {
    run,
    listen(element, name, value) {
      const { handlers, disabled, heard, focusable } = element.$page!;
      if (!isHandler(value)) {
        handlers.delete(name);
        return;
      }
      handlers.set(name, value);
      if (heard.has(name)) return;
      heard.add(name);
      if (name === "onPress" && !disabled && focusable !== false && !element.hasAttribute("tabindex")) element.tabIndex = 0;
      if (name === "onLayout") observe(element);
      const direct = DIRECT.get(name);
      if (direct) element.addEventListener(direct[0], (event) => {
        const handler = handlerOf(element, name);
        if (handler) run(element, handler, direct[1](event, element));
      }, { passive: true });
    },
    wire(root) {
      root.addEventListener("click", press);
      root.addEventListener("keydown", (event) => {
        const activates = (event.key === "Enter" || event.key === " ") && event.target.tagName !== "INPUT" && handlerOf(event.target, "onPress");
        if (!activates) return keyDown(event);
        event.preventDefault();
        press(event);
      });
      root.addEventListener("keyup", bubble("onKeyUp", keyed));
      root.addEventListener("focusin", own("onFocus", () => ({})));
      root.addEventListener("focusout", own("onBlur", () => ({})));
      root.addEventListener("input", own("onChange", ({ target }) => ({ value: target.value, text: target.value })));
    },
  };
}
