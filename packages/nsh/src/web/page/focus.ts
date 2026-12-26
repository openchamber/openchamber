import type { PageElement, PageEvent } from "./dom";
import type { Handlers } from "./handlers";
import { FIELD, isField, isInside, KEEPS_KEYS, partAround, pathOf, whenConnected } from "./walk";

export { adopt } from "./walk";

export type FocusScopeOptions = {
  trap?: boolean;
  after?: PageElement;
  initial?: () => PageElement | null | undefined;
  restore?: boolean | (() => PageElement | null | undefined);
  onEscape?: () => void;
};

type Scope = { element: PageElement; options: FocusScopeOptions; modals: readonly PageElement[] };

const STOPS = "[tabindex], input, textarea, select, button, a[href], iframe, [contenteditable]";
const PRECEDING = 2;
const MODIFIERS = new Set(["Shift", "Control", "Alt", "Meta", "AltGraph", "CapsLock"]);

export type PageFocus = {
  focusScope(element: PageElement, options: FocusScopeOptions): () => void;
  focusElement(element: PageElement): void;
  stopsIn(container: PageElement): PageElement[];
  updateStop(element: PageElement): void;
  updateInside(element: PageElement, off: boolean): void;
  tab(back: boolean, focus: PageElement | null): boolean;
  escape(event: PageEvent, binding: number, captor: PageElement | undefined): boolean;
  press(target: PageElement): boolean;
  partLeft(part: PageElement): void;
};

let installed: PageFocus | undefined;

export function createFocus(page: Handlers): PageFocus {
  const { seam, root } = page;
  const document = root.ownerDocument;
  const scopes: Scope[] = [];
  let within: PageElement[] = [];
  let holder: PageElement | null = null;
  let focused: PageElement | null = null;
  let calling: PageElement | null = null;
  let forget = () => {};
  let pressing = false;
  let byPointer = false;
  let again = false;
  let afterPress: (() => void)[] = [];

  document.addEventListener("keydown", ({ key }) => {
    if (!byPointer || MODIFIERS.has(key)) return;
    byPointer = false;
    const { activeElement } = document;
    if (!activeElement?.$page || activeElement.matches(":focus-visible")) return;
    again = true;
    activeElement.blur();
    activeElement.focus({ focusVisible: true, preventScroll: true });
    again = false;
    if (focused !== activeElement) enter(activeElement);
  }, { capture: true, passive: true });
  root.addEventListener("pointerdown", () => {
    byPointer = true;
    if (pressing) return;
    pressing = true;
    setTimeout(() => {
      pressing = false;
      const due = afterPress;
      afterPress = [];
      for (const act of due) act();
    });
  }, { capture: true, passive: true });

  const moveWithin = (target: PageElement | null) => {
    const next = pathOf(target, root);
    const [left, entered] = [within.filter((element) => !next.includes(element)), next.filter((element) => !within.includes(element))];
    const [was, now] = [holder, target?.$page ? target : null];
    holder = now;
    within = next;
    if (now) page.input.focused(now, true);
    page.batch(() => {
      for (const element of left) if (page.hears(element, "onFocusOut")) page.call(element, "onFocusOut", {});
      for (const element of entered) if (page.hears(element, "onFocusIn")) page.call(element, "onFocusIn", {});
    });
    if (was && !now) page.input.focused(was, false);
  };
  const enter = (target: PageElement) => {
    focused = target;
    moveWithin(target);
    if (!target.classList.contains(FIELD) && page.hears(target, "onFocus")) page.call(target, "onFocus", {});
  };
  const leave = (next: PageElement | null) => {
    const old = focused;
    focused = null;
    if (old && !old.classList.contains(FIELD) && page.hears(old, "onBlur")) page.call(old, "onBlur", {});
    if (!pathOf(next, root).length) moveWithin(null);
  };
  root.addEventListener("focusin", ({ target }) => {
    if (again || target === focused) return;
    const shown = partAround(target) ? target.matches(KEEPS_KEYS) || target._keyFocus === true : isField(target) || target === calling || target.matches(":focus-visible");
    if (shown && target.$page) enter(target);
    else moveWithin(shown ? target : null);
  });
  root.addEventListener("focusout", ({ target, relatedTarget }) => {
    if (again) return;
    if (target === focused) leave(relatedTarget);
    else if (partAround(target) && !pathOf(relatedTarget, root).length) moveWithin(null);
  });

  const partLeft = (part: PageElement) => {
    if (within.includes(part)) queueMicrotask(() => { if (within.includes(part) && !part.isConnected) moveWithin(null); });
  };

  const usable = (element: PageElement) => element.tabIndex >= 0 && !element.disabled && !element.closest("[inert]")
    && element.getClientRects().length > 0 && element.checkVisibility?.({ visibilityProperty: true }) !== false;
  const stopsIn = (container: PageElement): PageElement[] => [...container.querySelectorAll(STOPS)].filter(usable);

  const give = (element: PageElement) => {
    if (!isField(element) && element.tabIndex < 0 && !element.hasAttribute("tabindex")) return;
    if (document.activeElement === element) {
      if (focused !== element) enter(element);
      return;
    }
    calling = element;
    try {
      element.focus({ focusVisible: !byPointer, preventScroll: true });
    } finally {
      calling = null;
    }
  };
  const focusElement = (element: PageElement) => {
    forget();
    forget = whenConnected(element, () => give(element));
  };

  const press = (target: PageElement): boolean => {
    for (let inner = target; partAround(inner); inner = inner.parentNode!) if (isField(inner) || inner.hasAttribute("tabindex")) return false;
    const path = pathOf(target, root);
    if (path.some((element) => isField(element) || (element.$page!.focusable === false && !page.hears(element, "onContextMenu")))) return true;
    const stop = path.find((element) => element.tabIndex >= 0 || element.hasAttribute("tabindex"));
    if (stop) give(stop);
    return stop !== undefined;
  };

  const disabledAround = (element: PageElement) => pathOf(element.parentNode, root).some((around) => around.$page!.disabled);
  let checked: Set<PageElement> | null = null;
  const place = (element: PageElement) => {
    const facts = element.$page!;
    if (isField(element)) {
      if (facts.focusable === false || facts.hidden || disabledAround(element)) element.tabIndex = -1;
      else if (element.tabIndex < 0) element.removeAttribute("tabindex");
      return;
    }
    const stop = (facts.focusable ?? page.hears(element, "onPress")) && !facts.disabled && !facts.hidden && !disabledAround(element);
    if (stop) {
      if (!element.hasAttribute("tabindex")) element.tabIndex = 0;
    } else if (element.hasAttribute("tabindex")) {
      element.removeAttribute("tabindex");
      if (document.activeElement === element) element.blur();
    }
  };
  let containersOff = 0;
  const updateStop = (element: PageElement) => {
    place(element);
    if (!containersOff || element.isConnected) return;
    if (!checked) {
      checked = new Set();
      queueMicrotask(() => {
        const late = checked!;
        checked = null;
        for (const each of late) place(each);
      });
    }
    checked.add(element);
  };
  const placeInside = (element: PageElement) => {
    for (const inner of element.querySelectorAll("*")) {
      if (inner.$page && (inner.$page.focusable !== undefined || isField(inner) || page.hears(inner, "onPress"))) place(inner);
    }
  };
  const updateInside = (element: PageElement, off: boolean) => {
    containersOff = Math.max(0, containersOff + (off ? 1 : -1));
    placeInside(element);
    if (off) queueMicrotask(() => placeInside(element));
  };

  const covered = (scope: Scope) => {
    const top = page.input.modals().at(-1);
    return !!top && !scope.modals.includes(top) && !top.contains(scope.element);
  };
  const live = (scope: Scope) => scope.element.isConnected && !covered(scope);

  const inertAround = (element: PageElement): (() => void) => {
    const changed: PageElement[] = [];
    for (let node = element; node !== root && node.parentNode; node = node.parentNode) {
      for (const other of node.parentNode.children) {
        if (other === node || other.inert || other.getAttribute("aria-live")) continue;
        other.inert = true;
        changed.push(other);
      }
    }
    return () => { for (const other of changed) other.inert = false; };
  };

  const focusScope = (element: PageElement, options: FocusScopeOptions): (() => void) => {
    const from = document.activeElement;
    const scope: Scope = { element, options, modals: page.input.modals() };
    scopes.push(scope);
    let freed: (() => void) | undefined;
    let ended = false;
    queueMicrotask(() => {
      if (ended) return;
      if (options.trap) freed = inertAround(element);
      if (isInside(element, document.activeElement)) return;
      const first = options.initial ? options.initial() : options.trap ? stopsIn(element)[0] ?? element : null;
      if (!first) return;
      if (first === element && element.tabIndex < 0) element.tabIndex = -1;
      if (first === element) element.focus({ preventScroll: true });
      else focusElement(first);
    });
    const end = () => {
      if (ended) return;
      ended = true;
      scopes.splice(scopes.indexOf(scope), 1);
      const wasInside = isInside(element, document.activeElement);
      freed?.();
      if (options.restore === false) return;
      const back = () => {
        const active = document.activeElement;
        const nowhere = !active || active === document.body || !active.isConnected || isInside(element, active);
        if (!nowhere || (!wasInside && active && active !== document.body)) return;
        const { restore = true } = options;
        const to = restore === true ? from : restore ? restore() : null;
        if (!to?.isConnected || to === document.body) return;
        if (to.$page) focusElement(to);
        else to.focus({ focusVisible: !byPointer, preventScroll: true });
      };
      if (pressing) afterPress.push(back);
      else queueMicrotask(back);
    };
    if (seam.reactive.getOwner()) seam.reactive.cleanup(end);
    return end;
  };

  const orderIn = (container: PageElement): PageElement[] => {
    const order = stopsIn(container);
    for (const { element, options } of scopes) {
      const trigger = options.after;
      if (!trigger?.isConnected || !element.isConnected) continue;
      const mine = stopsIn(element);
      const rest = order.filter((stop) => !element.contains(stop));
      const reached = rest.filter((stop) => stop === trigger || trigger.contains(stop) || (trigger.compareDocumentPosition(stop) & PRECEDING) !== 0 || scopes.some((other) => other.options.after === trigger && other.element !== element && other.element.contains(stop)));
      const at = reached.length ? rest.indexOf(reached.at(-1)!) + 1 : 0;
      if (!container.contains(trigger) && !rest.some((stop) => stop === trigger) && !scopes.some((other) => other.element.contains(trigger))) continue;
      order.splice(0, order.length, ...rest.slice(0, at), ...mine, ...rest.slice(at));
    }
    return order;
  };
  const tab = (back: boolean, focus: PageElement | null): boolean => {
    const trap = scopes.findLast((scope) => scope.options.trap && live(scope));
    if (!trap && !scopes.some((scope) => scope.options.after && live(scope))) return false;
    const modal = trap?.element ?? page.input.modals().at(-1);
    const order = orderIn(modal ?? root);
    const at = focus ? order.indexOf(focus) : -1;
    if (at < 0 && !trap) return false;
    const next = at < 0 ? order.at(back ? -1 : 0) : order[at + (back ? -1 : 1)] ?? (modal ? order.at(back ? -1 : 0) : undefined);
    if (!next) return !!trap;
    next.focus({ focusVisible: true });
    if (next.tagName === "INPUT") next.select?.();
    return true;
  };
  const escape = (event: PageEvent, binding: number, captor: PageElement | undefined): boolean => {
    if (event.key !== "Escape" || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false;
    const top = scopes.findLast((scope) => scope.options.onEscape && scope.element.isConnected);
    if (!top || covered(top)) return false;
    if (captor && isInside(top.element, captor)) return false;
    if (binding >= 0 && !page.input.isBinding(binding)) return false;
    if (!event.repeat) page.batch(() => top.options.onEscape!());
    return true;
  };

  installed = { focusScope, focusElement, stopsIn, updateStop, updateInside, tab, escape, press, partLeft };
  return installed;
}

export const focusScope = (element: PageElement, options: FocusScopeOptions): (() => void) => installed!.focusScope(element, options);
export const focusElement = (element: PageElement): void => installed!.focusElement(element);
export const partLeft = (part: PageElement): void => installed!.partLeft(part);
export const updateStop = (element: PageElement): void => installed!.updateStop(element);
export const stopsIn = (element: PageElement): PageElement[] => installed!.stopsIn(element);
export const tabFrom = (element: PageElement, back: boolean): boolean => installed!.tab(back, element);
