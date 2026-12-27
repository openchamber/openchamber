import { platform } from "nsh";

import { definePageComponent } from "../components";
import type { Handler, PageElement, Value } from "../dom";
import { focusScope } from "../focus";
import { isHandler, isNumber } from "../guards";
import type { Layer, LayerOptions, Overlays } from "../overlay";
import { createPresence, type Presence } from "../presence";
import { attribute, setClass } from "../props";
import type { PieceKit } from "../piece";
import type { PageProps } from "../seam";
import { setStyle } from "../style";

export type PopoverKit = PieceKit & { overlays: Overlays };

export const PLACING = ["placement", "align", "offset", "alignOffset", "margin", "collisionPadding", "collisionBoundary", "collisionSide"] as const;
export const LOOKS = ["popupClass", "popupStyle", "popupStartingClass", "popupStartingStyle", "popupEndingClass", "popupEndingStyle"] as const;
export const EVENTS = ["onOpenChange", "onOpen", "onClose", "onCancel", "onPosition"] as const;
const OPENS = ["open", "defaultOpen", "trigger", "children", ...PLACING, ...LOOKS, ...EVENTS] as const;
const POPOVER = new Set<string>([...OPENS, "anchor", "closeOnEscape", "closeOnPressOutside"]);
const HOVER_CARD = new Set<string>([...OPENS, "openDelay", "closeDelay"]);
const NO_BOX = /^(\s*pointer-events-\S+)*\s*$/;
const LONGEST_WAIT_MS = 2 ** 31 - 1;

export const touch = () => platform.idiom === "phone" || platform.idiom === "pad";

export function without(props: PageProps, names: ReadonlySet<string>): PageProps {
  const kept = () => Object.keys(props).filter((name) => !names.has(name));
  return new Proxy<PageProps>({}, {
    get: (_, name) => names.has(String(name)) ? undefined : props[String(name)],
    has: (_, name) => !names.has(String(name)) && name in props,
    ownKeys: kept,
    getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
  });
}

export type Reason = "triggerPress" | "pressOutside" | "cancel" | "select" | "hover" | "focus" | "longPress" | "contextMenu";

export type Popup = {
  host: PageElement;
  trigger(): PageElement | null;
  isOpen(): boolean;
  change(open: boolean, reason: Reason): void;
  emit(name: (typeof EVENTS)[number], payload?: Value): void;
};

export function createPopup(kit: PopoverKit, props: PageProps, own: ReadonlySet<string>, base = ""): Popup {
  const { seam, element, insert, spread, events } = kit;
  const { reactive } = seam;
  const host = element("view");
  if (base) host.className = host.$page!.base = base;
  spread(host, without(props, own));
  insert(host, () => props.trigger);
  reactive.renderEffect(() => attribute(host, "data-through", !!host.firstElementChild && props.style == null && NO_BOX.test(String(props.class ?? ""))));
  const opened = reactive.signal(props.defaultOpen === true);
  const isOpen = reactive.computed(() => props.open == null ? opened() : props.open === true);
  const emit: Popup["emit"] = (name, payload = {}) => {
    const handler = props[name];
    if (isHandler(handler)) events.run(host, handler, payload);
  };
  return {
    host, isOpen, emit,
    trigger: () => host.firstElementChild,
    change(open, reason) {
      if (reactive.untracked(isOpen) === open) return;
      emit("onOpenChange", { open, reason });
      if (reactive.untracked(() => props.open) == null) reactive.batch(() => opened.set(open));
    },
  };
}

export function showPopup(kit: PopoverKit, props: PageProps, popup: Pick<Popup, "host" | "isOpen" | "emit">, presence: Presence, options: () => LayerOptions, shown: (layer: Layer) => void): void {
  const { insert, overlays, seam } = kit;
  const { reactive } = seam;
  const { host, isOpen, emit } = popup;
  reactive.renderEffect(() => {
    if (!presence.mounted()) return;
    reactive.untracked(() => {
      let there = false;
      const placed = () => {
        presence.entered();
        there = true;
        emit("onOpen");
      };
      const layer = overlays.open({ from: host, options: { ...options(), onPlaced: placed } });
      presence.leaves(layer.box);
      reactive.renderEffect(() => {
        const status = presence.status();
        const state = status === "open" ? undefined : status === "starting" ? "Starting" as const : "Ending" as const;
        setClass(layer.box, [props.popupClass, state && props[`popup${state}Class`]].filter(Boolean).join(" "));
        setStyle(layer.box, [props.popupStyle, state && props[`popup${state}Style`]]);
      });
      insert(layer.box, () => props.children);
      let first = true;
      reactive.renderEffect(() => {
        const next = options();
        if (!first) layer.set(there ? next : { ...next, onPlaced: placed });
        first = false;
      });
      reactive.renderEffect(() => { layer.leave(!isOpen()); });
      shown(layer);
      reactive.cleanup(() => { if (there && !reactive.untracked(presence.mounted)) emit("onClose"); });
    });
  });
}

export const looksOf = (props: PageProps) => ({
  starting: () => Boolean(props.popupStartingClass ?? props.popupStartingStyle),
  ending: () => Boolean(props.popupEndingClass ?? props.popupEndingStyle),
});

export const placingOf = (props: PageProps): LayerOptions => ({
  placement: props.placement,
  align: props.align,
  offset: props.offset,
  alignOffset: props.alignOffset,
  margin: props.margin ?? 0,
  collisionPadding: props.collisionPadding,
  collisionBoundary: props.collisionBoundary,
  collisionSide: props.collisionSide,
});

export function describe(kit: PopoverKit, popup: Popup, role: string): PageElement | null {
  const trigger = popup.trigger();
  if (!trigger) return null;
  attribute(trigger, "aria-haspopup", role);
  kit.seam.reactive.renderEffect(() => attribute(trigger, "aria-expanded", String(popup.isOpen())));
  return trigger;
}

function popover(kit: PopoverKit, props: PageProps): Value {
  const { seam, events } = kit;
  const { reactive } = seam;
  const popup = createPopup(kit, props, POPOVER);
  const { host, isOpen, change, emit } = popup;
  const presence = createPresence(seam, isOpen, looksOf(props));
  const trigger = describe(kit, popup, "dialog");
  if (trigger) reactive.cleanup(events.also(trigger, "onPress", () => change(!reactive.untracked(isOpen), "triggerPress")));
  const cancel = (reason: Reason, allowed: boolean) => {
    if (!reactive.untracked(isOpen)) return;
    emit("onCancel");
    if (allowed) change(false, reason);
  };
  const outside = () => reactive.untracked(() => props.closeOnPressOutside) !== false;
  const position: Handler = (placed) => emit("onPosition", placed);
  const options = (): LayerOptions => ({
    ...placingOf(props),
    anchor: props.anchor ?? trigger ?? host,
    trigger: trigger ?? host,
    onPosition: props.onPosition ? position : undefined,
    onPressOutside: touch() ? undefined : () => cancel("pressOutside", outside()),
    onBackdropPress: touch() && props.closeOnPressOutside !== false ? () => cancel("pressOutside", true) : undefined,
  });
  showPopup(kit, props, popup, presence, options, (layer) => {
    reactive.renderEffect(() => {
      if (!isOpen()) return;
      reactive.untracked(() => focusScope(layer.root, {
        after: trigger ?? undefined,
        restore: () => trigger,
        onEscape: () => cancel("cancel", reactive.untracked(() => props.closeOnEscape) !== false),
      }));
    });
  });
  return host;
}

const delayOf = (value: Value, otherwise: number) => isNumber(value) ? Math.max(0, value) : otherwise;

function hoverCard(kit: PopoverKit, props: PageProps): Value {
  const { seam, events } = kit;
  const { reactive } = seam;
  const popup = createPopup(kit, props, HOVER_CARD);
  const { host, isOpen, change, emit } = popup;
  const presence = createPresence(seam, isOpen, looksOf(props));
  const over = { trigger: false, card: false };
  let pending: ReturnType<typeof setTimeout> | undefined;
  const stop = () => clearTimeout(pending);
  const atOnce = (open: boolean, reason: Reason) => {
    stop();
    change(open, reason);
  };
  const later = (open: boolean) => {
    stop();
    if (reactive.untracked(isOpen) === open) return;
    const wait = reactive.untracked(() => open ? delayOf(props.openDelay, 600) : delayOf(props.closeDelay, 300));
    if (wait > LONGEST_WAIT_MS) return;
    const act = () => { if (open || (!over.trigger && !over.card)) change(open, "hover"); };
    if (wait === 0) act();
    else pending = setTimeout(act, wait);
  };
  const enters = (part: keyof typeof over): Handler => () => {
    over[part] = true;
    if (part === "trigger") later(true);
    else if (reactive.untracked(isOpen)) stop();
  };
  const leaves = (part: keyof typeof over): Handler => () => {
    over[part] = false;
    if (!over.trigger && !over.card) later(false);
  };
  const trigger = touch() ? describe(kit, popup, "dialog") : popup.trigger();
  reactive.cleanup(stop);
  const hears = (name: string, handler: Handler) => { if (trigger) reactive.cleanup(events.also(trigger, name, handler)); };
  if (touch()) hears("onPress", () => atOnce(!reactive.untracked(isOpen), "triggerPress"));
  else {
    hears("onMouseEnter", enters("trigger"));
    hears("onMouseLeave", leaves("trigger"));
  }
  const position: Handler = (placed) => emit("onPosition", placed);
  const options = (): LayerOptions => ({
    ...placingOf(props),
    anchor: trigger ?? host,
    trigger: trigger ?? host,
    onPosition: props.onPosition ? position : undefined,
    onPressOutside: () => atOnce(false, "pressOutside"),
  });
  showPopup(kit, props, popup, presence, options, (layer) => {
    if (!touch()) {
      events.listen(layer.box, "onMouseEnter", enters("card"));
      events.listen(layer.box, "onMouseLeave", leaves("card"));
    }
    reactive.cleanup(() => { over.card = false; });
    reactive.renderEffect(() => {
      if (isOpen()) reactive.untracked(() => focusScope(layer.root, { restore: false, onEscape: () => atOnce(false, "cancel") }));
    });
  });
  return host;
}

const HEARD = new Set(["onPressOutside", "onPosition"]);
const PLACED = new Set<string>([...PLACING, "anchor", ...HEARD]);

export function createOverlayElement(kit: PopoverKit): PageElement {
  const { seam, overlays, prop } = kit;
  const { reactive } = seam;
  const place = seam.root.ownerDocument.createComment("");
  let options: LayerOptions = {};
  let cancels: Handler | null = null;
  let endScope: (() => void) | null = null;
  const layer = overlays.open({ from: place, options });
  const facts = layer.box.$page!;
  facts.handlers = new Map(facts.handlers);
  facts.heard ??= new Set();
  place.$page = {
    tag: "overlay", owner: facts.owner, handlers: facts.handlers, heard: facts.heard, content: layer.box,
    set(name, value) {
      if (PLACED.has(name)) {
        options = { ...options, [name]: HEARD.has(name) && !isHandler(value) ? undefined : value };
        layer.set(options);
      } else if (name === "layer") layer.raise(value === "top");
      else if (name === "onCancel") {
        cancels = isHandler(value) ? value : null;
        if (cancels && !endScope) endScope = focusScope(layer.root, { restore: false, onEscape: () => { if (cancels) kit.events.run(layer.box, cancels, {}); } });
        else if (!cancels) {
          endScope?.();
          endScope = null;
        }
      } else prop(layer.box, name, value);
    },
  };
  reactive.cleanup(() => endScope?.());
  return place;
}

export function definePopovers(kit: PopoverKit): void {
  definePageComponent("Popover", (props) => popover(kit, props));
  definePageComponent("HoverCard", (props) => hoverCard(kit, props));
}
