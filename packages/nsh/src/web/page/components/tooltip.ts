import { inputModality } from "nsh";

import { definePageComponent } from "../components";
import type { PageElement, PageEvent, Value } from "../dom";
import { isHandler, isNothing, isNumber, isReader, isRecord, isTextNode, isWords, owns } from "../guards";
import { lacks } from "../lacks";
import { defineHintHold } from "../open-hint";
import type { LayerOptions, Overlays } from "../overlay";
import type { PieceKit } from "../piece";
import { createPresence } from "../presence";
import { attribute, defineLazyProps, defineProps } from "../props";
import { elementOf } from "../view-ref";
import type { PageProps } from "../seam";
import { defineUncopiedProps } from "../template";
import { domPathOf, isField } from "../walk";
import { showPopup, without } from "./popover";

const DELAY_MS = 500;
const GRACE_MS = 300;
const SCROLL_ENTRY_MS = 300;
const LONGEST_WAIT_MS = 2 ** 31 - 1;
const GAP = 4;
const LAYER = "pg-hint";
const LOOKS = ["startingClass", "startingStyle", "endingClass", "endingStyle"] as const;
const OWN = new Set<string>(["open", "defaultOpen", "placement", "align", "offset", "margin", "delay", "disabled", "class", "style", ...LOOKS, "children", "onOpenChange", "onOpen", "onClose"]);

type Why = "pointer" | "instant" | "focus" | "press";

type Hint = { delay(): number; shown(): boolean; ask(open: boolean, why: Why): void };

export type Trigger = {
  readonly element: PageElement;
  give(source: Value): void;
  live(on: boolean): void;
  hint: Hint | null;
  hovered: boolean;
  focused: boolean;
  unmoved: boolean;
  pressed: boolean;
  timer: ReturnType<typeof setTimeout> | undefined;
};

export type HintKit = PieceKit & { overlays(): Overlays };

const hints = new WeakMap<WeakKey, Hint>();
let making: { element: PageElement; gone(): void } | null = null;
let ids = 0;

const delayOf = (value: Value) => isNumber(value) ? Math.max(0, value || 0) : DELAY_MS;

function describe(trigger: PageElement, box: PageElement): () => void {
  if (box.textContent === trigger.getAttribute("aria-label")) return () => {};
  const others = () => (trigger.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => id && id !== box.id);
  if (others().some((id) => box.querySelector(`[id="${id}"]`))) return () => {};
  attribute(trigger, "aria-describedby", [...others(), box.id].join(" "));
  return () => attribute(trigger, "aria-describedby", others().join(" ") || null);
}

function createHint(kit: HintKit, trigger: PageElement, props: PageProps, gone: () => void): Hint {
  const { reactive } = kit.seam;
  const opened = reactive.signal(props.defaultOpen === true);
  const wanted = () => props.open == null ? opened() : props.open === true;
  const isOpen = () => wanted() && props.disabled !== true;
  const emit = (name: string, payload: Value = {}) => {
    const handler = reactive.untracked(() => props[name]);
    if (isHandler(handler)) kit.run(trigger, handler, payload);
  };
  let atOnce = false;
  const moves = (...names: (typeof LOOKS)[number][]) => {
    const skips = atOnce;
    atOnce = false;
    return !skips && names.some((name) => props[name]);
  };
  const presence = createPresence(kit.seam, isOpen, {
    starting: () => moves("startingClass", "startingStyle"),
    ending: () => moves("endingClass", "endingStyle"),
  });
  const looks: PageProps = {
    get popupClass() { return props.class; },
    get popupStyle() { return props.style; },
    get popupStartingClass() { return props.startingClass; },
    get popupStartingStyle() { return props.startingStyle; },
    get popupEndingClass() { return props.endingClass; },
    get popupEndingStyle() { return props.endingStyle; },
    get children() { return props.children; },
  };
  const options = (): LayerOptions => ({
    anchor: trigger, trigger,
    placement: props.placement ?? "top", align: props.align,
    offset: props.offset ?? GAP, margin: props.margin ?? GAP,
  });
  const popupKit = { ...kit, overlays: { open: (request: Parameters<Overlays["open"]>[0]) => kit.overlays().open(request) } };
  showPopup(popupKit, looks, { host: trigger, isOpen, emit }, presence, options, ({ root, box }) => {
    root.classList.add(LAYER);
    kit.spread(box, without(props, OWN));
    attribute(box, "role", "tooltip");
    if (!box.id) box.id = `pg-hint-${++ids}`;
    reactive.cleanup(describe(trigger, box));
    reactive.cleanup(gone);
  });
  const delay = () => reactive.untracked(() => delayOf(props.delay));
  return {
    delay,
    shown: () => reactive.untracked(presence.mounted),
    ask(open, why) {
      if (open && (delay() > LONGEST_WAIT_MS || reactive.untracked(() => props.disabled) === true)) return;
      if (reactive.untracked(wanted) === open) return;
      atOnce = open ? why !== "pointer" : why === "press";
      emit("onOpenChange", { open, reason: why === "focus" ? "focus" : "hover" });
      if (reactive.untracked(() => props.open) == null) opened.set(open);
    },
  };
}

function hintOf(kit: HintKit, element: PageElement, source: Value, gone: () => void): Hint | null {
  const outer = making;
  making = { element, gone };
  try {
    let value = source;
    while (isReader(value)) value = value();
    if (isNothing(value) || isWords(value)) return null;
    const made = isRecord(value) ? hints.get(value) : undefined;
    if (made) return made;
    if (owns(value) || isTextNode(value)) {
      const props: PageProps = { children: value };
      return kit.seam.reactive.untracked(() => createHint(kit, element, props, gone));
    }
    lacks("a tooltip that is not made of page elements");
    return null;
  } finally {
    making = outer;
  }
}

export function createHints(kit: HintKit) {
  const { reactive, root } = kit.seam;
  const document = root.ownerDocument;
  let over: Trigger[] = [];
  let touched: Trigger[] = [];
  let focus: Trigger | null = null;
  let graceUntil = 0;
  let scrolled: { target: PageElement; at: number } | null = null;

  const act = (run: () => void) => reactive.batch(() => reactive.untracked(run));
  const armed = new Set<Trigger>();
  const held = new Map<Trigger, number>();
  let sweeping: ReturnType<typeof setTimeout> | undefined;
  const sweepSoon = () => {
    if (armed.size) sweeping ??= setTimeout(sweep, GRACE_MS);
  };
  const sweep = () => {
    sweeping = undefined;
    for (const trigger of armed) {
      if (over.includes(trigger) || focus === trigger || touched.includes(trigger) || held.has(trigger) || trigger.hint?.shown()) continue;
      armed.delete(trigger);
      act(() => trigger.live(false));
    }
  };
  const showing = ({ hint, hovered }: Trigger) => hovered && hint !== null && hint.shown();

  const show = (trigger: Trigger, why: Why) => {
    clearTimeout(trigger.timer);
    trigger.timer = undefined;
    trigger.unmoved = false;
    const was = trigger.hovered || trigger.focused;
    if (why === "focus") trigger.focused = true;
    else trigger.hovered = true;
    if (!was) trigger.hint?.ask(true, why);
  };
  const hide = (trigger: Trigger, why: Why) => {
    clearTimeout(trigger.timer);
    trigger.timer = undefined;
    trigger.unmoved = false;
    const was = trigger.hovered || trigger.focused;
    if (why !== "focus") trigger.hovered = false;
    if (why !== "pointer") trigger.focused = false;
    if (was && !trigger.hovered && !trigger.focused) trigger.hint?.ask(false, why);
  };

  const enter = (trigger: Trigger, moved: boolean) => {
    const { hint } = trigger;
    if (!hint || trigger.hovered || trigger.timer !== undefined) return;
    const delay = hint.delay();
    if (delay > LONGEST_WAIT_MS) return;
    if (delay === 0) show(trigger, "pointer");
    else if (performance.now() < graceUntil || over.some((other) => other !== trigger && showing(other))) show(trigger, "instant");
    else if (!moved) trigger.unmoved = true;
    else {
      trigger.unmoved = false;
      trigger.timer = setTimeout(() => act(() => show(trigger, "pointer")), delay);
    }
  };
  const leave = (trigger: Trigger) => {
    if (showing(trigger)) graceUntil = performance.now() + GRACE_MS;
    hide(trigger, "pointer");
  };

  const triggerOf = (element: PageElement): Trigger => {
    const facts = element.$page!;
    if (facts.hint) {
      if (!armed.has(facts.hint)) {
        armed.add(facts.hint);
        facts.hint.live(true);
      }
      return facts.hint;
    }
    const source = reactive.signal({ value: facts.tooltip });
    const live = reactive.signal(true);
    const trigger: Trigger = {
      element, hint: null, hovered: false, focused: false, unmoved: false, pressed: false, timer: undefined,
      live: (on) => live.set(on),
      give: (value) => source.set({ value }),
    };
    facts.hint = trigger;
    armed.add(trigger);
    reactive.runWithOwner(facts.owner, () => reactive.untracked(() => {
      reactive.renderEffect(() => {
        const next = live() ? hintOf(kit, element, source().value, sweepSoon) : null;
        reactive.untracked(() => {
          if (next && !trigger.hint && over.includes(trigger) && !trigger.pressed) trigger.unmoved = true;
          trigger.hint = next;
          if (trigger.hovered || trigger.focused) next?.ask(true, "instant");
        });
      });
      reactive.cleanup(() => {
        clearTimeout(trigger.timer);
        over = over.filter((other) => other !== trigger);
        touched = touched.filter((other) => other !== trigger);
        if (focus === trigger) focus = null;
        armed.delete(trigger);
        facts.hint = undefined;
      });
    }));
    return trigger;
  };
  const triggersOn = (target: PageElement | null) => domPathOf(target, root).filter(({ $page }) => $page!.tooltip !== undefined).map(triggerOf);

  const go = (next: Trigger[]) => {
    if (!over.length && !next.length) return;
    const left = over.filter((trigger) => !next.includes(trigger));
    const entered = next.filter((trigger) => !over.includes(trigger));
    over = next;
    act(() => {
      for (const trigger of left) {
        leave(trigger);
        trigger.pressed = false;
      }
      for (const trigger of entered) enter(trigger, scrolledUnder(trigger));
    });
    sweepSoon();
  };
  const scrolledUnder = ({ element }: Trigger) => scrolled !== null && performance.now() - scrolled.at < SCROLL_ENTRY_MS && scrolled.target.contains(element);

  const settleFocus = () => {
    const active = document.activeElement;
    const next = active && root.contains(active) ? triggersOn(active).find(({ hint }) => hint) ?? null : null;
    const old = focus;
    focus = next;
    act(() => {
      if (old && (old !== next || !document.hasFocus())) hide(old, "focus");
      if (next && old !== next && inputModality() === "keyboard") show(next, "focus");
    });
    sweepSoon();
  };
  let settling = false;
  const focusMoved = () => {
    if (settling) return;
    settling = true;
    queueMicrotask(() => {
      settling = false;
      settleFocus();
    });
  };

  defineHintHold((view) => {
    const element = elementOf(view);
    if (!element?.$page || element.$page.tooltip === undefined) return undefined;
    const trigger = triggerOf(element);
    held.set(trigger, (held.get(trigger) ?? 0) + 1);
    return () => {
      const left = (held.get(trigger) ?? 1) - 1;
      if (left > 0) held.set(trigger, left);
      else held.delete(trigger);
      sweepSoon();
    };
  });

  root.addEventListener("pointerover", (event) => { if (event.pointerType === "mouse") go(triggersOn(event.target)); }, { passive: true });
  root.addEventListener("pointerout", (event) => { if (event.pointerType === "mouse" && !root.contains(event.relatedTarget)) go([]); }, { passive: true });
  root.addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" && over.some(({ unmoved }) => unmoved)) act(() => { for (const trigger of over) if (trigger.unmoved) enter(trigger, true); });
  }, { passive: true });
  root.addEventListener("scroll", ({ target }) => { scrolled = { target, at: performance.now() }; }, { capture: true, passive: true });
  root.addEventListener("focusin", focusMoved, { passive: true });
  root.addEventListener("focusout", focusMoved, { passive: true });
  const press = ({ target }: PageEvent) => {
    if (target.closest(`.${LAYER}`)) return;
    graceUntil = 0;
    act(() => {
      for (const trigger of over) {
        hide(trigger, "press");
        trigger.pressed = true;
      }
      if (focus?.element.contains(target)) hide(focus, "press");
    });
  };
  root.addEventListener("pointerdown", (event) => {
    if (event.pointerType !== "mouse") touched = triggersOn(event.target);
    press(event);
  }, { capture: true, passive: true });
  const lifted = () => {
    if (!touched.length) return;
    touched = [];
    sweepSoon();
  };
  root.addEventListener("pointerup", lifted, { capture: true, passive: true });
  root.addEventListener("pointercancel", lifted, { capture: true, passive: true });
  root.addEventListener("keydown", (event) => {
    if (focus?.focused && (event.key === "Enter" || event.key === " ") && !isField(event.target)) press(event);
  }, { capture: true, passive: true });
}

export function defineTooltip(kit: HintKit): void {
  definePageComponent("Tooltip", (props) => {
    if (!making) {
      lacks("a Tooltip that is no element's tooltip");
      return null;
    }
    const place = kit.seam.root.ownerDocument.createComment("");
    hints.set(place, createHint(kit, making.element, props, making.gone));
    return place;
  });
  defineLazyProps("tooltip");
  defineUncopiedProps("tooltip");
  defineProps({
    tooltip(element, value) {
      const facts = element.$page!;
      facts.tooltip = value ?? undefined;
      facts.hint?.give(value);
    },
  });
  createHints(kit);
}
