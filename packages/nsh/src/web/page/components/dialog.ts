import { reduceMotion } from "nsh";

import { definePageComponent } from "../components";
import type { EngineNode, PageElement, PageStyle, Value } from "../dom";
import { focusElement, stopsIn } from "../focus";
import { fieldsOf, isHandler } from "../guards";
import { lacks } from "../lacks";
import { PageHost, pageRoots } from "../page-host";
import type { PieceKit } from "../piece";
import type { PageProps } from "../seam";

const OWN = new Set(["children", "class", "style", "backdropClass", "backdropStyle", "backdropTestID", "open", "animation", "autoFocus", "role", "onOpen", "onClose", "onCancel", "onOpenChange"]);
const ALLOWED_BY = { backdropPress: "closeOnBackdropPress", swipe: "closeOnSwipe", cancel: "closeOnEscape" } as const;
const TOLD = ["onOpen", "onClose", "onCancel", "onOpenChange"] as const;
const FADE_MS = 150;
const SLIDE_MS = 350;
const LATE_FRAME_MS = 100;
const TRANSFORMS = ["translate", "scale", "rotate", "transform"] as const;

type Reason = keyof typeof ALLOWED_BY;
type Motion = "fade" | "rise" | "slide" | "none";
type Look = Pick<PageStyle, (typeof TRANSFORMS)[number] | "opacity">;

const reasonOf = (event: Value): Reason => {
  const { reason } = fieldsOf(event);
  return reason === "backdropPress" || reason === "swipe" ? reason : "cancel";
};

function lookOf({ translate, scale, rotate, transform, opacity }: PageStyle): Look {
  return { translate, scale, rotate, transform, opacity };
}
const longest = (durations: string): number => Math.max(...durations.split(",").map((one) => (Number.parseFloat(one) || 0) * (one.trim().endsWith("ms") ? 1 : 1000)));

function createWayOut(root: PageElement, popup: PageElement) {
  const window = root.ownerDocument.defaultView;
  const first = new Map<PageElement, Look>();
  const boxesOf = () => [...root.children].flatMap((part) => [...part.children]);
  const put = (part: PageElement, name: string, value: string) => { part.style[name] = value; };
  return {
    came() {
      for (const part of first.keys()) for (const name of [...TRANSFORMS, "opacity"]) put(part, name, String(part.$page!.style?.[name] ?? ""));
      first.clear();
      for (const part of [...root.children, ...boxesOf()]) {
        const style = window.getComputedStyle(part);
        if (part.$page && longest(style.transitionDuration) > 0) first.set(part, lookOf(style));
      }
    },
    goes(withParts: boolean): number {
      let ms = 0;
      for (const [part, look] of first) {
        if (!part.isConnected || (!withParts && (part === popup || part.parentNode === root))) continue;
        const style = window.getComputedStyle(part);
        const now = lookOf(style);
        const names = [...TRANSFORMS, ...withParts ? ["opacity" as const] : []].filter((name) => look[name] !== now[name]);
        if (names.length) ms = Math.max(ms, longest(style.transitionDuration));
        for (const name of names) put(part, name, look[name]);
      }
      return ms;
    },
  };
}

function dialog(kit: PieceKit, props: PageProps, host: EngineNode): null {
  const { seam, element, prop, insert } = kit;
  const { reactive, engine } = seam;
  const { renderEffect, untracked } = reactive;
  const owner = reactive.getOwner();
  const tell = (name: (typeof TOLD)[number], payload: Value = {}) => {
    const handler = untracked(() => props[name]);
    if (isHandler(handler)) reactive.batch(() => reactive.runWithOwner(owner, () => untracked(() => reactive.protect(() => handler(payload)))));
  };

  const closings = reactive.signal(0);
  let closedByUser = false;
  const close = (reason: Reason) => {
    tell("onCancel");
    if (untracked(() => props[ALLOWED_BY[reason]]) === false || closedByUser) return;
    reactive.batch(() => {
      tell("onOpenChange", { open: false, reason });
      closedByUser = true;
      closings.set(untracked(closings) + 1);
    });
  };
  const isOpen = reactive.computed(() => {
    closings();
    if (props.open === false) closedByUser = false;
    return props.open !== false && !closedByUser;
  });

  const hasBackdrop = reactive.computed(() => props.backdropClass != null || props.backdropStyle != null);
  const motion = (): Motion => {
    const { animation = "slide" } = props;
    if (animation === "none") return "none";
    if (animation === "fade" || reduceMotion()) return "fade";
    return hasBackdrop() && fieldsOf(props.style).translate == null ? "rise" : "slide";
  };

  const backdrop = (): PageElement => {
    const made = element("view");
    renderEffect(() => prop(made, "class", `absolute inset-0 ${props.backdropClass ?? ""}`));
    renderEffect(() => prop(made, "style", props.backdropStyle));
    renderEffect(() => prop(made, "testID", props.backdropTestID));
    prop(made, "onPress", () => close("backdropPress"));
    prop(made, "focusable", false);
    prop(made, "accessibilityElementsHidden", true);
    return made;
  };

  const show = () => {
    const node = engine.element("modal");
    engine.prop(node, "animation", "none");
    engine.prop(node, "autoFocus", false);
    renderEffect(() => engine.prop(node, "role", props.role ?? "dialog"));
    for (const name of Object.keys(props)) if (!OWN.has(name)) renderEffect(() => engine.prop(node, name, props[name]));

    const root = kit.root();
    pageRoots.set(node, root);
    let moves: Motion = untracked(motion);
    root.classList.add("pg-d");
    root.classList.add(`pg-d-${moves}`);

    const popup = kit.make("view", "div", "pg-d-p");
    renderEffect(() => prop(popup, "class", props.class));
    renderEffect(() => prop(popup, "style", props.style));
    insert(root, () => hasBackdrop() ? untracked(backdrop) : null);
    insert(root, popup);
    seam.insideModal(node, () => PageHost.Provider({
      value: node,
      get children() {
        insert(popup, () => props.children);
        return null;
      },
    }));

    const wayOut = createWayOut(root, popup);
    let opening: ReturnType<typeof setTimeout> | undefined;
    let presented = false;
    let left = false;
    let moving = false;
    let closed = false;
    let drop = () => {};
    const opened = () => {
      if (opening === undefined) return;
      clearTimeout(opening);
      opening = undefined;
      tell("onOpen");
    };
    const focusFirst = () => {
      if (untracked(() => props.autoFocus) === false || closed || root.contains(root.ownerDocument.activeElement)) return;
      const [stop] = stopsIn(root);
      if (stop) focusElement(stop);
    };
    const release = seam.modal(node, {
      ask: (event) => close(reasonOf(event)),
      present() {
        presented = true;
        left = false;
        root.classList.remove("pg-d-out");
        wayOut.came();
        opening = setTimeout(opened, moves === "none" ? 0 : moves === "fade" ? FADE_MS : SLIDE_MS);
        requestAnimationFrame(focusFirst);
      },
      leave() {
        left = moving = true;
        const next = untracked(motion);
        root.classList.remove(`pg-d-${moves}`);
        root.classList.add(`pg-d-${next}`);
        root.classList.add("pg-d-out");
        moves = next;
        const own = next === "none" ? 0 : next === "slide" ? SLIDE_MS : FADE_MS;
        const parts = reduceMotion() ? 0 : wayOut.goes(next === "none");
        const ms = Math.max(own, parts);
        const all = ms && ms + LATE_FRAME_MS;
        queueMicrotask(opened);
        setTimeout(() => {
          moving = false;
          if (left) tell("onClose");
          if (closed) drop();
        }, all);
        return all;
      },
    });
    reactive.runWithOwner(null, () => reactive.root((dispose) => {
      drop = () => {
        release();
        dispose();
      };
      seam.hold(node, root);
    }));
    engine.append(host, node);
    queueMicrotask(seam.settle);
    reactive.cleanup(() => {
      closed = true;
      if (!presented || (left && !moving)) drop();
      if (engine.isNode(node)) engine.remove(host, node);
      queueMicrotask(seam.settle);
    });
  };

  renderEffect(() => { if (isOpen()) untracked(show); });
  return null;
}

export function defineDialogs(kit: PieceKit): void {
  definePageComponent("Dialog", (props) => {
    const host = PageHost();
    if (host) return dialog(kit, props, host);
    lacks("a dialog without a host");
    return null;
  });
}
