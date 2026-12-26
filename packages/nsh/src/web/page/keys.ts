import type { PageElement, PageEvent } from "./dom";
import type { PageFocus } from "./focus";
import { isList } from "./guards";
import type { Handlers } from "./handlers";
import { keyOf } from "./payloads";
import type { createPress } from "./press";
import { isField, KEEPS_KEYS, partAround, pathOf } from "./walk";

const NAMES = new Map([
  ["escape", "Escape"], ["esc", "Escape"], ["enter", "Enter"], ["return", "Enter"], ["tab", "Tab"], ["space", " "], ["backspace", "Backspace"], ["delete", "Delete"], ["insert", "Insert"],
  ["up", "ArrowUp"], ["down", "ArrowDown"], ["left", "ArrowLeft"], ["right", "ArrowRight"], ["arrowup", "ArrowUp"], ["arrowdown", "ArrowDown"], ["arrowleft", "ArrowLeft"], ["arrowright", "ArrowRight"],
  ["home", "Home"], ["end", "End"], ["pageup", "PageUp"], ["pagedown", "PageDown"], ["plus", "="], ["minus", "-"],
]);
const SCROLLS = new Map<string, readonly ["x" | "y", number, number]>([
  ["ArrowUp", ["y", -40, 0]], ["ArrowDown", ["y", 40, 0]], ["ArrowLeft", ["x", -40, 0]], ["ArrowRight", ["x", 40, 0]],
  ["PageUp", ["y", 0, -0.875]], ["PageDown", ["y", 0, 0.875]], [" ", ["y", 0, 0.875]], ["Home", ["y", 0, -Infinity]], ["End", ["y", 0, Infinity]],
]);

type Stroke = { code: number; control: boolean; alt: boolean; shift: boolean; meta: boolean };

export function createKeys(page: Handlers, focus: PageFocus, press: ReturnType<typeof createPress>) {
  const strokes = new Map<string, Stroke>();
  const strokeOf = (text: string): Stroke => {
    let stroke = strokes.get(text);
    if (!stroke) {
      const parts = text.toLowerCase().split("+");
      const name = parts.pop() || "plus";
      const { apple } = page.input;
      const has = (...names: string[]) => parts.some((part) => names.includes(part));
      const named = /^f\d+$/.test(name) ? name.toUpperCase() : NAMES.get(name) ?? name;
      stroke = {
        code: page.input.keyCode({ key: named }),
        control: has("ctrl", "control") || (!apple && has("mod", "cmdorctrl")),
        meta: has("cmd", "command", "meta", "super", "win") || (apple && has("mod", "cmdorctrl")),
        alt: has("alt", "option", "opt"),
        shift: has("shift"),
      };
      strokes.set(text, stroke);
    }
    return stroke;
  };
  const captures = (element: PageElement, event: PageEvent): boolean => {
    const { capture, disabled } = element.$page!;
    if (!capture || disabled) return false;
    if (capture === "all") return true;
    if (!isList(capture)) return false;
    const code = page.input.keyCode(event);
    return capture.some((text) => {
      const stroke = strokeOf(String(text));
      return stroke.code === code && stroke.control === event.ctrlKey && stroke.meta === event.metaKey && stroke.alt === event.altKey && stroke.shift === event.shiftKey;
    });
  };
  const typeIntoField = (path: readonly PageElement[], event: PageEvent) => {
    if (event.ctrlKey || event.altKey || event.metaKey || event.key === " " || (event.key !== "Dead" && [...event.key].length !== 1)) return;
    const around = path.find(({ $page }) => $page!.capture === "text" && !$page!.disabled);
    const field = around && [...around.querySelectorAll(".pg-in")].find((element) => !element.disabled);
    if (field) focus.focusElement(field);
  };
  const raw = (event: PageEvent, target: PageElement, name: "onKeyDown" | "onKeyUp", inside?: boolean): boolean => {
    if ((partAround(target) !== null) !== (inside !== undefined) || target.matches(KEEPS_KEYS) || isField(target) || event.isComposing) return false;
    const path = pathOf(target, page.root);
    const captured = path.some((element) => captures(element, event)) || inside === true;
    const heard = path.filter((element) => !element.$page!.disabled && page.hears(element, name));
    if (heard.length) page.batch(() => { for (const element of heard) page.call(element, name, keyOf(event, captured)); });
    if (!captured && name === "onKeyDown") typeIntoField(path, event);
    return captured;
  };

  const overflows = (element: PageElement, axis: "x" | "y") => {
    if (axis === "x" ? element.scrollWidth <= element.clientWidth : element.scrollHeight <= element.clientHeight) return false;
    const { overflowX, overflowY } = page.root.ownerDocument.defaultView.getComputedStyle(element);
    const overflow = axis === "x" ? overflowX : overflowY;
    return overflow === "auto" || overflow === "scroll";
  };
  const scrollerOf = (target: PageElement | null, axis: "x" | "y") => pathOf(target, page.root).find((element) => overflows(element, axis));

  return {
    scrollerOf,
    keys(event: PageEvent, target: PageElement | null, binding: number): boolean {
      if (event.key === "Escape" && focus.escape(event, binding, pathOf(target, page.root).find((element) => captures(element, event)))) return true;
      if (!target?.$page || (binding >= 0 && page.input.overFocused(binding))) return false;
      return pathOf(target, page.root).some((element) => {
        const act = element.$page!.keys;
        let taken = false;
        if (act && !element.$page!.disabled) page.batch(() => { taken = act(event); });
        return taken;
      });
    },
    keyDown: (event: PageEvent, target: PageElement, inside?: boolean) => raw(event, target, "onKeyDown", inside),
    keyUp(event: PageEvent, inside?: boolean): boolean {
      const target = page.root.ownerDocument.activeElement;
      const captured = !!target && page.root.contains(target) && raw(event, target, "onKeyUp", inside);
      if (inside === undefined && event.key === " " && press.keyHeld()) press.keyEnd(!captured);
      return captured;
    },
    scrollKey(event: PageEvent, target: PageElement | null, hover: readonly [number, number] | undefined): boolean {
      const how = SCROLLS.get(event.key);
      if (!how || (event.shiftKey && event.key !== " ")) return false;
      const [axis, points, pages] = how;
      const focused = target && target !== page.root ? target : null;
      const start = focused ?? (hover ? page.root.ownerDocument.elementFromPoint(hover[0], hover[1]) : null);
      if (start && partAround(start)) return false;
      const scroller = scrollerOf(start, axis);
      if (!scroller) return false;
      if (focused?.$page) return true;
      const size = axis === "x" ? scroller.scrollWidth : scroller.scrollHeight;
      const by = points || (Number.isFinite(pages) ? pages * scroller.clientHeight * (event.shiftKey ? -1 : 1) : Math.sign(pages) * size);
      event.preventDefault();
      scroller.scrollBy({ [axis === "x" ? "left" : "top"]: by, behavior: "smooth" });
      return true;
    },
  };
}
