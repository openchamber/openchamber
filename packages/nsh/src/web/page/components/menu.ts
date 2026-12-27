import { context } from "nsh";

import { definePageComponent } from "../components";
import type { Handler, PageElement, PageEvent, PageRect, Value } from "../dom";
import { focusElement, focusScope, stopsIn, tabFrom } from "../focus";
import { fieldsOf, isNumber, isWords } from "../guards";
import { lacks } from "../lacks";
import type { Layer, LayerOptions } from "../overlay";
import { createPresence, transitionsOf } from "../presence";
import type { PageProps } from "../seam";
import { createTypeahead, findTyped, pageAmong, stepAmong, stepOf, type Step } from "../stepping";
import { isField, whenConnected } from "../walk";
import type { ControlKit } from "./kit";
import { createPopup, describe, EVENTS, LOOKS, looksOf, placingOf, PLACING, type Popup, type PopoverKit, type Reason, showPopup, touch, without } from "./popover";

export type MenuKit = ControlKit & PopoverKit;

type Item = { element: PageElement; isOff(): boolean; label(): Value; enter?(): void };

type Opened = { isOpen(): boolean; request(open: boolean, reason: Reason): void };

type Shared = {
  looks: PageProps;
  pointed: Item | null;
  spot: { level: Level; item: Item; at: number } | null;
  waiting: { timer: ReturnType<typeof setTimeout>; opens: Opened | null } | null;
  close(reason: Reason): void;
  tab(back: boolean): void;
};

type Level = {
  menu: Shared;
  items: Map<PageElement, Item>;
  submenus: Set<Opened>;
  box: PageElement | null;
  scroller: PageElement | null;
  wanted: number | "last" | null;
  regained: number | null;
  whenThere(): void;
  isOpen(): boolean;
  leave?(): void;
};

const MENU = new Set<string>([
  "open", "defaultOpen", "trigger", "children", "presentation", "backdropClass", "backdropStyle", "grabber", "grabberClass", "grabberStyle",
  "grabberContent", "grabberAccessibilityLabel", "collisionAlign", "anchorInset", ...PLACING, ...LOOKS, ...EVENTS,
]);
const CONTEXT_MENU = new Set<string>([...MENU, "disabled", "items", "title", "preview"]);
const SUBMENU = new Set<string>(["open", "disabled", "trigger", "back", "children", "popupClass", "onOpenChange", ...PLACING]);
const ITEM = new Set(["checked", "checkedStyle", "destructive", "closeOnSelect", "indicator", "indicatorClass", "indicatorStyle", "onSelect"]);
const SUBMENU_OPENS_MS = 120;
const SUBMENU_CLOSES_MS = 300;
const HOLD_MS = 400;
const HOLD_SLOP = 10;
const APP_ANSWERS_MS = 1000;
const [PRECEDING, FOLLOWING, CONTAINS, INSIDE] = [2, 4, 8, 16];

const MenuLevel = context<Level | null>(null);

const lengthOf = (value: string) => Number.parseFloat(value) || 0;
const styleOf = (element: PageElement) => element.ownerDocument.defaultView.getComputedStyle(element);
export const activeIn = (element: PageElement): PageElement | null => element.ownerDocument.activeElement;
const comesBefore = (a: PageElement, b: PageElement) => (a.compareDocumentPosition(b) & FOLLOWING) !== 0;

export function fitToRoom(box: PageElement, scroller: PageElement, placed: Value): void {
  const { height } = fieldsOf(fieldsOf(placed).available);
  if (!isNumber(height)) return;
  const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = styleOf(box);
  scroller.style.maxHeight = `${Math.max(0, height - [paddingTop, paddingBottom, borderTopWidth, borderBottomWidth].reduce((sum, side) => sum + lengthOf(side), 0))}px`;
}

function reachEdges(box: PageElement, scroller: PageElement): void {
  const { paddingLeft, paddingRight } = styleOf(box);
  Object.assign(scroller.style, { paddingLeft, paddingRight, marginLeft: `-${paddingLeft}`, marginRight: `-${paddingRight}` });
}
export function tabPast(root: PageElement, trigger: PageElement, back: boolean): void {
  focusElement(trigger);
  if (tabFrom(trigger, back)) return;
  const stops = stopsIn(root).filter((stop) => !stop.closest(".pg-layer") || stop.closest(".pg-layer") === trigger.closest(".pg-layer"));
  const way = (stop: PageElement) => trigger.compareDocumentPosition(stop);
  const next = back
    ? stops.findLast((stop) => (way(stop) & PRECEDING) !== 0 && (way(stop) & CONTAINS) === 0)
    : stops.find((stop) => (way(stop) & FOLLOWING) !== 0 && (way(stop) & INSIDE) === 0);
  next?.focus({ focusVisible: true });
}

const settleWaiting = (menu: Shared) => {
  if (menu.waiting) clearTimeout(menu.waiting.timer);
  menu.waiting = null;
};

function closeOthers(level: Level, kept: Opened | null, reason: Reason): void {
  settleWaiting(level.menu);
  for (const submenu of [...level.submenus]) if (submenu !== kept && submenu.isOpen()) submenu.request(false, reason);
}

function pointerOverItem(level: Level, act: (act: () => void) => void): void {
  const { menu } = level;
  if (![...level.submenus].some((submenu) => submenu.isOpen())) settleWaiting(menu);
  else if (!menu.waiting || menu.waiting.opens) {
    settleWaiting(menu);
    menu.waiting = { opens: null, timer: setTimeout(() => act(() => closeOthers(level, null, "hover")), SUBMENU_CLOSES_MS) };
  }
}

function createLevel(menu: Shared, isOpen: () => boolean): Level {
  return { menu, isOpen, items: new Map(), submenus: new Set(), box: null, scroller: null, wanted: null, regained: null, whenThere() {} };
}

const inOrder = (level: Level) => [...level.items.values()].filter(({ element }) => element.isConnected).sort((a, b) => comesBefore(a.element, b.element) ? -1 : 1);

function currentOf(level: Level): Item | undefined {
  for (let at = level.box && activeIn(level.box); at && at !== level.box; at = at.parentNode) {
    const item = level.items.get(at);
    if (item) return item;
  }
  return undefined;
}

export function followMouse({ seam }: ControlKit, element: PageElement, moves: () => void): void {
  const { batch, untracked, cleanup } = seam.reactive;
  const moved = ({ pointerType, movementX, movementY }: PageEvent) => {
    if (pointerType === "mouse" && (movementX !== 0 || movementY !== 0)) batch(() => untracked(moves));
  };
  element.addEventListener("pointermove", moved, { passive: true });
  cleanup(() => element.removeEventListener("pointermove", moved));
}

function moveTo(item: Item): void {
  focusElement(item.element);
  item.element.scrollIntoView({ block: "nearest" });
}
function focusWanted(level: Level): void {
  const { wanted, box } = level;
  if (wanted === null || !box?.isConnected || !level.isOpen()) return;
  const late = [...level.items.keys()].find((element) => !element.isConnected);
  if (late) {
    level.whenThere();
    level.whenThere = whenConnected(late, () => focusWanted(level));
    return;
  }
  const items = inOrder(level);
  const enabled = items.flatMap((item, at) => item.isOff() ? [] : at);
  const at = wanted === "last" ? enabled.at(-1) : enabled.find((place) => place >= wanted) ?? enabled.at(-1);
  if (at === undefined) return;
  level.wanted = null;
  moveTo(items[at]!);
}

function standIn(level: Level): void {
  const { box } = level;
  if (!box?.isConnected || !level.isOpen() || activeIn(box)?.$page) return;
  focusWanted(level);
  if (level.wanted !== null) box.focus({ preventScroll: true });
}

function step(level: Level, way: Step): void {
  const items = inOrder(level);
  const current = currentOf(level);
  const at = current ? items.indexOf(current) : -1;
  let next: number | undefined;
  if (way === "pageDown" || way === "pageUp") {
    const view = level.scroller!.getBoundingClientRect();
    const places = items.map(({ element }) => {
      const { top, height } = element.getBoundingClientRect();
      return { top: top - view.top, bottom: top - view.top + height };
    });
    next = pageAmong(places, view.height, (place) => items[place]!.isOff(), at, way === "pageDown");
  } else next = stepAmong(items.flatMap((item, place) => item.isOff() ? [] : place), at, way, 1);
  if (next === undefined) return;
  level.menu.pointed = null;
  moveTo(items[next]!);
}

function createKeys(level: Level) {
  const typeahead = createTypeahead();
  const act = (event: PageEvent): boolean => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return false;
    if (event.key === "Tab") {
      level.menu.tab(event.shiftKey);
      return true;
    }
    if (isField(event.target)) return false;
    const way = event.shiftKey ? undefined : stepOf(event.key);
    if (way) {
      step(level, way);
      return true;
    }
    const [into, out] = styleOf(level.box!).direction === "rtl" ? ["ArrowLeft", "ArrowRight"] : ["ArrowRight", "ArrowLeft"];
    const space = event.key === " " && !typeahead.typing(event.timeStamp);
    const enter = currentOf(level)?.enter;
    if (enter && (event.key === into || event.key === "Enter" || space)) {
      if (!event.repeat) enter();
      return true;
    }
    if (level.leave && event.key === out) {
      level.leave();
      return true;
    }
    if (space || [...event.key].length !== 1) return false;
    if (event.repeat) return true;
    const items = inOrder(level);
    const current = currentOf(level);
    const texts = items.map((item) => item.isOff() ? undefined : String(item.label() ?? item.element.textContent ?? ""));
    const found = findTyped(texts, current ? items.indexOf(current) : -1, typeahead.push(event.key, event.timeStamp));
    if (found !== undefined) moveTo(items[found]!);
    return true;
  };
  return { act, clear: typeahead.clear };
}

type Shows = { popup: Popup; looks: PageProps; children: PageProps; options(): LayerOptions; restore: false | (() => PageElement | null); escape(): void; takesFocus(): boolean };

function showLevel(kit: MenuKit, level: Level, { popup, looks, children, options, restore, escape, takesFocus }: Shows): void {
  const { seam, make, prop, insert, events } = kit;
  const { reactive } = seam;
  const presence = createPresence(seam, popup.isOpen, looksOf(looks));
  const keys = createKeys(level);
  const build = () => {
    const scroller = make("scroll", "div", "pg-s pg-menu");
    prop(scroller, "scrollbar", false);
    level.scroller = scroller;
    MenuLevel.Provider({ value: level, get children() { insert(scroller, () => children.children); return null; } });
    return scroller;
  };
  const shown: PageProps = {
    get popupClass() { return looks.popupClass; },
    get popupStyle() { return looks.popupStyle; },
    get popupStartingClass() { return looks.popupStartingClass; },
    get popupStartingStyle() { return looks.popupStartingStyle; },
    get popupEndingClass() { return looks.popupEndingClass; },
    get popupEndingStyle() { return looks.popupEndingStyle; },
    get children() { return reactive.untracked(build); },
  };
  const position: Handler = (placed) => {
    fitToRoom(level.box!, level.scroller!, placed);
    popup.emit("onPosition", placed);
  };
  showPopup(kit, shown, popup, presence, () => ({ ...options(), onPosition: position }), (layer: Layer) => {
    const { box, root } = layer;
    level.box = box;
    box.tabIndex = -1;
    prop(box, "role", "menu");
    events.listen(box, "onContextMenu", kit.idle);
    reactive.cleanup(events.keys(box, (event) => event.target.closest(".pg-layer") === root && keys.act(event)));
    queueMicrotask(() => { if (root.isConnected) reachEdges(box, level.scroller!); });
    reactive.renderEffect(() => {
      if (!popup.isOpen()) return;
      keys.clear();
      reactive.untracked(() => focusScope(box, {
        restore,
        onEscape: escape,
        initial() {
          if (level.wanted === null) return takesFocus() ? box : null;
          focusWanted(level);
          return level.wanted === null ? null : box;
        },
      }));
    });
    reactive.cleanup(() => {
      level.box = null;
      level.scroller = null;
    });
  });
}

function join(kit: MenuKit, level: Level, item: Item, kept: Opened | null, arrive: () => void): void {
  const { events, seam } = kit;
  const { cleanup, batch, untracked } = seam.reactive;
  const { element } = item;
  const { menu } = level;
  const hears = (name: string, handler: () => void) => cleanup(events.also(element, name, handler));
  level.items.set(element, item);
  cleanup(() => {
    const { spot } = menu;
    const hadFocus = spot?.item === item && (element.contains(activeIn(element)) || !activeIn(element)?.$page);
    level.items.delete(element);
    if (menu.pointed === item) menu.pointed = null;
    if (!hadFocus || !untracked(level.isOpen)) return;
    level.wanted = spot.at;
    queueMicrotask(() => batch(() => untracked(() => standIn(level))));
  });
  if (level.wanted !== null) queueMicrotask(() => batch(() => untracked(() => focusWanted(level))));
  hears("onFocusIn", () => {
    level.regained = null;
    menu.spot = { level, item, at: inOrder(level).indexOf(item) };
    if (menu.pointed !== item) closeOthers(level, kept, "focus");
  });
  let isOver = false;
  followMouse(kit, element, () => {
    if (!isOver) arrive();
    isOver = true;
    if (item.isOff()) return;
    menu.pointed = item;
    level.wanted = null;
    if (currentOf(level) !== item) focusElement(element);
  });
  hears("onMouseLeave", () => {
    isOver = false;
    if (menu.pointed !== item) return;
    menu.pointed = null;
    if (currentOf(level) === item) level.box?.focus({ preventScroll: true });
  });
}

function createMenu(kit: MenuKit, props: PageProps, popup: Popup, trigger: () => PageElement): Level {
  const { seam } = kit;
  const { untracked } = seam.reactive;
  if (props.presentation !== "popover" && touch()) lacks("a menu as a sheet");
  const close = (reason: Reason) => {
    popup.change(false, reason);
    if (!untracked(popup.isOpen)) closeOthers(level, null, reason);
  };
  const menu: Shared = {
    looks: props, pointed: null, spot: null, waiting: null, close,
    tab(back) {
      close("focus");
      tabPast(seam.root, trigger(), back);
    },
  };
  const level = createLevel(menu, popup.isOpen);
  seam.reactive.cleanup(() => settleWaiting(menu));
  return level;
}

function showMenu(kit: MenuKit, props: PageProps, popup: Popup, level: Level, trigger: PageElement, placing: () => LayerOptions, takesFocus: () => boolean): void {
  const { untracked, renderEffect } = kit.seam.reactive;
  const cancel = (reason: Reason) => {
    if (!untracked(popup.isOpen)) return;
    popup.emit("onCancel");
    level.menu.close(reason);
  };
  let from = trigger;
  renderEffect(() => {
    if (popup.isOpen()) {
      const active = activeIn(trigger);
      from = active && trigger.contains(active) ? active : trigger;
      return;
    }
    level.wanted = null;
    settleWaiting(level.menu);
  });
  showLevel(kit, level, {
    popup, looks: props, children: props, takesFocus,
    restore: () => from.isConnected ? from : trigger,
    escape: () => cancel("cancel"),
    options: () => ({
      ...placing(), trigger, collisionAlign: "flip",
      onPressOutside: touch() ? undefined : () => cancel("pressOutside"),
      onBackdropPress: touch() ? () => cancel("pressOutside") : undefined,
    }),
  });
}

function menu(kit: MenuKit, props: PageProps): Value {
  const { seam, events } = kit;
  const { cleanup, untracked } = seam.reactive;
  const popup = createPopup(kit, props, MENU);
  const trigger = describe(kit, popup, "menu") ?? popup.host;
  const level = createMenu(kit, props, popup, () => trigger);
  cleanup(events.also(trigger, "onPress", () => {
    if (untracked(popup.isOpen)) level.menu.close("triggerPress");
    else popup.change(true, "triggerPress");
  }));
  cleanup(events.keys(trigger, (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    if (untracked(popup.isOpen)) {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return false;
      level.wanted = event.key === "ArrowUp" ? "last" : 0;
      focusWanted(level);
      return true;
    }
    if (event.key !== "Enter" && event.key !== " " && event.key !== "ArrowDown" && event.key !== "ArrowUp") return false;
    if (event.repeat) return true;
    level.wanted = event.key === "ArrowUp" ? "last" : 0;
    popup.change(true, "triggerPress");
    return true;
  }));
  showMenu(kit, props, popup, level, trigger, () => ({ ...placingOf(props), anchor: trigger }), () => !touch());
  return popup.host;
}

const claimed = new WeakSet<PageEvent>();

const LIFT_CLICK_MS = 100;

function ignoreLift(trigger: PageElement, held: number): void {
  const page = trigger.ownerDocument.body;
  const swallow = (event: PageEvent) => {
    if (event.detail === 0 || event.pointerId >= 0 && event.pointerId !== held) return;
    event.preventDefault();
    event.stopPropagation();
    stop();
  };
  const lifted = ({ pointerId }: PageEvent) => { if (pointerId === held) setTimeout(stop, LIFT_CLICK_MS); };
  const stop = () => {
    page.removeEventListener("click", swallow, { capture: true });
    for (const type of ["pointerup", "pointercancel"]) page.removeEventListener(type, lifted, { capture: true });
    page.removeEventListener("pointerdown", stop, { capture: true });
  };
  page.addEventListener("click", swallow, { capture: true });
  for (const type of ["pointerup", "pointercancel"]) page.addEventListener(type, lifted, { capture: true });
  page.addEventListener("pointerdown", stop, { capture: true });
}

function holds(trigger: PageElement, isOff: () => boolean, held: (event: PageEvent) => void): void {
  const { defaultView: window } = trigger.ownerDocument;
  let hold: { event: PageEvent; timer: ReturnType<typeof setTimeout> } | null = null;
  const drop = () => {
    clearTimeout(hold?.timer);
    hold = null;
  };
  const lifts = ({ pointerId }: PageEvent) => { if (pointerId === hold?.event.pointerId) drop(); };
  trigger.addEventListener("pointerdown", (event) => {
    drop();
    if (event.pointerType === "mouse" || !event.isPrimary || claimed.has(event) || isOff()) return;
    claimed.add(event);
    const { target, pointerId, pointerType } = event;
    hold = {
      event,
      timer: setTimeout(() => {
        hold = null;
        target.dispatchEvent(new window.PointerEvent("pointercancel", { pointerId, pointerType, bubbles: true, composed: true }));
        ignoreLift(trigger, pointerId);
        held(event);
      }, HOLD_MS),
    };
  }, { passive: true });
  trigger.addEventListener("pointermove", ({ pointerId, clientX, clientY }) => {
    if (hold?.event.pointerId === pointerId && Math.hypot(clientX - hold.event.clientX, clientY - hold.event.clientY) > HOLD_SLOP) drop();
  }, { passive: true });
  trigger.addEventListener("pointerup", lifts, { passive: true });
  trigger.addEventListener("pointercancel", lifts, { passive: true });
}

function contextMenu(kit: MenuKit, props: PageProps): Value {
  const { seam, events } = kit;
  const { signal, renderEffect, untracked, batch, cleanup } = seam.reactive;
  const popup = createPopup(kit, props, CONTEXT_MENU);
  const trigger = popup.trigger() ?? popup.host;
  const level = createMenu(kit, props, popup, () => trigger);
  const point = signal<{ x: number; y: number } | null>(null);
  const isOff = () => untracked(() => props.disabled) === true;
  let askedAt = -Infinity;
  let byFinger = false;
  const open = (at: Value, reason: Reason, wanted: Level["wanted"]) => {
    if (isOff()) return;
    const { x, y } = fieldsOf(at);
    askedAt = performance.now();
    byFinger = reason === "longPress";
    level.wanted = wanted;
    batch(() => {
      point.set(isNumber(x) && isNumber(y) ? { x, y } : null);
      popup.change(true, reason);
    });
    if (wanted !== null) focusWanted(level);
  };
  renderEffect(() => {
    if (props.disabled === true) return;
    cleanup(events.also(trigger, "onContextMenu", (payload) => {
      const { pagePosition, pointerType } = fieldsOf(payload);
      if (byFinger && untracked(popup.isOpen)) return;
      open(pagePosition, "contextMenu", pointerType == null ? 0 : null);
    }));
  });
  holds(trigger, isOff, (event) => {
    const { left, top } = seam.root.getBoundingClientRect();
    open({ x: event.clientX - left, y: event.clientY - top }, "longPress", null);
  });
  renderEffect(() => {
    const now = popup.isOpen();
    untracked(() => {
      if (now && performance.now() - askedAt > APP_ANSWERS_MS) {
        level.wanted = 0;
        batch(() => point.set(null));
      }
      if (!now) byFinger = false;
      askedAt = -Infinity;
    });
  });
  const placing = () => ({ ...placingOf(props), placement: "bottom", align: "start", anchor: point() ?? trigger, anchorInset: props.anchorInset });
  showMenu(kit, props, popup, level, trigger, placing, () => !byFinger && !touch());
  return popup.host;
}

function submenu(kit: MenuKit, props: PageProps): Value {
  const { seam, events, prop } = kit;
  const { signal, cleanup, batch, untracked } = seam.reactive;
  const own = createPopup(kit, props, SUBMENU);
  const around = MenuLevel();
  const trigger = own.trigger();
  if (!around || !trigger) return own.host;
  const { menu } = around;
  const away = signal(false);
  const popup: Popup = { ...own, isOpen: seam.reactive.computed(() => around.isOpen() && own.isOpen() && !away()) };
  const level = createLevel(menu, popup.isOpen);
  const isOff = () => untracked(() => props.disabled) === true;
  const act = (run: () => void) => batch(() => untracked(run));
  const opened: Opened = {
    isOpen: own.isOpen,
    request(open, reason) {
      own.change(open, reason);
      if (!open && !untracked(own.isOpen)) closeOthers(level, null, reason);
    },
  };
  const open = (reason: Reason) => {
    if (isOff()) return;
    closeOthers(around, opened, reason);
    opened.request(true, reason);
  };
  around.submenus.add(opened);
  cleanup(() => { around.submenus.delete(opened); });

  const item: Item = {
    element: trigger, isOff, label: () => undefined,
    enter() {
      if (isOff()) return;
      level.wanted = 0;
      open("triggerPress");
      focusWanted(level);
    },
  };
  if (!trigger.$page!.role) prop(trigger, "role", "menuitem");
  describe(kit, popup, "menu");
  join(kit, around, item, opened, () => {
    settleWaiting(menu);
    if (untracked(popup.isOpen) || isOff()) return;
    menu.waiting = { opens: opened, timer: setTimeout(() => act(() => open("hover")), SUBMENU_OPENS_MS) };
  });
  const hears = (name: string, handler: () => void) => cleanup(events.also(trigger, name, handler));
  hears("onPress", () => open("triggerPress"));
  hears("onMouseLeave", () => { if (menu.waiting?.opens === opened) settleWaiting(menu); });
  level.leave = () => {
    opened.request(false, "cancel");
    focusElement(trigger);
  };

  const { scroller } = around;
  const scrolled = () => {
    if (!scroller || !untracked(() => around.isOpen() && own.isOpen())) return;
    const view = scroller.getBoundingClientRect();
    const row = trigger.getBoundingClientRect();
    const gone = row.top + row.height <= view.top || row.top >= view.top + view.height;
    if (gone && untracked(() => props.open) == null) act(() => opened.request(false, "hover"));
    else batch(() => away.set(gone));
  };
  scroller?.addEventListener("scroll", scrolled, { passive: true });
  cleanup(() => scroller?.removeEventListener("scroll", scrolled));
  if (around.regained !== null && untracked(popup.isOpen)) level.wanted = around.regained;
  around.regained = null;
  cleanup(() => {
    if (menu.spot?.level !== level) return;
    if (untracked(around.isOpen) && untracked(own.isOpen)) around.regained = menu.spot.at;
    menu.spot = null;
  });

  const looks: PageProps = {
    get popupClass() { return props.popupClass ?? menu.looks.popupClass; },
    get popupStyle() { return menu.looks.popupStyle; },
    get popupStartingClass() { return menu.looks.popupStartingClass; },
    get popupStartingStyle() { return menu.looks.popupStartingStyle; },
    get popupEndingClass() { return menu.looks.popupEndingClass; },
    get popupEndingStyle() { return menu.looks.popupEndingStyle; },
  };
  const beside = (): PageRect => {
    const row = trigger.getBoundingClientRect();
    if (!around.box || !level.box) return row;
    const { left, width } = around.box.getBoundingClientRect();
    const { paddingTop, paddingBottom, borderTopWidth, borderBottomWidth } = styleOf(level.box);
    const [above, below] = [lengthOf(paddingTop) + lengthOf(borderTopWidth), lengthOf(paddingBottom) + lengthOf(borderBottomWidth)];
    return { left, width, top: row.top - above, height: row.height + above + below };
  };
  const settled = signal(0);
  seam.reactive.renderEffect(() => {
    if (!popup.isOpen() || !around.box) return;
    void transitionsOf(around.box).then(() => batch(() => settled.set(untracked(settled) + 1)));
  });
  showLevel(kit, level, {
    popup, looks, children: props, restore: false, escape: level.leave, takesFocus: () => false,
    options: () => {
      settled();
      return { ...placingOf(props), placement: styleOf(own.host).direction === "rtl" ? "left" : "right", align: "start", anchor: beside, trigger, collisionAlign: "flip" };
    },
  });
  return own.host;
}

function menuItem(kit: MenuKit, props: PageProps): Value {
  const level = MenuLevel();
  const { untracked, batch } = kit.seam.reactive;
  const press = kit.handler(() => {
    if (level && !untracked(level.isOpen)) return;
    kit.emit(made, props, "onSelect", {});
    if (untracked(() => props.closeOnSelect) !== false) level?.menu.close("select");
  });
  const isChecked = () => props.checked === true;
  const made = kit.control(props, ITEM, {
    role: () => props.role ?? (props.checked == null ? "menuitem" : "menuitemcheckbox"),
    accessibilityState: () => ({ ...fieldsOf(props.accessibilityState), checked: props.checked ?? undefined }),
    style: () => isChecked() && props.checkedStyle ? [props.style, props.checkedStyle] : props.style,
    onPress: () => press,
  });
  kit.attributes(made, { "data-destructive": () => props.destructive === true });
  if (untracked(() => props.indicator) != null) {
    const indicator = kit.part(props, "indicator");
    kit.attributes(indicator, { "data-checked": isChecked, "data-off": () => props.disabled === true });
    kit.fill(indicator, props, "indicator");
    made.appendChild(indicator);
  }
  if (level) {
    const act = (run: () => void) => batch(() => untracked(run));
    join(kit, level, {
      element: made,
      isOff: () => untracked(() => props.disabled) === true,
      label: () => untracked(() => isWords(props.accessibilityLabel) ? props.accessibilityLabel : undefined),
    }, null, () => pointerOverItem(level, act));
  }
  kit.fill(made, props);
  return made;
}

function menuSeparator(kit: MenuKit, props: PageProps): Value {
  const made = kit.element("view");
  kit.spread(made, props);
  kit.prop(made, "role", "separator");
  return made;
}

export function defineMenus(kit: MenuKit): void {
  definePageComponent("Menu", (props) => menu(kit, props));
  definePageComponent("ContextMenu", (props) => contextMenu(kit, props));
  definePageComponent("Submenu", (props) => submenu(kit, props));
  definePageComponent("MenuItem", (props) => menuItem(kit, props));
  definePageComponent("MenuSeparator", (props) => menuSeparator(kit, props));
}
