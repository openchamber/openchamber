import { createAccessibility } from "./accessibility";
import { touchAction } from "./activation";
import type { DragMoves, Handler, PageElement, PageEvent, Value } from "./dom";
import { createFocus } from "./focus";
import { fieldsOf, isHandler, isNumber, isRecord } from "./guards";
import { createHandlers, NO_HANDLERS } from "./handlers";
import { createKeys } from "./keys";
import { scrollOf } from "./payloads";
import { createContextMenu, createFileDrop, createHover, createWheel, guardWheel } from "./pointer-events";
import { lacks } from "./lacks";
import { createPress } from "./press";
import { defineProps } from "./props";
import type { PageSeam } from "./seam";
import { createSelection } from "./selection";
import { listenForCopy } from "./copy";
import { isField, mark } from "./walk";

const TOUCH = /^on(Touch|(Start|Move)ShouldSetResponder|Responder)/;
const PRESSES = new Set(["onPress", "onPressDown", "onPressUp", "onLongPress"]);
const PANS = new Set(["onPanStart", "onPanEnd"]);
const UNHEARD = new Set(["onRefresh", "onPressOutside", "onViewableItemsChange"]);

export type PageEvents = {
  listen(element: PageElement, name: string, value: Value): void;
  also(element: PageElement, name: string, handler: Handler): () => void;
  keys(element: PageElement, act: (event: PageEvent) => boolean): () => void;
  drag(element: PageElement, start: (event: PageEvent) => DragMoves | undefined, touchAction?: string): () => void;
  run(element: PageElement, handler: Handler, payload: Value): void;
};

export function createEvents(seam: PageSeam, observe: (element: PageElement) => void): PageEvents {
  const { root } = seam;
  const page = createHandlers(seam);
  const focus = createFocus(page);
  const press = createPress(page);
  const keys = createKeys(page, focus, press);
  const hover = createHover(page);
  const files = createFileDrop(page);
  const selection = createSelection(page);
  listenForCopy(root);
  const wheel = createWheel(page, keys.scrollerOf);
  page.connect(seam.input({
    ...files,
    keys: keys.keys,
    keyDown: keys.keyDown,
    keyUp: keys.keyUp,
    scrollKey: keys.scrollKey,
    presses: press.presses,
    pressKey: press.pressKey,
    tab: focus.tab,
    pointerDown(event) {
      hover.flush();
      const taken = press.down(event);
      if (taken !== "own") selection.press(true);
      return taken;
    },
    pointerMove: press.move,
    pointerUp(event, cancelled) {
      hover.flush();
      if (!cancelled && event.pointerType === "mouse") hover.released(event);
      press.up(event, cancelled);
      selection.press(false);
    },
    click: press.click,
    contextMenu: createContextMenu(page),
    wheel,
    selects: (target) => !press.dragging() && selection.selects(target),
    pressFocus: focus.press,
    blocks: press.blocks,
  }));
  const accessibility = createAccessibility(page, focus);

  const heard = (element: PageElement, name: string) => {
    if (UNHEARD.has(name)) lacks(`event ${name}`);
    else if (PRESSES.has(name)) {
      if (name === "onPress") focus.updateStop(element);
      const hears = page.hears(element, name) || [...PRESSES].some((press) => page.hears(element, press));
      const facts = element.$page!;
      const changed = facts.pressable !== hears;
      if ((changed || !facts.role || facts.role === "none") && !isField(element)) {
        facts.pressable = hears;
        if (changed) mark(element, "pg-p", hears);
        accessibility.pressable(element);
      }
    } else if (PANS.has(name)) touchAction(element);
    else if (name === "onWheel") guardWheel(page, element);
    else if (name === "onLayout" && !element.$page!.heard?.has(name)) {
      (element.$page!.heard ??= new Set()).add(name);
      observe(element);
    }
  };
  root.addEventListener("scroll", ({ target }) => {
    if (target.$page && page.hears(target, "onScroll")) page.call(target, "onScroll", scrollOf(target));
  }, { capture: true, passive: true });
  root.addEventListener("scrollend", ({ target }) => {
    if (target.$page && page.hears(target, "onScrollEnd")) page.call(target, "onScrollEnd", { offset: { x: target.scrollLeft, y: target.scrollTop } });
  }, { capture: true, passive: true });

  defineProps({
    delayLongPress: (element, value) => { element.$page!.longPress = isNumber(value) ? value : undefined; },
    autoFocus: (element, value) => { if (value === true) focus.focusElement(element); },
    captureKeys: (element, value) => { element.$page!.capture = value; },
    selectable(element, value) {
      element.$page!.selectable = value === true;
      mark(element, "pg-sel", value === true);
      element.style.userSelect = value === false ? "none" : "";
    },
    pan(element, value) {
      element.$page!.pan = isRecord(value) ? value : undefined;
      touchAction(element);
    },
    panActivation(element, value) {
      element.$page!.activation = isRecord(value) ? value : undefined;
      press.touches().gate(element, value);
      touchAction(element);
    },
    hitSlop(element, value) {
      const sides = fieldsOf(value);
      const slop = (name: string, axis: string) => isNumber(value) ? value : Number(sides[name] ?? sides[axis] ?? 0);
      mark(element, "pg-slop");
      element.style.setProperty("--pg-slop", [slop("top", "vertical"), slop("right", "horizontal"), slop("bottom", "vertical"), slop("left", "horizontal")].map((side) => `${-side}px`).join(" "));
    },
  });

  return {
    run: page.run,
    listen(element, name, value) {
      const facts = element.$page!;
      if (TOUCH.test(name)) {
        if (!isHandler(value) && !facts.heard?.has(name)) return;
        press.touches().set(element, name, isHandler(value) ? value : undefined, facts.owner);
        (facts.heard ??= new Set()).add(name);
        return;
      }
      const had = facts.handlers.has(name);
      if (isHandler(value)) {
        if (facts.handlers === NO_HANDLERS) facts.handlers = new Map();
        facts.handlers.set(name, value);
      } else facts.handlers.delete(name);
      if (had !== facts.handlers.has(name)) heard(element, name);
    },
    also(element, name, handler) {
      const facts = element.$page!;
      facts.also ??= new Map();
      const own = facts.also.get(name) ?? new Set<Handler>();
      facts.also.set(name, own.add(handler));
      heard(element, name);
      return () => {
        own.delete(handler);
        heard(element, name);
      };
    },
    keys(element, act) {
      element.$page!.keys = act;
      return () => { if (element.$page!.keys === act) element.$page!.keys = undefined; };
    },
    drag(element, start, action = "none") {
      element.$page!.drag = start;
      element.$page!.dragTouch = action;
      touchAction(element);
      return () => {
        if (element.$page!.drag === start) element.$page!.drag = undefined;
        element.style.touchAction = "";
        touchAction(element);
      };
    },
  };
}

